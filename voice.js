// 声えらび・進み具合・タブ・チェック待ちの帯（2026-12-12 ボス）
// 声えらび（ドライブ方式）：
//   読む … 音声作品\_声のえらび帳\えらび帳.json と 音\*.mp3（ボスが PC で置く）
//   書く … My Drive 直下「声のえらび帳の返事」に 返事_<役id>_<回>_<時刻>.json（＋スクショ）。PC の erabi_watch.py が拾う
// 進み具合：音声作品\進み具合.json（progress.py が書く）
(function () {
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const { ls } = GDrive;
  const BOOK = '_声のえらび帳/えらび帳.json', SOUND = '_声のえらび帳/音', PROG = '進み具合.json';
  const REPLY_DIR = '声のえらび帳の返事';
  const LABEL = { pending: '確認待ち', ok: '決まり', fix: '直してほしい', botsu: 'ぜんぶボツ' };

  let roles = [], replies = {}, sounds = null, loading = false, loaded = false;
  const openFix = new Map(), drafts = ls.get('cg_drafts', {}), shotFiles = {}, refs = ls.get('cg_refs', {});
  // 「直して」のお手本（旧えらび帳と同じ）：どの候補の声に寄せるか ＋ どのセリフのときの声か
  const linesOf = r => { const n = String(r.note || ''); const m = n.match(/読んでいるセリフ：(.*)/);
    return m ? m[1].split(' ／ ').map(t => t.trim()).filter(Boolean) : n.split('\n').map(t => t.trim()).filter(t => t.startsWith('・')).map(t => t.slice(1).trim()); };
  const refText = f => f && f.key ? `お手本：${f.key}${f.line ? ` の ${f.line}本目` : ''}${f.text ? `「${f.text}」` : ''}` : '';
  function refBox(r) {
    const cs = r.candidates || [], lines = linesOf(r), f = refs[r.id] || {}, id = esc(r.id);
    if (!cs.length) return '';
    return `<div class="refbox"><span class="lbl">お手本にしたい声（えらぶと、その声に寄せて作り直すよ）</span>
      <div class="vrow">${cs.map(c => `<button class="opt" data-act="refk" data-id="${id}" data-k="${esc(c.key)}" aria-pressed="${f.key === c.key}">${esc(c.key)}</button>`).join('')}</div>
      ${f.key && lines.length ? `<span class="hint">どのセリフのときの声？（えらばないと全部のセリフ）</span><div class="vcol">${lines.map((t, i) => `<button class="opt line" data-act="refl" data-id="${id}" data-l="${i + 1}" aria-pressed="${f.line === i + 1}">${i + 1}本目　${esc(t)}</button>`).join('')}</div>` : ''}
      ${f.key ? `<div class="vrow"><button class="mini" data-act="refclear" data-id="${id}">お手本をえらばない</button></div>` : ''}</div>`;
  }
  const blobs = new Map();

  function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2200); }

  // ---------- タブ ----------
  let tab = ls.get('cg_tab', 'gacha');
  if (tab === 'gyou') tab = 'kiki';   // 2026-12-17 夜 行なおしタブは聞くタブにまとめた
  function showTab(t) {
    tab = t; ls.set('cg_tab', t);
    for (const v of ['gacha', 'voice', 'prog', 'kiki']) $('#v-' + v).hidden = v !== t;
    document.querySelectorAll('.tabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === t));
    $('#starSw').hidden = t !== 'gacha';
    if (t === 'voice') loadVoice();
    if (t === 'prog') loadProg();
    if (t === 'kiki') Kiki.open();
    banner();
    window.scrollTo({ top: 0 });
  }

  // ---------- いまの状態（PC の えらび帳.json ＋ スマホから置いた返事）----------
  // 返事は「同じ回（round）」で、えらび帳.json の answeredAt より新しいときだけ効く。
  // ボスが候補を足して round を上げたら、前の返事は効かなくなって確認待ちにもどる
  function state(r) {
    const rp = replies[r.id];
    if (rp && (rp.round || 1) === (r.round || 1) && String(rp.at) > String(r.answeredAt || '')) return { ...r, ...rp, fromPhone: true };
    return r;
  }
  const isPend = r => (state(r).status || 'pending') === 'pending' || openFix.has(r.id);

  // ---------- チェック待ちの帯（どのタブでも一番上）----------
  function banner() {
    const a = $('#alert'), badge = $('#vBadge');
    if (!GDrive.saved()) {
      const last = ls.get('cg_pendLast', 0);
      a.hidden = false; a.className = 'alert login';
      a.textContent = last ? `🎧 チェック待ちの声 ${last}役（前に見たとき）・タップでログインして確かめる` : (GDrive.known() ? '🔑 タップでログインし直す（Google にログイン中ならすぐ終わるよ）' : '🔑 ログインすると、チェック待ちの声と進み具合が見られるよ');
      a.dataset.act = 'login';
      badge.hidden = !last; badge.textContent = last;
      return;
    }
    if (!loaded) { a.hidden = true; return; }
    const n = roles.filter(r => (state(r).status || 'pending') === 'pending').length;
    ls.set('cg_pendLast', n);
    badge.hidden = !n; badge.textContent = n;
    a.className = 'alert';
    a.dataset.act = 'voice';
    a.hidden = !n || tab === 'voice';
    a.textContent = `🎧 チェック待ちの声が ${n}役 あるよ。タップして聞く`;
  }

  // ---------- 読みこみ ----------
  async function loadVoice(force) {
    if (!GDrive.saved()) { $('#vSum').innerHTML = '<button class="mini login" data-act="login">🔑 Google でログイン</button>'; renderVoice(); return; }
    if (loading || (loaded && !force)) { renderVoice(); return; }
    loading = true; $('#vSum').textContent = '読みこみ中…';
    try {
      const f = await GDrive.byPath(BOOK);
      const book = f ? await GDrive.media(f.id) : { roles: [] };
      roles = (book.roles || []).slice().sort((a, b) => String(a.work).localeCompare(String(b.work)) || (a.order || 0) - (b.order || 0));
      await Promise.all([loadReplies(), loadLists(), loadFavs().catch(() => { })]);
      loaded = true;
    } catch (e) { $('#vSum').textContent = '読みこめなかった：' + e.message; }
    finally { loading = false; }
    renderVoice(); banner();
  }
  async function loadReplies() {
    const dir = await GDrive.myFolder(REPLY_DIR, 'cg_replyDir');
    let files;
    try { files = await GDrive.list(dir, " and name contains '返事_'"); }
    catch (e) { ls.set('cg_replyDir', null); throw e; }
    const latest = {};
    for (const x of files) {
      const m = x.name.match(/^返事_(.+)_(\d+)_(\d{8}T\d{6})\.json$/); if (!m) continue;
      if (!latest[m[1]] || latest[m[1]].name < x.name) latest[m[1]] = x;
    }
    const got = await Promise.all(Object.entries(latest).map(async ([id, x]) => [id, await GDrive.media(x.id).catch(() => null)]));
    replies = {}; for (const [id, v] of got) if (v) replies[id] = v;
  }

  // ---------- 声えらびの描画 ----------
  function candHtml(r) {
    const s = state(r), all = r.candidates || [], f = s.ref;
    const folded = s.status === 'fix' && f && f.key && !openFix.has(r.id) && all.some(c => c.key === f.key);
    if (folded) return list(all.filter(c => c.key === f.key)) +
      `<details class="old"><summary>えらばなかった候補（${all.length - 1}）</summary>${list(all.filter(c => c.key !== f.key))}</details>`;
    return list(all);
    function list(cs) { return '<div class="cands">' + cs.map(c => {
      const on = s.status === 'ok' && s.chosen === c.key, k = esc(r.id + '|' + c.key);
      return `<div class="cand${on ? ' picked' : ''}"><div class="lab"><b>${esc(c.key)}　${esc(c.label || '')}</b>
        ${starBtn({ id: r.id + '|' + c.key, rid: r.id, key: c.key, work: r.work, role: r.role, label: c.label, caption: c.caption, file: c.file })}
        <button class="pick${on ? ' on' : ''}" data-act="pick" data-id="${esc(r.id)}" data-k="${esc(c.key)}">${on ? '✓ これに決めた' : 'これにする'}</button></div>
        ${c.caption ? `<small>${esc(c.caption)}</small>` : ''}
        <div class="play" data-play="${k}"><button class="mini" data-act="play" data-id="${esc(r.id)}" data-k="${esc(c.key)}">▶ 聞く</button></div></div>`;
    }).join('') + '</div>'; }
  }
  function roleCard(r) {
    const s = state(r), st = s.status || 'pending', id = esc(r.id);
    let act;
    if (openFix.has(r.id)) {
      const bo = openFix.get(r.id) === 'botsu', n = (shotFiles[r.id] || []).length;
      act = `<label class="lbl" for="t-${id}">${bo ? 'ぜんぶボツ。どう作り直してほしい？（空でも送れる）' : '直してほしいところ（声の高さ・年齢・話し方など）'}</label>
        ${bo ? '' : refBox(r)}
        <textarea id="t-${id}" data-id="${id}" placeholder="${bo ? '例：ぜんぶ若すぎる。40代くらいの落ち着いた低い声で' : '例：2A がいちばん近い。もう少し低く'}">${esc(drafts[r.id] ?? s.feedback ?? '')}</textarea>
        <div class="vrow"><label class="addshot">📷 スクショ${n ? `（${n}枚）` : ''}<input class="vh" type="file" accept="image/*" multiple data-shot="${id}"></label>
        <button class="send" data-act="send" data-id="${id}">${bo ? 'ボツで送る' : '送る'}</button><button class="mini" data-act="cancel" data-id="${id}">やめる</button></div>`;
    } else {
      act = (st === 'fix' && s.ref && s.ref.key ? `<p class="refnow">${esc(refText(s.ref))}</p>` : '') +
        ((st === 'fix' || st === 'botsu') && s.feedback ? `<p class="fb">${esc(s.feedback)}</p>` : '') +
        `<div class="vrow"><button class="no" data-act="botsu" data-id="${id}">${st === 'botsu' ? 'ボツの注文を書き直す' : 'ぜんぶボツ'}</button>
         <button class="fix" data-act="fix" data-id="${id}">${st === 'fix' ? '書き直す' : '直してほしい'}</button>
         ${st !== 'pending' ? `<button class="mini" data-act="reopen" data-id="${id}">確認待ちにもどす</button>` : ''}</div>`;
    }
    if (!openFix.has(r.id)) {
      if (st === 'ok' && s.fav && s.fav.id) act = `<p class="favnow">☆ お気に入り「${esc(s.fav.work || '')} ${esc(s.fav.role || '')}・${esc(s.fav.label || s.fav.id)}」を採用</p>` + act;
      if (st === 'ok' && s.chosen === '指定' && s.path) act = `<p class="favnow">📂 指定の声「${esc(String(s.path).split(/[\\/]/).pop())}」を採用</p>` + act;
      if (st === 'pending') act += favPicker(r) + pathPicker(r);
    }
    const reply = r.boss_reply ? `<p class="breply">ボス：${esc(r.boss_reply)}</p>` : '';
    const sent = s.fromPhone && !r.handled && st !== 'pending' ? '<span class="sent">ボスに届けたよ</span>' : '';
    return `<article class="card vcard"><div class="vtop"><span class="work">${esc(r.work)}</span><span>${sent}<span class="chip ${esc(st)}">${esc(LABEL[st] || st)}</span></span></div>
      <h2>${partTag(r)}${esc(r.role)}${kindTag(r)}</h2>${r.profile ? `<p class="prof">${esc(r.profile)}</p>` : ''}${r.note ? `<p class="vnote">${esc(r.note)}</p>` : ''}
      ${reply}${candHtml(r)}${act}<p class="err" id="e-${id}" hidden></p></article>`;
  }
  // 2026-12-15 使い回し方式（主要人物は今までの安定した声から、脇役は2案の軽いガチャ）
  const KIND = { '使い回し': ['♻ 使い回し', 'reuse', '主要人物。今までの作品で安定していた声から2つ。合うほうを「これにする」'],
                 '脇役ガチャ': ['🎲 脇役ガチャ', 'side', '脇役。新しい声を2案だけ軽く作ったよ'] };
  const kindTag = r => KIND[r.kind] ? ` <span class="kind k-${KIND[r.kind][1]}">${KIND[r.kind][0]}</span>` : '';

  // 2026-12-18 主役（女主人公・男主人公）か脇役かの札（ナソ「選ぶとき、主役の男主人公なのか脇役なのか分からない」）
  // えらび帳の役に part があればそれ。無ければ作品フォルダの 役の一覧.txt から決める：
  //   女主人公 … 「（女主人公）」と書いた役 ＞ ナソ ＞ 語りの次に書いてある役
  //   男主人公 … 「（男主人公）」と書いた役 ＞ 女主人公でない、いちばん上に書いてある役
  const PART = { heroine: ['女主人公', 0], hero: ['男主人公', 1], side: ['脇役', 2] };
  const lists = {};   // 作品 → { heroine, hero } （役の一覧から）
  const workDir = w => String(w || '').replace(/^(\d+)\s+/, '$1');
  function parseList(txt) {
    const names = [], female = [];
    let heroine = '', hero = '';
    for (let l of String(txt).split(/\r?\n/)) {
      if (/^\s*※/.test(l)) continue;
      l = l.replace(/^[\s★☆・]+/, '');
      const m = l.match(/^([^\s（(：:※]+)\s*(?:[（(]([^）)]*)[）)])?\s*(?:※[^：:]*)?[：:]?/);
      if (!m || !m[1] || !/[：:（(※]/.test(l)) continue;
      const n = m[1];
      if (/[＝=。、『]/.test(n) || /^(役の一覧|作品|語り|★|※)/.test(n) || names.includes(n)) continue;
      names.push(n);
      if (/女性|女の|娘|令嬢|少女|女主人公|ヒロイン/.test(l)) female.push(n);
      if (/女主人公|ヒロイン/.test(m[2] || '')) heroine = n;
      else if (/男主人公|相手役/.test(m[2] || '')) hero = n;
    }
    // ナソが上の2人に入っていればナソ（45 のように、ナソが脇役の作品もある）。無ければ上から見て最初の女性
    if (!heroine) heroine = names.slice(0, 2).includes('ナソ') ? 'ナソ' : female.find(n => n !== hero) || names[0] || '';
    if (!hero) hero = names.find(n => n !== heroine) || '';
    return { heroine, hero };
  }
  async function loadLists() {
    const ws = [...new Set(roles.map(r => r.work).filter(Boolean))].filter(w => !(w in lists));
    await Promise.all(ws.map(async w => {
      try { const f = await GDrive.byPath(workDir(w) + '/役の一覧.txt'); lists[w] = f ? parseList(await GDrive.media(f.id, 'text')) : null; }
      catch { lists[w] = null; }
    }));
  }
  function partOf(r) {
    if (PART[r.part]) return r.part;
    const L = lists[r.work];
    if (L) return r.role === L.heroine ? 'heroine' : r.role === L.hero ? 'hero' : 'side';
    return r.role === 'ナソ' ? 'heroine' : '';
  }
  const partTag = r => { const p = partOf(r); return p ? `<span class="part p-${p}">${p === 'side' ? '' : '⭐ '}${PART[p][0]}</span>` : ''; };
  const byPart = cs => cs.slice().sort((a, b) => String(a.work).localeCompare(String(b.work)) ||
    (PART[partOf(a)]?.[1] ?? 1.5) - (PART[partOf(b)]?.[1] ?? 1.5) || (a.order || 0) - (b.order || 0) || String(a.id).localeCompare(String(b.id)));
  function byKind(cs) {
    cs = byPart(cs);
    const works = new Set(cs.map(r => r.work));
    // 1作品だけのときは「主役」「脇役」の見出しで分ける
    if (works.size === 1 && cs.some(r => partOf(r))) {
      const main = cs.filter(r => ['heroine', 'hero'].includes(partOf(r))), rest = cs.filter(r => !main.includes(r));
      return (main.length ? `<h3 class="kindh k-main">⭐ 主役<small>女主人公・男主人公。作品の中心になる声だよ</small></h3>` + main.map(roleCard).join('') : '') +
        (rest.length ? `<h3 class="kindh k-side">脇役<small>出番の少ない役。雰囲気が合えばOK</small></h3>` + rest.map(roleCard).join('') : '');
    }
    return cs.map(roleCard).join('');
  }
  // ---------- お気に入りの声（2026-12-18 ナソ「気に入っている声をお気に入り登録して、直してほしいときにそこから選んで採用したい」）----------
  //   ☆ … 声の候補を お気に入り.json（「声のえらび帳の返事」フォルダ。アプリが作るファイル）に入れる
  //   過去の声から探す … PC の erabi_watch.py が置く _声のえらび帳/声の一覧.json（これまでの候補で音が残っているもの）
  //   採用 … 確認待ちの役のカードの「⭐ お気に入りから選ぶ」→「この声を採用」。返事に fav を付け、PC がその声の中身で決める
  const FAV_FILE = 'お気に入り.json', CATALOG = '_声のえらび帳/声の一覧.json';
  let favs = ls.get('cg_favs', []), favFileId = ls.get('cg_favFile', null), favLoaded = false, favSaving = Promise.resolve();
  let catalog = null, catWork = ls.get('cg_catWork', ''), catOpen = false;
  const openFav = new Set();
  const FAV_KEYS = ['id', 'rid', 'key', 'work', 'role', 'label', 'caption', 'file'];
  const isFav = id => favs.some(f => f.id === id);
  const starBtn = v => `<button class="star${isFav(v.id) ? ' on' : ''}" data-act="star" data-v="${esc(JSON.stringify(Object.fromEntries(FAV_KEYS.map(k => [k, v[k] ?? '']))))}" aria-label="お気に入り" aria-pressed="${isFav(v.id)}">${isFav(v.id) ? '★' : '☆'}</button>`;
  const playBox = (f, label = '▶ 聞く') => `<div class="play" data-play="${esc(f)}"><button class="mini" data-act="fplay" data-f="${esc(f)}">${label}</button></div>`;
  async function loadFavs() {
    const dir = await GDrive.myFolder(REPLY_DIR, 'cg_replyDir');
    const f = await GDrive.child(dir, FAV_FILE);
    if (f) { favFileId = f.id; ls.set('cg_favFile', f.id); const d = await GDrive.media(f.id).catch(() => null); if (d && Array.isArray(d.favs)) favs = d.favs; }
    ls.set('cg_favs', favs); favLoaded = true;
  }
  function saveFavs() {
    ls.set('cg_favs', favs);
    const body = JSON.stringify({ favs, at: new Date().toISOString() }, null, 1);
    favSaving = favSaving.then(async () => {
      const dir = await GDrive.myFolder(REPLY_DIR, 'cg_replyDir');
      try { if (favFileId) { await GDrive.update(favFileId, body); return; } } catch (e) { favFileId = null; }
      const f = await GDrive.child(dir, FAV_FILE);
      favFileId = f ? await GDrive.update(f.id, body) : await GDrive.upload(dir, FAV_FILE, body);
      ls.set('cg_favFile', favFileId);
    }).catch(e => toast('お気に入りを保存できなかった：' + e.message));
  }
  async function loadCatalog() {
    if (catalog) return catalog;
    const f = await GDrive.byPath(CATALOG);
    catalog = f ? ((await GDrive.media(f.id)).voices || []) : [];
    return catalog;
  }
  function favRow(v, extra = '') {
    return `<div class="favrow"><div class="lab"><b><span class="fwork">${esc(v.work)}</span> ${esc(v.role)}</b>${starBtn(v)}</div>
      <small>${esc(v.key)}　${esc(v.label || '')}${v.used ? ' <span class="used">使った声</span>' : ''}</small>
      ${v.caption ? `<small class="cap">${esc(v.caption)}</small>` : ''}${playBox(v.file)}${extra}</div>`;
  }
  function renderFav() {
    const el = $('#vFav'); if (!el) return;
    let cat = '';
    if (catOpen) {
      if (!catalog) cat = '<p class="hint">読みこみ中…</p>';
      else if (!catalog.length) cat = '<p class="hint">まだ一覧が無いよ（PC が作ったら出るよ）</p>';
      else {
        const works = [...new Set(catalog.map(v => v.work))];
        if (!works.includes(catWork)) catWork = works[0];
        const vs = catalog.filter(v => v.work === catWork);
        cat = `<select class="catsel" data-act="catwork">${works.map(w => `<option${w === catWork ? ' selected' : ''}>${esc(w)}</option>`).join('')}</select>
          <p class="hint">「使った声」は作品で使われた声。☆を押すとお気に入りに入るよ</p>
          ${vs.map(v => favRow(v)).join('')}`;
      }
    }
    el.innerHTML = `<details class="favbox"${ls.get('cg_favOpen', false) ? ' open' : ''}><summary>⭐ お気に入りの声（${favs.length}）</summary>
      ${favs.length ? favs.map(v => favRow(v)).join('') : '<p class="hint">候補の ☆ を押すと、ここに入るよ。直してほしいときに、ここの声をそのまま採用できるよ</p>'}
      <div class="vrow"><button class="mini" data-act="catopen">${catOpen ? '過去の声をとじる' : '🔍 過去の声から探す'}</button></div>
      ${cat}</details>`;
  }
  function favPicker(r) {
    const id = esc(r.id);
    if (!openFav.has(r.id)) return `<div class="vrow"><button class="favopen" data-act="favopen" data-id="${id}">⭐ お気に入りから選ぶ</button></div>`;
    const list = favs.filter(v => v.rid !== r.id);
    return `<div class="favpick"><span class="lbl">お気に入りの声を聞いて「この声を採用」で、そのまま決まりにするよ</span>
      ${list.length ? list.map(v => favRow(v, `<button class="pick" data-act="favadopt" data-id="${id}" data-f="${esc(v.id)}">この声を採用</button>`)).join('') : '<p class="hint">まだお気に入りが無いよ。上の「⭐ お気に入りの声」から ☆ を付けてね</p>'}
      <div class="vrow"><button class="mini" data-act="favclose" data-id="${id}">とじる</button></div></div>`;
  }

  // 2026-12-20 パスの声をそのまま採用（ナソ「ボツのメモにパスを貼ったのに作り直された」）
  // F:\マイドライブ\… のパスか、Google ドライブの共有 URL を受けつける。URL は名前と親フォルダをたどってパスにする
  const openPath = new Set();
  function pathPicker(r) {
    const id = esc(r.id);
    if (!openPath.has(r.id)) return `<div class="vrow"><button class="pathopen" data-act="pathopen" data-id="${id}">📂 パスの声をそのまま採用</button></div>`;
    return `<div class="pathpick"><label class="lbl" for="p-${id}">声のファイルのパス（F:\\マイドライブ\\…。前後の " はついたままでOK）か、Google ドライブのリンクを貼ってね。作り直さずにこの声で決まりにするよ</label>
      <textarea id="p-${id}" rows="2" placeholder="F:\\マイドライブ\\…\\セラ_候補3a.mp3 か https://drive.google.com/file/d/…"></textarea>
      <div class="vrow"><button class="send" data-act="pathadopt" data-id="${id}">この声を採用</button><button class="mini" data-act="pathclose" data-id="${id}">とじる</button></div></div>`;
  }
  async function drivePath(raw) {
    const m = raw.match(/\/d\/([\w-]{20,})/) || raw.match(/[?&]id=([\w-]{20,})/);
    if (!m) return null;
    let f = await GDrive.json(`files/${m[1]}?fields=id,name,parents`);
    const parts = [f.name];
    try {
      for (let i = 0; i < 30 && f.parents && f.parents[0]; i++) {
        f = await GDrive.json(`files/${f.parents[0]}?fields=id,name,parents`);
        if (!f.parents || !f.parents[0]) break;     // いちばん上（マイドライブ）は名前に入れない
        parts.unshift(f.name);
      }
      return 'F:\\マイドライブ\\' + parts.join('\\');
    } catch (e) { return parts[parts.length - 1]; }   // たどれなければ名前だけ（PC が名前で探す）
  }

  function renderVoice() {
    renderFav();
    if (!GDrive.saved() || !loaded) { $('#vTodo').innerHTML = ''; $('#vDoneBox').hidden = true; return; }
    // 作品ごとのタブは外した（12/18 ナソ：いつも全部を見て、確認待ちを決めるだけ）
    const pend = roles.filter(isPend), done = roles.filter(r => !pend.includes(r));
    $('#vTodo').innerHTML = pend.length ? byKind(pend) : '<p class="empty2">いま確認待ちの役はないよ。<br>ボスが新しい声の候補を置いたら、ここに出るよ。</p>';
    $('#vDone').innerHTML = done.map(roleCard).join('');
    $('#vDoneBox').hidden = !done.length;
    $('#vDoneSum').textContent = `見終わった役（${done.length}）`;
    $('#vSum').innerHTML = pend.length ? `確認待ち <b class="count">${pend.length}</b> 役。聞いて「これにする」を押してね <button class="mini" data-act="reload">↻</button>`
      : `ぜんぶ見てくれてありがとう <button class="mini" data-act="reload">↻</button>`;
  }

  // ---------- 音 ----------
  async function play(id, key, box) {
    const r = roles.find(x => x.id === id), c = r?.candidates.find(x => x.key === key); if (!c) return;
    return playFile(c.file, box, `data-act="play" data-id="${esc(id)}" data-k="${esc(key)}"`);
  }
  async function playFile(file, box, again = `data-act="fplay" data-f="${esc(file)}"`) {
    box.innerHTML = '<small>取ってきてるよ…</small>';
    try {
      let url = blobs.get(file);
      if (!url) {
        if (!sounds) { const d = await GDrive.byPath(SOUND); sounds = {}; if (d) for (const x of await GDrive.list(d.id)) sounds[x.name] = x.id; }
        const fid = sounds[file]; if (!fid) throw new Error('音が見つからない（' + file + '）');
        url = URL.createObjectURL(await GDrive.media(fid, 'blob')); blobs.set(file, url);
      }
      box.innerHTML = `<audio controls src="${url}"></audio>`;
      box.querySelector('audio').play().catch(() => { });
    } catch (e) { box.innerHTML = `<small class="err">${esc(e.message)}</small> <button class="mini" ${again}>もう一度</button>`; }
  }
  document.addEventListener('play', e => { document.querySelectorAll('audio').forEach(a => { if (a !== e.target) a.pause(); }); }, true);

  // ---------- 返事を置く ----------
  const stamp = () => new Date().toISOString().replace(/[-:]/g, '').slice(0, 15); // 20261212T183000
  async function answer(id, patch) {
    const r = roles.find(x => x.id === id), round = r.round || 1, ts = stamp();
    const dir = await GDrive.myFolder(REPLY_DIR, 'cg_replyDir');
    const shots = [];
    for (const [i, f] of (shotFiles[id] || []).entries()) {
      const ext = (f.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
      const name = `スクショ_${id}_${ts}_${i + 1}.${ext}`;
      await GDrive.upload(dir, name, f, f.type || 'image/png'); shots.push(name);
    }
    const body = { id, work: r.work, role: r.role, round, ...patch, shots, at: new Date().toISOString() };
    await GDrive.upload(dir, `返事_${id}_${round}_${ts}.json`, JSON.stringify(body, null, 1));
    replies[id] = body;
  }

  document.addEventListener('change', e => {
    const id = e.target.dataset?.shot; if (!id || !e.target.files) return;
    (shotFiles[id] = shotFiles[id] || []).push(...[...e.target.files].filter(f => f.type.startsWith('image/')));
    e.target.value = ''; renderVoice();
  });
  document.addEventListener('toggle', e => { if (e.target.classList?.contains('favbox')) ls.set('cg_favOpen', e.target.open); }, true);
  document.addEventListener('change', e => { if (e.target.dataset?.act === 'catwork') { catWork = e.target.value; ls.set('cg_catWork', catWork); renderVoice(); } });
  document.addEventListener('input', e => { const id = e.target.dataset?.id; if (id && e.target.tagName === 'TEXTAREA') { drafts[id] = e.target.value; ls.set('cg_drafts', drafts); } });

  document.addEventListener('click', async e => {
    const tb = e.target.closest('.tabs button'); if (tb) { showTab(tb.dataset.tab); return; }
    const b = e.target.closest('[data-act]'); if (!b) return;
    const act = b.dataset.act, id = b.dataset.id;
    if (act === 'login') { try { await GDrive.login(); } catch (err) { toast(err.message); } return; }
    if (act === 'voice') { showTab('voice'); return; }
    if (act === 'reload') { sounds = null; loadVoice(true); return; }
    if (act === 'preload') { loadProg(true); return; }
    if (act === 'play') { play(id, b.dataset.k, b.closest('.play')); return; }
    if (act === 'fplay') { playFile(b.dataset.f, b.closest('.play')); return; }
    if (act === 'star') {
      const v = JSON.parse(b.dataset.v);
      if (isFav(v.id)) { favs = favs.filter(f => f.id !== v.id); toast('お気に入りから外したよ'); }
      else { favs.push(v); toast('⭐ お気に入りに入れたよ'); }
      saveFavs(); renderVoice(); return;
    }
    if (act === 'catopen') {
      catOpen = !catOpen; renderVoice();
      if (catOpen && !catalog) { try { await loadCatalog(); } catch (err) { catalog = null; catOpen = false; toast('一覧を読みこめなかった：' + err.message); } renderVoice(); }
      return;
    }
    if (act === 'favopen') { openFav.add(id); renderVoice(); return; }
    if (act === 'favclose') { openFav.delete(id); renderVoice(); return; }
    if (act === 'pathopen') { openPath.add(id); renderVoice(); $('#p-' + id)?.focus(); return; }
    if (act === 'pathclose') { openPath.delete(id); renderVoice(); return; }
    if (act === 'fix' || act === 'botsu') { openFix.set(id, act); renderVoice(); $('#t-' + id)?.focus(); return; }
    if (act === 'cancel') { openFix.delete(id); delete shotFiles[id]; renderVoice(); return; }
    if (act === 'refk' || act === 'refl' || act === 'refclear') {
      const t = $('#t-' + id); if (t) { drafts[id] = t.value; ls.set('cg_drafts', drafts); }
      const cur = refs[id] || {};
      if (act === 'refk') refs[id] = cur.key === b.dataset.k ? cur : { key: b.dataset.k };
      if (act === 'refl') { const n = +b.dataset.l, r0 = roles.find(x => x.id === id); refs[id] = { ...cur, line: cur.line === n ? 0 : n, text: cur.line === n ? '' : (linesOf(r0)[n - 1] || '') }; }
      if (act === 'refclear') delete refs[id];
      ls.set('cg_refs', refs); renderVoice(); return;
    }
    let patch;
    if (act === 'pick') patch = { status: 'ok', chosen: b.dataset.k, feedback: '', ref: null };
    if (act === 'reopen') patch = { status: 'pending', chosen: '', feedback: '', ref: null };
    if (act === 'favadopt') {
      const v = favs.find(f => f.id === b.dataset.f); if (!v) return;
      patch = { status: 'ok', chosen: '☆' + v.rid + '_' + v.key, feedback: '', ref: null, fav: { id: v.id, work: v.work, role: v.role, label: v.label } };
    }
    if (act === 'pathadopt') {
      let raw = ($('#p-' + id).value || '').trim().replace(/^["'“”「」\s]+|["'“”「」\s]+$/g, '');
      const er = $('#e-' + id), bad = t => { er.hidden = false; er.textContent = t; };
      if (!raw) return bad('パスかドライブのリンクを貼ってね。');
      if (/^https?:/i.test(raw)) {
        try { const p = await drivePath(raw); if (!p) return bad('ドライブのファイルのリンク（/file/d/… の形）を貼ってね。'); raw = p; }
        catch (err) { return bad('ドライブのリンクからファイルを探せなかった：' + err.message); }
      }
      if (!/\.(mp3|wav|m4a|ogg|flac|mp4|aac|opus|webm|wma)$/i.test(raw)) return bad('音か動画のファイル（.mp3 / .wav / .mp4 など）を指定してね。');
      patch = { status: 'ok', chosen: '指定', feedback: '', ref: null, path: raw };
    }
    if (act === 'send') {
      const text = ($('#t-' + id).value || '').trim(), mode = openFix.get(id) === 'botsu' ? 'botsu' : 'fix';
      const f = refs[id], ref = mode === 'fix' && f && f.key ? { key: f.key, line: f.line || 0, text: f.text || '' } : null;
      if (mode === 'fix' && !text && !ref && !(shotFiles[id] || []).length) { const er = $('#e-' + id); er.hidden = false; er.textContent = '直してほしいところを書くか、お手本の声をえらぶか、スクショを付けてから送ってね。'; return; }
      patch = { status: mode, chosen: '', feedback: text, ref };
    }
    if (!patch) return;
    b.disabled = true; const label = b.textContent; b.textContent = '送ってるよ…';
    try {
      await answer(id, patch);
      openFix.delete(id); openFav.delete(id); openPath.delete(id); delete drafts[id]; ls.set('cg_drafts', drafts); delete shotFiles[id]; delete refs[id]; ls.set('cg_refs', refs);
      toast(act === 'reopen' ? '確認待ちにもどしたよ' : act === 'favadopt' ? '⭐ お気に入りの声で決めたよ' : act === 'pathadopt' ? '📂 その声で決めたよ（作り直さないよ）' : 'ボスに届けたよ');
      renderVoice(); banner();
    } catch (err) {
      b.disabled = false; b.textContent = label;
      const er = $('#e-' + id); if (er) { er.hidden = false; er.textContent = '送れなかった：' + err.message + '。電波のいいところでもう一度押してね。'; }
    }
  });

  // ---------- 進み具合（2026-12-13 見せ方を直した：状態・％バー・段のステッパー・章の数） ----------
  // ナソ用の段：注文 → 台本 → 査読 → 声えらび → 音声（ワサビの場面＝Grok → 全章つなぐ）→ 完成。YouTube 版は別の段で見せる
  const STEPS6 = [
    { k: '注文', of: ['注文', 'シート', '知らせた'], done: ['知らせた'], w: 8 },
    { k: '台本', of: ['台本'], done: ['台本'], w: 12 },
    { k: '査読', of: ['査読おわり'], done: ['査読おわり'], w: 12, re: /^査読\d/ },
    { k: '声えらび', of: ['取り込み', '声の計画', '声えらび', '声きまり'], done: ['声きまり'], w: 18 },
    { k: '音声', of: ['音声の順番待ち', '音声', 'グロック', '完成'], done: ['完成'], w: 45 },
    // 2026-12-15 ナソ「最後にジャケットの工程を」：ジャケットができるまで「完成」にしない
    { k: 'ジャケット', of: [], done: ['ジャケット'], w: 5 },
    { k: '完成', of: [], done: [], w: 0 },
  ];
  const stepIdx = s => STEPS6.findIndex(x => x.of.includes(s) || (x.re && x.re.test(s)));
  const chapCount = {};   // 作品フォルダ名 → {naso, yt}（ドライブの mp3 の数）
  let progLoaded = false, progData = null;
  async function loadProg(force) {
    if (!GDrive.saved()) {
      // ログインが切れていても、前に見たときの進み具合を出しておく（2026-12-18）
      const c = ls.get('cg_progCache');
      if (c?.data) { Object.assign(chapCount, c.ch || {}); renderProg(c.data); }
      else $('#pList').innerHTML = '';
      $('#pSum').innerHTML = (c?.data ? `<small>前に見たとき（${esc(c.at)}）の状態だよ。</small> ` : '') + '<button class="mini login" data-act="login">🔑 ログインして最新にする</button>';
      return;
    }
    if (progLoaded && !force) return;
    $('#pSum').textContent = '読みこみ中…';
    try {
      const f = await GDrive.byPath(PROG);
      progData = f ? await GDrive.media(f.id) : { items: [] };
      renderProg(progData); progLoaded = true;
      const keep = () => { const d = new Date(); ls.set('cg_progCache', { at: `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`, data: progData, ch: chapCount }); };
      keep();
      countChapters(progData).then(ch => { if (ch) renderProg(progData); keep(); }).catch(() => { });
    } catch (e) { $('#pSum').textContent = '読みこめなかった：' + e.message; }
  }
  // 白あん側の名前（28北の…）→ ボス側の作品フォルダ名（37北の…）。取り込みの記録があればそれ、無ければ題名で合わせる
  let rootNames = null;
  function dstOf(x) {
    const t = x.steps.filter(s => s.step === '取り込み').at(-1);
    const m = t && /^(.+?) に/.exec(t.note || '');
    if (m) return m[1];
    const bare = String(x.work || '').replace(/^\d+/, '');
    return (bare && rootNames?.find(n => n.replace(/^\d+/, '') === bare)) || '';
  }
  async function countChapters(d) {
    if (!rootNames) rootNames = (await GDrive.list(await GDrive.root(), " and mimeType='application/vnd.google-apps.folder'")).map(f => f.name);
    let changed = false;
    for (const x of d.items || []) {
      const dst = dstOf(x); if (!dst) continue;
      const has = s => x.steps.some(y => y.step === s);
      if (!has('声きまり') && !has('音声') && !has('完成')) continue;
      if (has('完成') && has('YouTube版の音声') && has('ジャケット') && chapCount[dst]) continue;
      const n = async p => { const f = await GDrive.byPath(p); return f ? (await GDrive.list(f.id, " and name contains '.mp3'")).length : 0; };
      const c = { naso: await n(dst + '/mp3'), yt: (await n(dst + '/YouTube版/mp3')) || (await n('YouTube版/' + dst + '/mp3')), jk: !!(await GDrive.byPath(dst + '/ジャケット.png').catch(() => null)) };
      if (JSON.stringify(c) !== JSON.stringify(chapCount[dst])) { chapCount[dst] = c; changed = true; }
    }
    return changed;
  }
  // 1つの作品の様子をまとめる
  function stateOf(x) {
    const has = s => x.steps.some(y => y.step === s);
    const lastOf = s => x.steps.filter(y => y.step === s).at(-1);
    const dst = dstOf(x);
    const m = /ナソ用(\d+)章・YouTube用(\d+)章/.exec(lastOf('台本')?.note || '');
    const total = m ? +m[1] : 0, totalYt = m ? +m[2] : 0;
    const ch = chapCount[dst] || null;
    // ナソ用がどこまで来たか
    let cur = 0;
    for (const s of x.steps) { const i = stepIdx(s.step); if (i > cur) cur = i; }
    const nRev = x.steps.filter(s => /^査読\d/.test(s.step)).length;
    const naso = has('完成'), yt = has('YouTube版の音声');
    // ジャケット：記録に「ジャケット」があるか、作品フォルダに ジャケット.png があれば済み
    const jacket = has('ジャケット') || !!(ch && ch.jk);
    const doneSet = STEPS6.map((st, i) => st.k === '音声' ? naso : st.k === 'ジャケット' ? jacket : st.k === '完成' ? naso && jacket : i < cur || st.done.some(has));
    const full = naso && jacket;
    const nowIdx = full ? -1 : naso ? STEPS6.findIndex(st => st.k === 'ジャケット') : cur;
    const wasabi = has('グロック');
    // 音声の章：ドライブの mp3 の数（無ければメモの「12章のうち7章」から）
    let made = ch ? Math.min(ch.naso, total || ch.naso) : null;
    const memo = [...x.steps].reverse().find(s => /(\d+)章のうち(\d+)章/.test(s.note || ''));
    if (made == null && memo) made = +/(\d+)章のうち(\d+)章/.exec(memo.note)[2];
    // ％：済んだ段の重み＋いまの段の途中ぶん
    let pct = 0;
    STEPS6.forEach((st, i) => {
      if (doneSet[i]) pct += st.w;
      else if (i === cur) {
        if (st.k === '査読') pct += st.w * Math.min(nRev, 2) / 3;
        else if (st.k === '声えらび') pct += st.w * (has('声えらび') ? .5 : has('声の計画') ? .3 : .1);
        else if (st.k === '音声') pct += st.w * (total && made != null ? Math.min(made / total, 1) * .9 : has('音声') ? .5 : 0);
      }
    });
    pct = full ? 100 : Math.min(99, Math.round(pct));
    // いまの状態（ひとことで）
    const last = x.steps.at(-1);
    const stopped = last.step === '止めた';
    const ytWait = /朝4時/.test(lastOf('音声の順番待ち')?.note || '') || totalYt > 0;
    let label, cls;
    if (stopped) { label = '⚠ 止まってる'; cls = 'stop'; }
    else if (naso && !jacket) { label = '🖼 ジャケットがまだ！（音声はできた）'; cls = 'jk'; }
    else if (naso && yt) { label = '✅ ぜんぶ完成（ナソ用・YouTube 版）'; cls = 'all'; }
    else if (naso) { label = ytWait ? '🎧 ナソ用完成・YouTube 版は朝4時待ち' : '🎧 ナソ用完成'; cls = 'naso'; }
    else if (cur === 4) { label = wasabi ? '🎙 音声づくり中（ワサビの場面を Grok に頼んでる）' : has('音声') ? '🎙 音声づくり中' : '⏳ 音声の順番待ち'; cls = 'run'; }
    else if (cur === 3) { label = has('声きまり') ? '⏳ 音声の順番待ち' : has('声えらび') ? '🎧 ナソの声えらび待ち' : '🗣 声の候補をつくってる'; cls = has('声えらび') && !has('声きまり') ? 'you' : 'run'; }
    else if (cur === 2) { label = has('査読おわり') ? '📥 取り込み待ち' : `📝 査読中（${nRev}回目の直し）`; cls = 'run'; }
    else if (cur === 1) { label = has('相談') && nRev === 0 ? '💬 白あんと深掘りの相談中（査読はそのあと）' : '📝 査読待ち'; cls = 'run'; }
    else { label = has('知らせた') ? '✍ 白あんが台本を書いてる' : '📄 シートをつくってる'; cls = 'run'; }
    return { dst, total, totalYt, ch, made, cur, doneSet, nRev, naso, yt, wasabi, pct, label, cls, stopped, last, ytWait, jacket, full, nowIdx };
  }
  const bar = (p, cls = '') => `<div class="pbar ${cls}"><i style="width:${Math.max(0, Math.min(100, p))}%"></i></div>`;
  function renderProg(d) {
    const items = (d.items || []).filter(x => x.steps?.length)
      .sort((a, b) => String(b.steps.at(-1).at).localeCompare(String(a.steps.at(-1).at)));
    const ss = items.map(stateOf);
    const nJk = ss.filter(s => s.naso && !s.jacket).length;
    const nAll = ss.filter(s => s.full && s.yt).length, nNaso = ss.filter(s => s.full && !s.yt).length, nRun = ss.length - nAll - nNaso - nJk;
    const re = ' <button class="mini" data-act="preload">↻</button>';
    const jkTxt = nJk ? `・<b class="jkwarn">🖼 ジャケットまだ ${nJk}</b>` : '';
    $('#pSum').innerHTML = items.length ? `${items.length}作品：<b>つくってる ${nRun}</b>${jkTxt}・ナソ用完成 ${nNaso + nAll}・YouTube 版まで ${nAll}${re}`
      : `まだ記録がないよ。キャラシートを注文すると、ここに出てくる${re}`;
    $('#pList').innerHTML = items.map((x, k) => {
      const s = ss[k];
      const name = s.dst || x.work || 'まだ台本前';
      const sub = [s.dst && x.work && x.work !== s.dst ? `白あん側 ${x.work.match(/^\d+/)?.[0] || ''}` : '', x.sheet].filter(Boolean).join('・');
      const stepper = STEPS6.map((st, i) => {
        const c = s.doneSet[i] ? 'ok' : i === s.nowIdx ? (st.k === 'ジャケット' ? 'now jk' : 'now') : '';
        const lab = st.k === '査読' && s.nRev && !s.doneSet[i] ? `査読${s.nRev}` : st.k;
        return `<li class="${c}"><span></span><em>${lab}</em></li>`;
      }).join('');
      // 音声の行（ナソ用）
      const t = s.total || (s.ch ? s.ch.naso : 0);
      const madeTxt = s.naso ? `${t || '全'}/${t || '全'}章` : s.made != null && t ? `${s.made}/${t}章` : '';
      const audio = s.cur >= 4 || s.naso ? `<div class="prow"><span class="pk">ナソ用の音声</span>${bar(s.naso ? 100 : t && s.made != null ? s.made / t * 100 : 0, s.naso ? 'ok' : '')}<span class="pv">${madeTxt || (s.naso ? '完成' : '…')}</span></div>
        <div class="pmini"><span class="${s.wasabi || s.naso ? 'ok' : ''}">${s.naso ? '✓' : s.wasabi ? '…' : '○'} ワサビの場面（Grok）</span><span class="${s.naso ? 'ok' : ''}">${s.naso ? '✓' : '○'} 全章つなぐ</span><span class="${s.jacket ? 'ok' : s.naso ? 'jkwarn' : ''}">${s.jacket ? '✓ ジャケット' : s.naso ? '⚠ ジャケットまだ' : '○ ジャケット'}</span></div>` : '';
      const ytn = s.ch ? s.ch.yt : null, tyt = s.totalYt;
      const ytRow = s.cur >= 4 || s.naso ? `<div class="prow"><span class="pk">YouTube 版</span>${bar(s.yt ? 100 : tyt && ytn ? ytn / tyt * 100 : 0, s.yt ? 'ok' : 'yt')}<span class="pv">${s.yt ? '完成' : tyt && ytn ? `${ytn}/${tyt}章` : s.ytWait ? '朝4時に作る' : '—'}</span></div>` : '';
      return `<article class="card pcard ${s.cls}"><div class="vtop"><b>${esc(name)}</b><span class="work">${esc(sub)}</span></div>
        <div class="pstate"><span class="pbadge">${esc(s.label)}</span><span class="ppct">${s.pct}<small>%</small></span></div>
        ${bar(s.pct, s.naso ? 'ok big' : 'big')}
        <ol class="stepper">${stepper}</ol>
        ${audio}${ytRow}
        ${s.stopped ? `<p class="plast err">止まった理由：${esc(s.last.note)}</p>` : ''}
        <details><summary>最後の記録：${esc(s.last.step)}（${esc(s.last.at.slice(5))}）・これまで ${x.steps.length}件</summary><ul class="plog">${x.steps.slice().reverse().map(y =>
          `<li><small>${esc(y.at)}</small> ${esc(y.step)}${y.note ? ` <small>${esc(y.note)}</small>` : ''}</li>`).join('')}</ul></details></article>`;
    }).join('');
  }

  // ---------- 起動 ----------
  document.addEventListener('gdrive-login', () => { banner(); loadVoice(true).then(() => { if (tab === 'prog') loadProg(true); }); });
  showTab(tab);
  banner();
  if (GDrive.saved() && tab !== 'voice') loadVoice(); // 帯のために裏で読む
  // アプリにもどってきたら読み直す（書きかけ・スクショえらびの最中と、1分以内はしない）
  let lastLoad = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    if (GDrive.saved() && loaded && !openFix.size && Date.now() - lastLoad > 60000) { lastLoad = Date.now(); loadVoice(true); }
    else banner();
  });
})();
