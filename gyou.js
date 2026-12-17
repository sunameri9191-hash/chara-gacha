// 行なおし（2026-12-14 ボス。ナソ「YouTube 版はセリフとかも直したい」）
// できあがった章の1行だけを、文言を直したり、種を変えた声の案（3つ）から選び直したりして差し替える。
//   読む … 音声作品\_行なおし\目次.json・目次\<版>_<作品>.json・帳.json・案\<id>\*.mp3（PC の gyou_redo.py が置く）
//   書く … My Drive 直下「行なおしの頼み」に 頼み_<id>.json と えらぶ_<id>_<時刻>.json。PC の見張り番が30秒おきに拾う
window.Gyou = (function () {
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const { ls } = GDrive;
  const DIR = '_行なおし', REQ_DIR = '行なおしの頼み';
  const VER = { nasu: 'ナソ用', yt: 'YouTube 用' };
  const ST = { '送った': 'pend', '待ち': 'pend', '作り中': 'pend', 'えらび待ち': 'pick', '差し替え済み': 'ok', 'やめた': 'ok', '失敗': 'ng' };

  let idx = null, book = [], details = {}, sel = ls.get('cg_gyouSel', { ver: 'yt', work: '', ch: 0 }), open = null, busy = false, timer = 0;
  const sent = ls.get('cg_gyouSent', {});     // まだ PC が拾っていない頼み（id → 頼みの中身）
  const picked = ls.get('cg_gyouPicked', {}); // えらんで送ったもの（id → key）
  const blobs = new Map();
  let caseIds = null;
  let temoto, own = null;   // 手もと.json（Irodori の画面で作った音の一覧）・えらんだナソの音
  const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2200); };
  const local = () => { const d = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4); return d.toISOString().replace('T', ' ').slice(0, 19); };
  const stamp = () => new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
  const saveSel = () => ls.set('cg_gyouSel', sel);

  async function readJson(path) { const f = await GDrive.byPath(path); return f ? GDrive.media(f.id, 'json') : null; }

  async function load(force) {
    if (!GDrive.saved()) { $('#gSum').innerHTML = '<button class="mini login" data-act="login">🔑 Google でログイン</button>'; $('#gBook').innerHTML = $('#gPick').innerHTML = $('#gList').innerHTML = ''; return; }
    if (busy) return; busy = true;
    try {
      if (!idx || force) { $('#gSum').textContent = '読みこみ中…'; idx = await readJson(DIR + '/目次.json'); details = {}; }
      await loadBook();
      if (!idx || !idx.works?.length) { $('#gSum').textContent = 'まだ作り直せる作品がないよ（PC の見張り番が目次を作るまで待ってね）'; return; }
      fixSel();
      if (sel.work && (force || !details[key()])) details[key()] = await readJson(`${DIR}/目次/${sel.ver}_${sel.work}.json`);
      render();
      if (open !== null && temoto === undefined) loadTemoto();
      if (scrollOpen) { scrollOpen = false; setTimeout(() => document.querySelector('.gline.open')?.scrollIntoView({ block: 'center' }), 50); }
    } catch (e) { $('#gSum').innerHTML = `<span class="err">${esc(e.message)}</span> <button class="mini" data-gact="reload">↻</button>`; }
    finally { busy = false; }
    tick();
  }
  async function loadBook() {
    const b = await readJson(DIR + '/帳.json').catch(() => null);
    book = b?.items || [];
    for (const it of book) if (sent[it.id]) delete sent[it.id];
    ls.set('cg_gyouSent', sent);
    caseIds = null;
  }
  // 作っている途中の頼みがあるあいだは、20秒おきに帳を読み直す
  function tick() {
    clearTimeout(timer);
    if ($('#v-gyou').hidden) return;
    if (items().some(it => ST[it.state] === 'pend' || (it.state === 'えらび待ち' && picked[it.id])))
      timer = setTimeout(async () => { if ($('#v-gyou').hidden) return; try { await loadBook(); render(); } catch { } tick(); }, 20000);
  }
  const key = () => `${sel.ver}_${sel.work}`;
  const worksOf = v => (idx?.works || []).filter(w => w.ver === v);
  function fixSel() {
    if (!worksOf(sel.ver).length) sel.ver = worksOf('yt').length ? 'yt' : 'nasu';
    const ws = worksOf(sel.ver);
    if (!ws.find(w => w.name === sel.work)) { sel.work = ws[0]?.name || ''; sel.ch = 0; }
    const w = ws.find(w => w.name === sel.work);
    if (w && !w.chs.find(c => c.ch === sel.ch)) sel.ch = w.chs[0]?.ch || 0;
    saveSel();
  }
  // 帳（PC）＋まだ拾われていない頼み（スマホ）
  function items() {
    const out = Object.values(sent).map(d => ({ ...d, state: '送った' }));
    return out.concat(book).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  }

  function render() {
    const ws = worksOf(sel.ver), w = ws.find(x => x.name === sel.work), d = details[key()];
    const its = items(), waiting = its.filter(it => it.state === 'えらび待ち' && !picked[it.id]);
    $('#gSum').innerHTML = (waiting.length ? `聞きくらべ待ち <b class="count">${waiting.length}</b> 行。` : '直したい行をタップしてね。') +
      ` <button class="mini" data-gact="reload">↻</button>`;
    // 頼んだもの
    const active = its.filter(it => ST[it.state] !== 'ok' || Date.now() - Date.parse(String(it.updated || it.at).replace(' ', 'T')) < 864e5);
    $('#gPick').innerHTML = active.filter(it => it.state === 'えらび待ち').map(pickCard).join('');
    const rest = active.filter(it => it.state !== 'えらび待ち');
    $('#gBook').innerHTML = rest.length ? `<details class="vdone" ${rest.some(it => ST[it.state] === 'pend' || it.state === '失敗') ? 'open' : ''}><summary>頼んだ行（${rest.length}）</summary>${rest.map(bookRow).join('')}</details>` : '';
    // 作品と章
    let h = `<div class="vrow gver">${['yt', 'nasu'].filter(v => worksOf(v).length).map(v => `<button class="opt" data-gact="ver" data-v="${v}" aria-pressed="${sel.ver === v}">${VER[v]}</button>`).join('')}</div>
      <select class="gsel" data-gsel="work">${ws.map(x => `<option value="${esc(x.name)}" ${x.name === sel.work ? 'selected' : ''}>${esc(x.name)}${x.busy ? `（${esc(x.busy)}）` : ''}</option>`).join('')}</select>`;
    if (w) h += `<div class="wtabs gch">${w.chs.map(c => `<button class="mini${c.ch === sel.ch ? ' on' : ''}" data-gact="ch" data-c="${c.ch}">${esc(c.title)}</button>`).join('')}</div>`;
    if (w?.busy) h += `<p class="err">この作品はいま${esc(w.busy)}なので、終わってから直してね。</p>`;
    const lines = d?.chs?.[String(sel.ch)] || [];
    if (d === undefined) h += '<p class="empty2">読みこみ中…</p>';
    else if (!d) h += '<p class="empty2">この作品のセリフ一覧が見つからない。↻ で読み直してね</p>';
    else h += `<ol class="glines">${lines.map(l => lineRow(l, w)).join('')}</ol>`;
    $('#gList').innerHTML = h;
  }
  function stateOf(i) {
    return items().find(it => it.ver === sel.ver && it.work === sel.work && it.ch === sel.ch && it.i === i && ST[it.state] !== 'ok' && it.state !== '失敗');
  }
  function lineRow(l, w) {
    const it = stateOf(l.i), isOpen = open === l.i;
    const tag = it ? `<span class="chip ${ST[it.state] === 'pick' ? 'ok' : 'pending'}">${esc(it.state === 'えらび待ち' ? '聞きくらべ待ち' : it.state)}</span>` : '';
    let h = `<li class="gline${isOpen ? ' open' : ''}${it ? ' doing' : ''}" data-gact="line" data-i="${l.i}"><span class="grole">${esc(l.r)}</span>${tag}<span class="gtext">${esc(l.t)}</span></li>`;
    if (isOpen && !it && !w?.busy) {
      h += `<li class="gedit"><span class="lbl">文言（直さなくてもいい。声だけ作り直すこともできるよ）</span>
        <textarea data-gedit="${l.i}" rows="3">${esc(ls.get('cg_gyouDraft', {})[`${key()}_${sel.ch}_${l.i}`] ?? l.t)}</textarea>
        <small class="vnote">読みがあやしい字は（ひらがな）を添えると読みやすいよ。例：静謐（せいひつ）</small>
        <div class="vrow"><button class="send" data-gact="make" data-i="${l.i}">🎙 作り直す（案を3つ）</button><button class="mini" data-gact="close">やめる</button></div>
        ${ownBox(l.i)}</li>`;
    }
    return h;
  }
  // ナソの音で差し替える（2026-12-15）：Irodori の画面で作った音（PC が一覧を出す）か、手もとのファイル
  function ownBox(i) {
    const o = own && own.i === i && own.key === key() + '_' + sel.ch ? own : null;
    let list;
    if (temoto === undefined) list = '<small class="vnote">一覧を読みこみ中…</small>';
    else if (!temoto?.files?.length) list = '<small class="vnote">まだ Irodori の画面で作った音がないよ</small>';
    else list = `<div class="olist">${temoto.files.map(f => `<div class="orow${o?.kind === 'temoto' && o.name === f.name ? ' on' : ''}">
        <button class="mini" data-gact="oplay" data-n="${esc(f.name)}">▶</button>
        <button class="oname" data-gact="osel" data-i="${i}" data-n="${esc(f.name)}"><b>${esc(f.at)}</b> <small>${esc(f.name.replace(/\.wav$/, ''))}・${f.sec}秒</small></button></div>
        <div class="play" data-oplay="${esc(f.name)}"></div>`).join('')}</div>`;
    const chosen = o ? (o.kind === 'temoto' ? `${o.at}（${o.name}）` : `${o.name}（${Math.round(o.file.size / 1024)}KB）`) : '';
    return `<div class="obox"><span class="lbl">🎤 自分で作った音にする</span>
      <small class="vnote">Irodori の画面で作った音（新しい順）から選ぶか、ファイルを選んでね。上の文言も、作った音に合わせておくと台本も同じに直るよ。</small>
      ${list}
      <label class="mini ofile">📁 ファイルを選ぶ<input type="file" accept="audio/*,.wav,.mp3,.m4a,.ogg,.flac" data-ofile="${i}" hidden></label>
      ${o ? `<p class="breply">えらんだ音：${esc(chosen)}</p>
      <div class="vrow"><button class="send" data-gact="own" data-i="${i}">🎧 この音で差し替える（いまの声と聞きくらべへ）</button></div>` : ''}</div>`;
  }
  async function loadTemoto() {
    try { temoto = await readJson(DIR + '/手もと.json'); } catch { temoto = null; }
    render();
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
  async function sendOwn(i) {
    const l = details[key()].chs[String(sel.ch)].find(x => x.i === i);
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
    const body = { id, ver: sel.ver, work: sel.work, ch: sel.ch, i, role: l.r, text_old: l.t, text, src, at: local() };
    await GDrive.upload(dir, `頼み_${id}.json`, JSON.stringify(body, null, 1));
    sent[id] = body; ls.set('cg_gyouSent', sent);
    const dr = ls.get('cg_gyouDraft', {}); delete dr[`${key()}_${sel.ch}_${i}`]; ls.set('cg_gyouDraft', dr);
    own = null; open = null; render(); tick();
    toast('ボスに送ったよ。そろえ終わったら上に聞きくらべが出るね（1分ほど）');
  }
  function bookRow(it) {
    const cls = { pend: 'pending', ok: 'ok', ng: 'botsu' }[ST[it.state]] || '';
    const changed = it.text && it.text !== it.text_old;
    return `<div class="gbook"><div class="vtop"><span class="work">${esc(VER[it.ver])}・${esc(it.work)}・第${it.ch}章 ${it.i + 1}行${it.role ? `（${esc(it.role)}）` : ''}</span><span class="chip ${cls}">${esc(it.state === '送った' ? 'PC に届くのを待ってる' : it.state)}</span></div>
      <div class="gtext">${esc(it.text)}</div>${changed ? `<small class="vnote">もとは：${esc(it.text_old)}</small>` : ''}${it.note ? `<small class="vnote">${esc(it.note)}</small>` : ''}</div>`;
  }
  function pickCard(it) {
    const done = picked[it.id], changed = it.text && it.text !== it.text_old;
    const c = k => `<div class="cand${done === k ? ' picked' : ''}"><div class="lab"><b>${k === 'now' ? 'いまの声' : k === 'mine' ? 'ナソの音' : '案' + k.slice(1)}</b>
        <button class="pick${done === k ? ' on' : ''}" data-gact="pick" data-id="${esc(it.id)}" data-k="${k}" ${done ? 'disabled' : ''}>${done === k ? '✓ 送った' : k === 'now' ? 'いまのままにする' : 'これにする'}</button></div>
        <div class="play" data-gplay="${esc(it.id)}_${k}"><button class="mini" data-gact="gplay" data-id="${esc(it.id)}" data-k="${k}">▶ 聞く</button></div></div>`;
    return `<article class="card vcard"><div class="vtop"><b>${esc(it.role || '')}</b><span class="work">${esc(VER[it.ver])}・${esc(it.work)}・第${it.ch}章 ${it.i + 1}行</span></div>
      <div class="gtext">${esc(it.text)}</div>${changed ? `<small class="vnote">もとは：${esc(it.text_old)}</small>` : ''}${it.note ? `<small class="vnote">${esc(it.note)}</small>` : ''}
      ${done ? `<p class="breply">${done === 'now' ? 'いまのままにするよ' : '差し替えて章をつなぎ直してるよ（1〜2分）'}</p>` : ''}
      <div class="cands">${(it.cands || []).map(x => c(x.key)).join('')}${c('now')}</div></article>`;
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

  async function make(i) {
    const l = details[key()].chs[String(sel.ch)].find(x => x.i === i);
    const text = (document.querySelector(`[data-gedit="${i}"]`)?.value || '').replace(/\s*\n\s*/g, '').trim();
    if (!text) { toast('文言が空っぽだよ'); return; }
    const id = stamp() + '_' + Math.random().toString(36).slice(2, 6);
    const body = { id, ver: sel.ver, work: sel.work, ch: sel.ch, i, role: l.r, text_old: l.t, text, at: local() };
    const dir = await GDrive.myFolder(REQ_DIR, 'cg_gyouDir');
    await GDrive.upload(dir, `頼み_${id}.json`, JSON.stringify(body, null, 1));
    sent[id] = body; ls.set('cg_gyouSent', sent);
    const dr = ls.get('cg_gyouDraft', {}); delete dr[`${key()}_${sel.ch}_${i}`]; ls.set('cg_gyouDraft', dr);
    open = null; render(); tick();
    toast('ボスに頼んだよ。案ができたら上に出るね');
  }
  async function pick(id, k) {
    const dir = await GDrive.myFolder(REQ_DIR, 'cg_gyouDir');
    await GDrive.upload(dir, `えらぶ_${id}_${stamp()}.json`, JSON.stringify({ id, pick: k, at: new Date().toISOString() }));
    picked[id] = k; ls.set('cg_gyouPicked', picked);
    render(); tick();
    toast(k === 'now' ? 'いまのままにしたよ' : '差し替えを頼んだよ');
  }

  document.addEventListener('input', e => {
    const i = e.target.dataset?.gedit; if (i === undefined) return;
    const dr = ls.get('cg_gyouDraft', {}); dr[`${key()}_${sel.ch}_${i}`] = e.target.value; ls.set('cg_gyouDraft', dr);
  });
  document.addEventListener('change', async e => {
    const oi = e.target.dataset?.ofile;
    if (oi !== undefined) {
      const f = e.target.files?.[0]; if (!f) return;
      if (f.size > 30 * 1024 * 1024) { toast('ファイルが大きすぎるよ（30MB まで）'); return; }
      own = { i: +oi, key: key() + '_' + sel.ch, kind: 'up', name: f.name, file: f }; render(); return;
    }
    if (e.target.dataset?.gsel !== 'work') return;
    sel.work = e.target.value; sel.ch = 0; open = null; fixSel(); render(); load();
  });
  document.addEventListener('click', async e => {
    const pb = e.target.closest('[data-gact="gplay"]');
    if (pb) { play(pb.dataset.id, pb.dataset.k, pb.closest('.play')); return; }
    const b = e.target.closest('[data-gact]'); if (!b) return;
    const a = b.dataset.gact;
    try {
      if (a === 'reload') { load(true); return; }
      if (a === 'ver') { sel.ver = b.dataset.v; open = null; fixSel(); render(); load(); return; }
      if (a === 'ch') { sel.ch = +b.dataset.c; open = null; saveSel(); render(); return; }
      if (a === 'line') { const i = +b.dataset.i; open = open === i ? null : i; render(); if (open !== null) loadTemoto(); return; }
      if (a === 'oplay') { playTemoto(b.dataset.n, document.querySelector(`[data-oplay="${CSS.escape(b.dataset.n)}"]`)); return; }
      if (a === 'osel') {
        const f = temoto.files.find(x => x.name === b.dataset.n);
        own = { i: +b.dataset.i, key: key() + '_' + sel.ch, kind: 'temoto', name: f.name, at: f.at }; render(); return;
      }
      if (a === 'own') {
        if (!confirm('この音を、いまの行と同じ形・音量にそろえて聞きくらべに出すね。いい？')) return;
        b.disabled = true; b.textContent = '送ってるよ…'; await sendOwn(+b.dataset.i); return;
      }
      if (a === 'close') { open = null; render(); return; }
      if (a === 'make') { b.disabled = true; b.textContent = '送ってるよ…'; await make(+b.dataset.i); return; }
      if (a === 'pick') {
        if (b.dataset.k !== 'now' && !confirm('この声に差し替えて、章をつなぎ直すね。いい？')) return;
        b.disabled = true; await pick(b.dataset.id, b.dataset.k); return;
      }
    } catch (err) { toast(err.message); render(); }
  });
  document.addEventListener('gdrive-login', () => { if (!$('#v-gyou').hidden) load(true); });

  // 聞いてチェックから、その行を開いて渡す（2026-12-17）
  let scrollOpen = false;
  function openLine(ver, work, ch, i, text) {
    sel = { ver, work, ch }; saveSel(); open = i; own = null; temoto = undefined; scrollOpen = true;
    const k = `${ver}_${work}_${ch}_${i}`, dr = ls.get('cg_gyouDraft', {});
    if (text != null && dr[k] === undefined) { dr[k] = text; ls.set('cg_gyouDraft', dr); }
  }

  return { load, openLine };
})();
