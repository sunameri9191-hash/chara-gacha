// 行なおし（2026-12-14 ボス。ナソ「YouTube 版はセリフとかも直したい」）
// できあがった章の1行だけを、文言を直したり、種を変えた声の案（3つ）から選び直したりして差し替える。
//   読む … 音声作品\_行なおし\帳.json・手もと.json・案\<id>\*.mp3（PC の gyou_redo.py が置く）
//   書く … My Drive 直下「行なおしの頼み」に 頼み_<id>.json と えらぶ_<id>_<時刻>.json。PC の見張り番が30秒おきに拾う
// 2026-12-17 夜 ナソ「聞くタブに行なおしタブをまとめて」：タブはなくなり、聞くタブ（kiki.js）の部品になった。
//   Kiki が setCtx で いまの版・作品・章・行 を渡し、top() で聞きくらべ待ち・頼んだ行、box(l) で行の下の直す箱を描く。
//   中身が変わったら 'gyou-changed' を出す（Kiki が描き直す）
window.Gyou = (function () {
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const { ls } = GDrive;
  const DIR = '_行なおし', REQ_DIR = '行なおしの頼み';
  const VER = { nasu: 'ナソ用', yt: 'YouTube 用', seijin: '販売用' };
  const ST = { '送った': 'pend', '待ち': 'pend', '作り中': 'pend', 'えらび待ち': 'pick', '差し替え済み': 'ok', 'やめた': 'ok', '失敗': 'ng' };

  let book = [], ctx = { ver: 'yt', work: '', ch: 0, lines: [], busy: '' }, open = null, timer = 0;
  const sent = ls.get('cg_gyouSent', {});     // まだ PC が拾っていない頼み（id → 頼みの中身）
  const picked = ls.get('cg_gyouPicked', {}); // えらんで送ったもの（id → key）
  const blobs = new Map();
  let redo = null;   // 聞きくらべカードの「直して作り直す」を開いている頼み（2026-12-29）
  const redoDr = () => ls.get('cg_gyouRedo', {});
  // 「空=そら」の形（いくつもあるときは 、 や改行で区切る）。声にするときだけ使い、字幕と台本は変えない
  const yomiBox = (attr, v) => `<span class="lbl">読み（声だけ。字幕は変えない）</span>
        <input type="text" ${attr} value="${esc(v)}" placeholder="例：空=そら、静謐=せいひつ">
        <small class="vnote">読みまちがえる字を「字=よみ」で書いてね。いくつもあるときは「、」で区切る。</small>`;
  const badYomi = v => String(v).split(/[、,\n]/).map(s => s.trim()).filter(Boolean).some(s => !/^[^=＝]+[=＝][^=＝]+$/.test(s));
  let temoto, own = null;   // 手もと.json（Irodori の画面で作った音の一覧）・えらんだナソの音
  const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2200); };
  const local = () => { const d = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4); return d.toISOString().replace('T', ' ').slice(0, 19); };
  const stamp = () => new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
  const changed = force => document.dispatchEvent(new CustomEvent('gyou-changed', { detail: { force: !!force } }));
  const shown = () => !$('#v-kiki').hidden;

  async function readJson(path) { const f = await GDrive.byPath(path); return f ? GDrive.media(f.id, 'json') : null; }

  async function load() {
    if (!GDrive.saved()) return;
    try { await loadBook(); } catch { }
    changed(); tick();
  }
  async function loadBook() {
    const b = await readJson(DIR + '/帳.json').catch(() => null);
    book = b?.items || [];
    for (const it of book) if (sent[it.id]) delete sent[it.id];
    ls.set('cg_gyouSent', sent);
  }
  // 作っている途中の頼みがあるあいだは、20秒おきに帳を読み直す
  function tick() {
    clearTimeout(timer);
    if (!shown()) return;
    if (items().some(it => ST[it.state] === 'pend' || (it.state === 'えらび待ち' && picked[it.id])))
      timer = setTimeout(async () => { if (!shown()) return; try { await loadBook(); changed(); } catch { } tick(); }, 20000);
  }
  const key = () => `${ctx.ver}_${ctx.work}`;
  // 帳（PC）＋まだ拾われていない頼み（スマホ）
  function items() {
    const out = Object.values(sent).map(d => ({ ...d, state: '送った' }));
    return out.concat(book).filter(it => !(picked[it.id] === 'boss' && ST[it.state] !== 'ok')).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  }

  // 役の欄の「ナソ」は、画面では作品のヒロインの名前で出す（2026-12-27 ナソ）。台本・頼みの中身は「ナソ」のまま（声の配役がそれを使う）。
  // ナソ用は音声でもナソと呼ぶので、そのまま。名前は _行なおし/ヒロインの名前.json（番号を外した題名 → 名前）
  let heroes = {};
  const setHeroes = m => { heroes = m || {}; };
  const who = (role, work, ver) => (role === 'ナソ' && ver !== 'nasu' && heroes[String(work || '').replace(/^\d+_?/, '')]) || role || '';

  // ---------- 聞くタブに出す部品 ----------
  function setCtx(c) {
    if (c.ver !== ctx.ver || c.work !== ctx.work || c.ch !== ctx.ch) { open = null; own = null; }
    ctx = c;
  }
  // 折りたたみの開け閉め：ナソが見出しを押して決めた方を覚えて、描き直しても勝手に開かない（2026-12-28 ナソ）。
  // まだ押していない間だけ def（はじめの開き方）を使う。kiki.js の付箋のまとめも使う
  const folds = {};
  const fold = (id, def) => ` data-fold="${id}"${(folds[id] ?? def) ? ' open' : ''}`;
  document.addEventListener('click', e => {
    const d = e.target.closest('summary')?.parentElement;
    if (d?.dataset.fold) folds[d.dataset.fold] = !d.open;   // click の時点ではまだ切り替わる前
  });
  // 上に出すもの：聞きくらべ待ちのカードと、頼んだ行
  function top(only) {   // only＝出す頼みだけ通す関数（聞くタブが引っこめた作品の分を外す）
    const its = items().filter(it => !only || only(it)), waiting = its.filter(it => it.state === 'えらび待ち' && !picked[it.id]).length;
    const active = its.filter(it => ST[it.state] !== 'ok' || Date.now() - Date.parse(String(it.updated || it.at).replace(' ', 'T')) < 864e5);
    // まだ選んでいないカードを先に。終わったもの（差し替え済み・やめた）は done に分けて、ページのいちばん下へ（2026-12-31 ナソ）
    const pick = active.filter(it => it.state === 'えらび待ち').sort((a, b) => !!picked[a.id] - !!picked[b.id]).map(pickCard).join('');
    // 失敗のうち、台本が変わって行がもう無いもの（i が -1）は、見ても直せないので終わったものと一緒に下へ（2026-12-31 ナソ）。行が残っている失敗は上のまま
    const end = it => ST[it.state] === 'ok' || (it.state === '失敗' && it.i < 0);
    const rest = active.filter(it => it.state !== 'えらび待ち' && !end(it)), old = active.filter(end);
    const bk = rest.length ? `<details class="vdone"${fold('book', true)}><summary>✂ 頼んだ行（まだ途中 ${rest.length}）</summary>${rest.map(bookRow).join('')}</details>` : '';
    const done = old.length ? `<details class="vdone"${fold('bookdone', false)}><summary>✂ 頼んだ行で終わったもの（${old.length}）</summary>${old.map(bookRow).join('')}</details>` : '';
    return { pick, book: bk, done, waiting };
  }
  function stateOf(i) {
    return items().find(it => it.ver === ctx.ver && it.work === ctx.work && it.ch === ctx.ch && it.i === i && ST[it.state] !== 'ok' && it.state !== '失敗');
  }
  function chip(i) {
    const it = stateOf(i); if (!it) return '';
    return `<span class="chip ${ST[it.state] === 'pick' ? 'ok' : 'pending'}">✂${esc(it.state === 'えらび待ち' ? '聞きくらべ待ち' : it.state)}</span>`;
  }
  const isOpen = i => open === i;
  // 「取り消してボスに頼む」（2026-12-30 ナソ）。PC にまだ届いていない頼みは、取り消しが先に着くと無視されるので、届いてから出す
  const canBoss = it => it.state !== '送った' && ST[it.state] !== 'ok' && !picked[it.id];
  // 押すと、その場に「どう直してほしいか」を書く欄を開く（2026-12-30 ナソ）。書きかけは cg_gyouBoss に残す
  let bossing = null;
  const bossDr = () => ls.get('cg_gyouBoss', {});
  const bossBtn = it => !canBoss(it) ? '' : bossing === it.id ? `<div class="gredo gboss"><span class="lbl">ボスにどう直してほしい？（書かなくてもいい）</span>
        <textarea data-gboss="${esc(it.id)}" rows="3" placeholder="例：もっと小さな声で、さみしそうに。文は「…」に変えて">${esc(bossDr()[it.id] || '')}</textarea>
        <small class="vnote">この行の作り直しは取り消して、声と文はいまのまま。書いたことは、この行の付箋のメモに入るよ。</small>
        <div class="vrow"><button class="send" data-gact="bossgo" data-id="${esc(it.id)}">↩ 取り消して付箋に入れる</button><button class="mini" data-gact="bossclose">やめる</button></div></div>` : `<button class="mini" data-gact="boss" data-id="${esc(it.id)}">↩ 取り消してボスに頼む</button>`;
  // 行の下に出す、直す箱
  function box(l) {
    if (open !== l.i) return '';
    const it = stateOf(l.i);
    if (it) return `<li class="gedit"><p class="vnote">この行は頼んであるよ（${esc(it.state === 'えらび待ち' ? '聞きくらべ待ち。いちばん上のカードで選ぶか、「直して作り直す」を押してね' : it.state)}）。</p><div class="vrow">${bossBtn(it)}<button class="mini" data-gact="close">とじる</button></div></li>`;
    if (ctx.busy) return `<li class="gedit"><p class="err">この作品はいま${esc(ctx.busy)}なので、終わってから直してね。</p><div class="vrow"><button class="mini" data-gact="close">とじる</button></div></li>`;
    return `<li class="gedit"><span class="lbl">✂ 文言（直さなくてもいい。声だけ作り直すこともできるよ）</span>
        <textarea data-gedit="${l.i}" rows="3">${esc(ls.get('cg_gyouDraft', {})[`${key()}_${ctx.ch}_${l.i}`] ?? l.t)}</textarea>
        ${yomiBox(`data-gyomi="${l.i}"`, ls.get('cg_gyouYomi', {})[`${key()}_${ctx.ch}_${l.i}`] ?? '')}
        <div class="vrow"><button class="send" data-gact="make" data-i="${l.i}">🎙 作り直す（案を3つ）</button><button class="mini" data-gact="close">やめる</button></div>
        ${ownBox(l.i)}</li>`;
  }
  // 聞くタブから、その行の直す箱を開く（text は文言の下書きの初めの値）
  function openLine(i, text) {
    open = i; own = null;
    const k = `${key()}_${ctx.ch}_${i}`, dr = ls.get('cg_gyouDraft', {});
    if (text != null && dr[k] === undefined) { dr[k] = text; ls.set('cg_gyouDraft', dr); }
    if (temoto === undefined) loadTemoto();
  }
  function close() { open = null; own = null; }

  // ナソの音で差し替える（2026-12-15）：Irodori の画面で作った音（PC が一覧を出す）か、手もとのファイル
  function ownBox(i) {
    const o = own && own.i === i && own.key === key() + '_' + ctx.ch ? own : null;
    let list;
    if (temoto === undefined) list = '<small class="vnote">一覧を読みこみ中…</small>';
    else if (!temoto?.files?.length) list = '<small class="vnote">まだ Irodori の画面で作った音がないよ</small>';
    else list = `<div class="olist">${temoto.files.map(f => `<div class="orow${o?.kind === 'temoto' && o.name === f.name ? ' on' : ''}">
        <button class="mini" data-gact="oplay" data-n="${esc(f.name)}">▶</button>
        <button class="oname" data-gact="osel" data-i="${i}" data-n="${esc(f.name)}"><b>${esc(f.at)}</b> <small>${esc(f.name.replace(/\.wav$/, ''))}・${f.sec}秒</small></button></div>
        <div class="play" data-oplay="${esc(f.name)}"></div>`).join('')}</div>`;
    const chosen = o ? (o.kind === 'temoto' ? `${o.at}（${o.name}）` : `${o.name}（${Math.round(o.file.size / 1024)}KB）`) : '';
    return `<details class="obox"${o ? ' open' : ''}><summary class="lbl">🎤 自分で作った音にする</summary>
      <small class="vnote">Irodori の画面で作った音（新しい順）から選ぶか、ファイルを選んでね。上の文言も、作った音に合わせておくと台本も同じに直るよ。</small>
      ${list}
      <label class="mini ofile">📁 ファイルを選ぶ<input type="file" accept="audio/*,.wav,.mp3,.m4a,.ogg,.flac" data-ofile="${i}" hidden></label>
      ${o ? `<p class="breply">えらんだ音：${esc(chosen)}</p>
      <div class="vrow"><button class="send" data-gact="own" data-i="${i}">🎧 この音で差し替える（いまの声と聞きくらべへ）</button></div>` : ''}</details>`;
  }
  async function loadTemoto() {
    try { temoto = await readJson(DIR + '/手もと.json'); } catch { temoto = null; }
    changed();
  }
  async function playTemoto(name, box) {
    box.innerHTML = '<small>取ってきてるよ…</small>';
    try {
      let url = blobs.get('t_' + name);
      if (!url) {
        const f = await GDrive.byPath(`${DIR}/手もと/${name.replace(/\.wav$/i, '')}.mp3`);
        if (!f) throw new Error('試聴の音がまだドライブに届いていない。少し待ってね');
        url = URL.createObjectURL(await GDrive.media(f.id, 'blob')); blobs.set('t_' + name, url);
      }
      box.innerHTML = `<audio controls src="${url}"></audio>`;
      box.querySelector('audio').play().catch(() => { });
    } catch (e) { box.innerHTML = `<small class="err">${esc(e.message)}</small>`; }
  }
  const lineOf = i => ctx.lines.find(x => x.i === i);
  async function sendOwn(i) {
    const l = lineOf(i);
    const text = (document.querySelector(`[data-gedit="${i}"]`)?.value || '').replace(/\s*\n\s*/g, '').trim();
    if (!text) { toast('文言が空っぽだよ'); return; }
    const id = stamp() + '_' + Math.random().toString(36).slice(2, 6);
    const dir = await GDrive.myFolder(REQ_DIR, 'cg_gyouDir');
    let src;
    if (own.kind === 'up') {
      const ext = (own.name.match(/\.(wav|mp3|m4a|ogg|flac|aac|webm)$/i)?.[1] || 'wav').toLowerCase();
      const name = `自作_${id}.${ext}`;
      await GDrive.upload(dir, name, own.file, own.file.type || 'application/octet-stream');
      src = { kind: 'up', name, orig: own.name };
    } else src = { kind: 'temoto', name: own.name };
    const body = { id, ver: ctx.ver, work: ctx.work, ch: ctx.ch, i, role: l.r, text_old: l.t, text, src, at: local() };
    await GDrive.upload(dir, `頼み_${id}.json`, JSON.stringify(body, null, 1));
    sent[id] = body; ls.set('cg_gyouSent', sent);
    const dr = ls.get('cg_gyouDraft', {}); delete dr[`${key()}_${ctx.ch}_${i}`]; ls.set('cg_gyouDraft', dr);
    own = null; open = null; changed(true); tick();
    toast('ボスに送ったよ。そろえ終わったら上に聞きくらべが出るね（1分ほど）');
  }
  const gyo = it => it.i < 0 ? '（いまの台本には無い行）' : `${it.i + 1}行`;   // 台本が変わって行が見つからない頼みは i が -1（PC の heal_items）
  function bookRow(it) {
    const cls = { pend: 'pending', ok: 'ok', ng: 'botsu' }[ST[it.state]] || '';
    const changed = it.text && it.text !== it.text_old;
    return `<div class="gbook"><div class="vtop"><span class="work">${esc(VER[it.ver])}・${esc(it.work)}・第${it.ch}章 ${gyo(it)}${it.role ? `（${esc(who(it.role, it.work, it.ver))}）` : ''}</span><span class="chip ${cls}">${esc(it.state === '送った' ? 'PC に届くのを待ってる' : it.state)}</span></div>
      <div class="gtext">${esc(it.text)}</div>${changed ? `<small class="vnote">もとは：${esc(it.text_old)}</small>` : ''}${it.note ? `<small class="vnote">${esc(it.note)}</small>` : ''}${canBoss(it) ? `<div class="vrow">${bossBtn(it)}</div>` : ''}</div>`;
  }
  // もう一回作る（2026-12-23 ナソの希望）。ナソの音の聞きくらべと、種で声が決まっている役（案1つ）には出さない
  const canAgain = it => (it.cands || []).length > 1 && !it.cands.some(x => x.key === 'mine');
  function pickCard(it) {
    const done = picked[it.id], changed = it.text && it.text !== it.text_old;
    const c = k => `<div class="cand${done === k ? ' picked' : ''}"><div class="lab"><b>${k === 'now' ? 'いまの声' : k === 'mine' ? 'ナソの音' : '案' + k.slice(1)}</b>
        <button class="pick${done === k ? ' on' : ''}" data-gact="pick" data-id="${esc(it.id)}" data-k="${k}" ${done ? 'disabled' : ''}>${done === k ? '✓ 送った' : k === 'now' ? 'いまのままにする' : 'これにする'}</button></div>
        <div class="play" data-gplay="${esc(it.id)}_${k}"><button class="mini" data-gact="gplay" data-id="${esc(it.id)}" data-k="${k}">▶ 聞く</button></div></div>`;
    return `<article class="card vcard"><div class="vtop"><b>✂ ${esc(who(it.role, it.work, it.ver))}</b><span class="work">${esc(VER[it.ver])}・${esc(it.work)}・第${it.ch}章 ${gyo(it)}</span></div>
      <div class="gtext">${esc(it.text)}</div>${changed ? `<small class="vnote">もとは：${esc(it.text_old)}</small>` : ''}${it.note ? `<small class="vnote">${esc(it.note)}</small>` : ''}
      ${it.yomi ? `<small class="vnote">読み（声だけ）：${esc(it.yomi)}</small>` : ''}
      ${done ? `<p class="breply">${done === 'now' ? 'いまのままにするよ' : done === 'again' ? '🔁 新しい案を作ってもらってるよ。できたらここに出るね' : '差し替えて章をつなぎ直してるよ（1〜2分）。できたら ↻ で聞き直せるよ'}</p>` : ''}
      <div class="cands">${(it.cands || []).map(x => c(x.key)).join('')}${c('now')}</div>${canAgain(it) && !done ? `<div class="vrow"><button class="mini" data-gact="again" data-id="${esc(it.id)}">🔁 もう一回作る（新しい案を3つ）</button></div>` : ''}${done || (it.cands || []).some(x => x.key === 'mine') ? '' : redoBox(it)}${canBoss(it) ? `<div class="vrow">${bossBtn(it)}</div>` : ''}</article>`;
  }

  async function play(id, k, box) {
    box.innerHTML = '<small>取ってきてるよ…</small>';
    try {
      let url = blobs.get(id + k);
      if (!url) {
        const f = await GDrive.byPath(`${DIR}/案/${id}/${k}.mp3`);
        if (!f) throw new Error('音がまだドライブに届いていない。少し待ってね');
        url = URL.createObjectURL(await GDrive.media(f.id, 'blob')); blobs.set(id + k, url);
      }
      box.innerHTML = `<audio controls src="${url}"></audio>`;
      box.querySelector('audio').play().catch(() => { });
    } catch (e) { box.innerHTML = `<small class="err">${esc(e.message)}</small> <button class="mini" data-gact="gplay" data-id="${esc(id)}" data-k="${esc(k)}">もう一度</button>`; }
  }

  function redoBox(it) {
    if (redo !== it.id) return `<div class="vrow"><button class="mini" data-gact="redo" data-id="${esc(it.id)}">✎ 直して作り直す</button></div>`;
    const d = redoDr()[it.id] || {};
    return `<div class="gredo"><span class="lbl">文と演技の印（直さなくてもいい）</span>
        <textarea data-gredot="${esc(it.id)}" rows="3">${esc(d.t ?? it.text)}</textarea>
        ${yomiBox(`data-gredoy="${esc(it.id)}"`, d.y ?? it.yomi ?? '')}
        <div class="vrow"><button class="send" data-gact="remake" data-id="${esc(it.id)}">🎙 この内容で作り直す（案を3つ）</button><button class="mini" data-gact="redoclose">やめる</button></div></div>`;
  }

  async function make(i) {
    const l = lineOf(i);
    const text = (document.querySelector(`[data-gedit="${i}"]`)?.value || '').replace(/\s*\n\s*/g, '').trim();
    if (!text) { toast('文言が空っぽだよ'); return; }
    const yomi = (document.querySelector(`[data-gyomi="${i}"]`)?.value || '').trim();
    if (badYomi(yomi)) { toast('読みは「空=そら」の形で書いてね'); changed(true); return; }
    const id = stamp() + '_' + Math.random().toString(36).slice(2, 6);
    const body = { id, ver: ctx.ver, work: ctx.work, ch: ctx.ch, i, role: l.r, text_old: l.t, text, yomi, at: local() };
    const dir = await GDrive.myFolder(REQ_DIR, 'cg_gyouDir');
    await GDrive.upload(dir, `頼み_${id}.json`, JSON.stringify(body, null, 1));
    sent[id] = body; ls.set('cg_gyouSent', sent);
    const dr = ls.get('cg_gyouDraft', {}); delete dr[`${key()}_${ctx.ch}_${i}`]; ls.set('cg_gyouDraft', dr);
    const yd = ls.get('cg_gyouYomi', {}); delete yd[`${key()}_${ctx.ch}_${i}`]; ls.set('cg_gyouYomi', yd);
    open = null; changed(true); tick();
    toast('ボスに頼んだよ。案ができたら上に出るね');
  }
  // 同じ行・同じ文言で新しい頼みを送り、前の案は「いまのまま」で片づける（PC 側のしくみは変えていない）
  async function again(id, edit) {
    const o = book.find(x => x.id === id); if (!o) return;
    const nid = stamp() + '_' + Math.random().toString(36).slice(2, 6);
    const body = { id: nid, ver: o.ver, work: o.work, ch: o.ch, i: o.i, role: o.role, text_old: o.text_old, text: edit ? edit.text : o.text, yomi: edit ? edit.yomi : o.yomi || '', at: local() };
    const dir = await GDrive.myFolder(REQ_DIR, 'cg_gyouDir');
    await GDrive.upload(dir, `頼み_${nid}.json`, JSON.stringify(body, null, 1));
    sent[nid] = body; ls.set('cg_gyouSent', sent);
    picked[id] = 'again'; ls.set('cg_gyouPicked', picked);
    changed(true); tick();
    await GDrive.upload(dir, `えらぶ_${id}_${stamp()}.json`, JSON.stringify({ id, pick: 'now', at: new Date().toISOString() }));
    toast('もう一回頼んだよ。新しい案ができたら上に出るね');
  }
  async function pick(id, k) {
    const dir = await GDrive.myFolder(REQ_DIR, 'cg_gyouDir');
    await GDrive.upload(dir, `えらぶ_${id}_${stamp()}.json`, JSON.stringify({ id, pick: k, at: new Date().toISOString() }));
    picked[id] = k; ls.set('cg_gyouPicked', picked);
    changed(); tick();
    toast(k === 'now' ? 'いまのままにしたよ' : '差し替えを頼んだよ');
  }

  // 頼みを「いまのまま」で片づけて、その行の付箋を開く（付箋は kiki.js の toBoss）。PC 側は、作っている途中なら作り終わってから捨てる
  async function boss(id, memo) {
    const it = book.find(x => x.id === id); if (!it) return;
    const dir = await GDrive.myFolder(REQ_DIR, 'cg_gyouDir');
    await GDrive.upload(dir, `えらぶ_${id}_${stamp()}.json`, JSON.stringify({ id, pick: 'now', at: new Date().toISOString() }));
    picked[id] = 'boss'; ls.set('cg_gyouPicked', picked);
    if (redo === id) redo = null;
    bossing = null; const d = bossDr(); delete d[id]; ls.set('cg_gyouBoss', d);
    close(); changed(true);
    document.dispatchEvent(new CustomEvent('gyou-boss', { detail: { it, memo } }));
  }

  document.addEventListener('input', e => {
    const ds = e.target.dataset || {};
    if (ds.gboss !== undefined) { const d = bossDr(); d[ds.gboss] = e.target.value; ls.set('cg_gyouBoss', d); return; }
    if (ds.gredot !== undefined || ds.gredoy !== undefined) {
      const id = ds.gredot ?? ds.gredoy, d = redoDr();
      d[id] = { ...d[id], [ds.gredot !== undefined ? 't' : 'y']: e.target.value }; ls.set('cg_gyouRedo', d); return;
    }
    if (ds.gyomi !== undefined) { const d = ls.get('cg_gyouYomi', {}); d[`${key()}_${ctx.ch}_${ds.gyomi}`] = e.target.value; ls.set('cg_gyouYomi', d); return; }
    const i = e.target.dataset?.gedit; if (i === undefined) return;
    const dr = ls.get('cg_gyouDraft', {}); dr[`${key()}_${ctx.ch}_${i}`] = e.target.value; ls.set('cg_gyouDraft', dr);
  });
  document.addEventListener('change', e => {
    const oi = e.target.dataset?.ofile;
    if (oi === undefined) return;
    const f = e.target.files?.[0]; if (!f) return;
    if (f.size > 30 * 1024 * 1024) { toast('ファイルが大きすぎるよ（30MB まで）'); return; }
    own = { i: +oi, key: key() + '_' + ctx.ch, kind: 'up', name: f.name, file: f }; changed(true);
  });
  document.addEventListener('click', async e => {
    const pb = e.target.closest('[data-gact="gplay"]');
    if (pb) { play(pb.dataset.id, pb.dataset.k, pb.closest('.play')); return; }
    const b = e.target.closest('[data-gact]'); if (!b) return;
    const a = b.dataset.gact;
    try {
      if (a === 'oplay') { playTemoto(b.dataset.n, document.querySelector(`[data-oplay="${CSS.escape(b.dataset.n)}"]`)); return; }
      if (a === 'osel') {
        const f = temoto.files.find(x => x.name === b.dataset.n);
        own = { i: +b.dataset.i, key: key() + '_' + ctx.ch, kind: 'temoto', name: f.name, at: f.at }; changed(true); return;
      }
      if (a === 'own') {
        if (!confirm('この音を、いまの行と同じ形・音量にそろえて聞きくらべに出すね。いい？')) return;
        b.disabled = true; b.textContent = '送ってるよ…'; await sendOwn(+b.dataset.i); return;
      }
      if (a === 'close') { close(); changed(true); return; }
      if (a === 'make') { b.disabled = true; b.textContent = '送ってるよ…'; await make(+b.dataset.i); return; }
      if (a === 'again') {
        if (!confirm('新しい案を3つ作り直すね。いま出ている案は消えるよ。いい？')) return;
        b.disabled = true; b.textContent = '送ってるよ…'; await again(b.dataset.id); return;
      }
      if (a === 'boss') {
        const near = b.closest('.card, .krow, .gedit');   // 同じ頼みが上と行の下の両方に出ることがあるので、押した方の欄に合わせる
        const at = near?.matches('.gedit') ? '.gedit ' : '';
        bossing = b.dataset.id; changed(true);
        document.querySelector(`${at}[data-gboss="${CSS.escape(bossing)}"]`)?.focus(); return;
      }
      if (a === 'bossclose') { bossing = null; changed(true); return; }
      if (a === 'bossgo') {
        const memo = b.closest('.gboss').querySelector('textarea').value.trim();
        b.disabled = true; b.textContent = '取り消してるよ…'; await boss(b.dataset.id, memo); return;
      }
      if (a === 'redo') { redo = b.dataset.id; changed(true); return; }
      if (a === 'redoclose') { redo = null; changed(true); return; }
      if (a === 'remake') {
        const box = b.closest('.gredo');
        const text = box.querySelector('textarea').value.replace(/\s*\n\s*/g, '').trim(), yomi = box.querySelector('input').value.trim();
        if (!text) { toast('文言が空っぽだよ'); return; }
        if (badYomi(yomi)) { toast('読みは「空=そら」の形で書いてね'); return; }
        if (!confirm('この内容で案を作り直すね。いま出ている案は消えるよ。いい？')) return;
        b.disabled = true; b.textContent = '送ってるよ…';
        const id = b.dataset.id; await again(id, { text, yomi });
        redo = null; const d = redoDr(); delete d[id]; ls.set('cg_gyouRedo', d); changed(true); return;
      }
      if (a === 'pick') {
        if (b.dataset.k !== 'now' && !confirm('この声に差し替えて、章をつなぎ直すね。いい？')) return;
        b.disabled = true; await pick(b.dataset.id, b.dataset.k); return;
      }
    } catch (err) { toast(err.message); changed(true); }
  });

  // 聞くタブの付箋の色分け用：その行のいちばん新しい頼み（2026-12-20）
  const find = (ver, work, ch, i) => items().find(it => it.ver === ver && it.work === work && it.ch === ch && it.i === i) || null;
  return { load, fold, setHeroes, who, setCtx, top, chip, box, isOpen, openLine, close, find };
})();
