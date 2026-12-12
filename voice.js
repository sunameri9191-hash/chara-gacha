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

  let roles = [], replies = {}, sounds = null, wtab = ls.get('cg_wtab', ''), loading = false, loaded = false;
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
  function showTab(t) {
    tab = t; ls.set('cg_tab', t);
    for (const v of ['gacha', 'voice', 'prog']) $('#v-' + v).hidden = v !== t;
    document.querySelectorAll('.tabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === t));
    $('#starSw').hidden = t !== 'gacha';
    if (t === 'voice') loadVoice();
    if (t === 'prog') loadProg();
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
      a.textContent = last ? `🎧 チェック待ちの声 ${last}役（前に見たとき）・タップでログインして確かめる` : '🔑 ログインすると、チェック待ちの声と進み具合が見られるよ';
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
      await loadReplies();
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
    const reply = r.boss_reply ? `<p class="breply">ボス：${esc(r.boss_reply)}</p>` : '';
    const sent = s.fromPhone && !r.handled && st !== 'pending' ? '<span class="sent">ボスに届けたよ</span>' : '';
    return `<article class="card vcard"><div class="vtop"><span class="work">${esc(r.work)}</span><span>${sent}<span class="chip ${esc(st)}">${esc(LABEL[st] || st)}</span></span></div>
      <h2>${esc(r.role)}</h2>${r.profile ? `<p class="prof">${esc(r.profile)}</p>` : ''}${r.note ? `<p class="vnote">${esc(r.note)}</p>` : ''}
      ${reply}${candHtml(r)}${act}<p class="err" id="e-${id}" hidden></p></article>`;
  }
  function renderVoice() {
    if (!GDrive.saved() || !loaded) { $('#vTodo').innerHTML = ''; $('#vWorks').innerHTML = ''; $('#vDoneBox').hidden = true; return; }
    const works = [...new Set(roles.map(r => r.work).filter(Boolean))];
    if (wtab && !works.includes(wtab)) wtab = '';
    const pendOf = w => roles.filter(r => (!w || r.work === w) && isPend(r)).length;
    $('#vWorks').innerHTML = works.length > 1 ? [['', 'ぜんぶ'], ...works.map(w => [w, w])].map(([k, t]) =>
      `<button class="mini${k === wtab ? ' on' : ''}" data-act="wtab" data-w="${esc(k)}">${esc(t)}（${pendOf(k)}）</button>`).join('') : '';
    const mine = roles.filter(r => !wtab || r.work === wtab);
    const pend = mine.filter(isPend), done = mine.filter(r => !pend.includes(r));
    $('#vTodo').innerHTML = pend.length ? pend.map(roleCard).join('') : '<p class="empty2">いま確認待ちの役はないよ。<br>ボスが新しい声の候補を置いたら、ここに出るよ。</p>';
    $('#vDone').innerHTML = done.map(roleCard).join('');
    $('#vDoneBox').hidden = !done.length;
    $('#vDoneSum').textContent = `見終わった役（${done.length}）`;
    $('#vSum').innerHTML = pend.length ? `確認待ち <b class="count">${pend.length}</b> 役。聞いて「これにする」を押してね <button class="mini" data-act="reload">↻</button>`
      : `ぜんぶ見てくれてありがとう <button class="mini" data-act="reload">↻</button>`;
  }

  // ---------- 音 ----------
  async function play(id, key, box) {
    const r = roles.find(x => x.id === id), c = r?.candidates.find(x => x.key === key); if (!c) return;
    box.innerHTML = '<small>取ってきてるよ…</small>';
    try {
      let url = blobs.get(c.file);
      if (!url) {
        if (!sounds) { const d = await GDrive.byPath(SOUND); sounds = {}; if (d) for (const x of await GDrive.list(d.id)) sounds[x.name] = x.id; }
        const fid = sounds[c.file]; if (!fid) throw new Error('音が見つからない（' + c.file + '）');
        url = URL.createObjectURL(await GDrive.media(fid, 'blob')); blobs.set(c.file, url);
      }
      box.innerHTML = `<audio controls src="${url}"></audio>`;
      box.querySelector('audio').play().catch(() => { });
    } catch (e) { box.innerHTML = `<small class="err">${esc(e.message)}</small> <button class="mini" data-act="play" data-id="${esc(id)}" data-k="${esc(key)}">もう一度</button>`; }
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
  document.addEventListener('input', e => { const id = e.target.dataset?.id; if (id && e.target.tagName === 'TEXTAREA') { drafts[id] = e.target.value; ls.set('cg_drafts', drafts); } });

  document.addEventListener('click', async e => {
    const tb = e.target.closest('.tabs button'); if (tb) { showTab(tb.dataset.tab); return; }
    const b = e.target.closest('[data-act]'); if (!b) return;
    const act = b.dataset.act, id = b.dataset.id;
    if (act === 'login') { try { await GDrive.login(); } catch (err) { toast(err.message); } return; }
    if (act === 'voice') { showTab('voice'); return; }
    if (act === 'reload') { sounds = null; loadVoice(true); return; }
    if (act === 'preload') { loadProg(true); return; }
    if (act === 'wtab') { wtab = b.dataset.w; ls.set('cg_wtab', wtab); renderVoice(); return; }
    if (act === 'play') { play(id, b.dataset.k, b.closest('.play')); return; }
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
      openFix.delete(id); delete drafts[id]; ls.set('cg_drafts', drafts); delete shotFiles[id]; delete refs[id]; ls.set('cg_refs', refs);
      toast(act === 'reopen' ? '確認待ちにもどしたよ' : 'ボスに届けたよ');
      renderVoice(); banner();
    } catch (err) {
      b.disabled = false; b.textContent = label;
      const er = $('#e-' + id); if (er) { er.hidden = false; er.textContent = '送れなかった：' + err.message + '。電波のいいところでもう一度押してね。'; }
    }
  });

  // ---------- 進み具合 ----------
  const STAGES = ['注文', 'シート', '知らせた', '台本', '査読', '査読おわり', '音声', 'YouTube'];
  const stageOf = s => s.startsWith('査読') && s !== '査読おわり' ? '査読' : s;
  let progLoaded = false;
  async function loadProg(force) {
    if (!GDrive.saved()) { $('#pSum').innerHTML = '<button class="mini login" data-act="login">🔑 Google でログイン</button>'; $('#pList').innerHTML = ''; return; }
    if (progLoaded && !force) return;
    $('#pSum').textContent = '読みこみ中…';
    try {
      const f = await GDrive.byPath(PROG);
      const d = f ? await GDrive.media(f.id) : { items: [] };
      renderProg(d); progLoaded = true;
    } catch (e) { $('#pSum').textContent = '読みこめなかった：' + e.message; }
  }
  function renderProg(d) {
    const items = (d.items || []).filter(x => x.steps?.length)
      .sort((a, b) => String(b.steps.at(-1).at).localeCompare(String(a.steps.at(-1).at)));
    $('#pSum').innerHTML = items.length ? `${items.length}作品。いちばん最近動いたものが上 <button class="mini" data-act="preload">↻</button>`
      : `まだ記録がないよ。キャラシートを注文すると、ここに出てくる <button class="mini" data-act="preload">↻</button>`;
    $('#pList').innerHTML = items.map(x => {
      const reached = new Set(x.steps.map(s => stageOf(s.step)));
      const last = x.steps.at(-1), nRev = x.steps.filter(s => /^査読\d/.test(s.step)).length;
      const track = STAGES.map(s => `<li class="${reached.has(s) ? 'on' : ''}${stageOf(last.step) === s ? ' now' : ''}">${s === '査読' && nRev ? `査読${nRev}` : s}</li>`).join('');
      return `<article class="card pcard"><div class="vtop"><b>${esc(x.work || 'まだ台本前')}</b><span class="work">${esc(x.sheet || '')}</span></div>
        <ol class="track">${track}</ol>
        <p class="plast">いま：<b>${esc(last.step)}</b>　<small>${esc(last.at)}</small>${last.note ? `<br><small>${esc(last.note)}</small>` : ''}</p>
        <details><summary>これまでの記録（${x.steps.length}）</summary><ul class="plog">${x.steps.slice().reverse().map(s =>
          `<li><small>${esc(s.at)}</small> ${esc(s.step)}${s.note ? ` <small>${esc(s.note)}</small>` : ''}</li>`).join('')}</ul></details></article>`;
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
