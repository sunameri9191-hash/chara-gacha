// 聞いてチェック（2026-12-17 ボス。ナソ「YouTube版を自分で聞いて、言い回しや展開のおかしなところを直したい」）
// YouTube 版の章を聞きながら、いまの行が光る。気になった行に付箋（言い回し／展開・流れ／読み・声）を付ける。
//   読む … 音声作品\_行なおし\目次.json・目次\yt_<作品>.json（ts＝行の始まりの秒）・聞いてチェック.json、YouTube版\<作品>\mp3\<章>.mp3
//   書く … My Drive 直下「聞いてチェック」に 付箋_<作品>.json（控え）と 白あんへ_<id>.json（展開・流れの付箋。PC の見張り番が拾って白あんへ）
//   言い回し・読みの付箋は、行なおしタブにその行を開いて渡す
window.Kiki = (function () {
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const { ls } = GDrive;
  const DIR = '_行なおし', OUT_DIR = '聞いてチェック';
  const KIND = { word: '言い回し', flow: '展開・流れ', read: '読み・声' };
  const KCLS = { word: 'fix', flow: 'pending', read: 'ok' };

  let idx = null, details = {}, status = null, sel = ls.get('cg_kikiSel', { work: '', ch: 0 }), busy = false;
  const notes = ls.get('cg_kikiNotes', {});   // 作品 → { "章_行": {kind, memo, text, role, at, sent, gyou} }
  const doneCh = ls.get('cg_kikiDone', {});   // 作品 → { 章: true }
  let editing = null, follow = true, cur = -1, audioKey = '', saveTimer = 0;
  const blobs = new Map();
  const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2600); };
  const local = () => { const d = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4); return d.toISOString().replace('T', ' ').slice(0, 19); };
  const stamp = () => new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
  const saveSel = () => ls.set('cg_kikiSel', sel);
  const wn = () => (notes[sel.work] ||= {});
  async function readJson(path) { const f = await GDrive.byPath(path); return f ? GDrive.media(f.id, 'json') : null; }

  async function load(force) {
    const hd = document.querySelector('header'); if (hd) document.documentElement.style.setProperty('--hh', hd.offsetHeight + 'px');
    if (!GDrive.saved()) { $('#kSum').innerHTML = '<button class="mini login" data-act="login">🔑 Google でログイン</button>'; $('#kHead').innerHTML = $('#kList').innerHTML = $('#kBox').innerHTML = ''; return; }
    if (busy) return; busy = true;
    try {
      if (!idx || force) { $('#kSum').textContent = '読みこみ中…'; idx = await readJson(DIR + '/目次.json'); details = {}; }
      if (!status || force) status = await readJson(DIR + '/聞いてチェック.json').catch(() => null);
      const ws = works();
      if (!ws.length) { $('#kSum').textContent = 'まだ聞ける YouTube 版がないよ'; return; }
      if (!ws.find(w => w.name === sel.work)) { sel.work = ws[0].name; sel.ch = 0; }
      const w = ws.find(w => w.name === sel.work);
      if (!w.chs.find(c => c.ch === sel.ch)) sel.ch = w.chs[0]?.ch || 0;
      saveSel();
      if (force || !details[sel.work]) details[sel.work] = await readJson(`${DIR}/目次/yt_${sel.work}.json`);
      render(); loadAudio();
    } catch (e) { $('#kSum').innerHTML = `<span class="err">${esc(e.message)}</span> <button class="mini" data-kact="reload">↻</button>`; }
    finally { busy = false; }
  }
  const works = () => (idx?.works || []).filter(w => w.ver === 'yt');
  const lines = () => details[sel.work]?.chs?.[String(sel.ch)] || [];
  const times = () => details[sel.work]?.ts?.[String(sel.ch)] || [];
  const chNotes = ch => Object.entries(wn()).filter(([k]) => +k.split('_')[0] === ch);

  // ---------- 画面 ----------
  function render() {
    const ws = works(), w = ws.find(x => x.name === sel.work), all = Object.values(wn());
    const open = all.filter(n => !n.sent && !n.gyou).length;
    $('#kSum').innerHTML = `聞きながら、気になった行で「✋ ここ気になる」。付箋 <b class="count">${all.length}</b>${open ? `（まだ渡していない ${open}）` : ''}${all.length ? ' <button class="mini" data-kact="box">付箋のまとめ ↓</button>' : ''} <button class="mini" data-kact="reload">↻</button>`;
    let h = `<select class="gsel" data-ksel="work">${ws.map(x => {
      const n = Object.keys(notes[x.name] || {}).length, d = Object.keys(doneCh[x.name] || {}).length;
      return `<option value="${esc(x.name)}" ${x.name === sel.work ? 'selected' : ''}>${esc(x.name)}（${d}/${x.chs.length}章${n ? `・付箋${n}` : ''}）${x.busy ? `（${esc(x.busy)}）` : ''}</option>`;
    }).join('')}</select>`;
    if (w) h += `<div class="wtabs gch">${w.chs.map(c => {
      const n = chNotes(c.ch).length, d = doneCh[sel.work]?.[c.ch];
      return `<button class="mini${c.ch === sel.ch ? ' on' : ''}" data-kact="ch" data-c="${c.ch}">${d ? '✓ ' : ''}${esc(c.title)}${n ? ` <b class="kn">${n}</b>` : ''}</button>`;
    }).join('')}</div>`;
    $('#kHead').innerHTML = h;
    renderList(); renderBox();
  }
  function renderList() {
    const ls_ = lines(), ts = times(), nn = wn();
    const d = details[sel.work];
    if (d === undefined) { $('#kList').innerHTML = '<p class="empty2">読みこみ中…</p>'; return; }
    if (!d) { $('#kList').innerHTML = '<p class="empty2">この作品のセリフ一覧が見つからない。↻ で読み直してね</p>'; return; }
    const done = doneCh[sel.work]?.[sel.ch];
    let h = `<div class="vrow kdone"><button class="mini${done ? ' on' : ''}" data-kact="done">${done ? '✓ この章は聞き終わった' : '☐ この章を聞き終わった'}</button>
      <label class="kfollow"><input type="checkbox" data-kfollow ${follow ? 'checked' : ''}> いまの行についていく</label></div>`;
    if (!ts.length) h += '<p class="vnote">この章は行の時刻がまだないので、行をタップしても飛べないよ（PC が目次を作り直すと出る）</p>';
    h += `<ol class="glines klines">${ls_.map(l => {
      const n = nn[`${sel.ch}_${l.i}`];
      const tag = n ? `<span class="chip ${KCLS[n.kind] || ''}">✋${n.kind ? KIND[n.kind] : ''}${n.sent ? '・送った' : n.gyou ? '・行なおしへ' : ''}</span>` : '';
      let li = `<li class="gline kline${l.i === cur ? ' now' : ''}${n ? ' marked' : ''}" data-kact="line" data-i="${l.i}"><span class="grole">${esc(l.r)}</span>${tag}<span class="gtext">${esc(l.t).replace(/^(\[[^\]]*\])/, '<small class="ktag">$1</small>')}</span>${n?.memo ? `<small class="vnote">メモ：${esc(n.memo)}</small>` : ''}</li>`;
      if (editing === l.i) li += editBox(l, n);
      return li;
    }).join('')}</ol>`;
    h += endNav();
    $('#kList').innerHTML = h;
  }
  // 章の最後：次の章へ／上へ戻る（2026-12-17 ナソ「最後まで行ったら、次の章のチェックに続けて行けるように」）
  function nextCh() {
    const ws = works(), w = ws.find(x => x.name === sel.work); if (!w) return null;
    const k = w.chs.findIndex(c => c.ch === sel.ch);
    if (k >= 0 && k < w.chs.length - 1) return { work: w.name, ch: w.chs[k + 1].ch, title: w.chs[k + 1].title };
    const nw = ws[ws.indexOf(w) + 1];
    return nw?.chs?.length ? { work: nw.name, ch: nw.chs[0].ch, title: `${nw.name}・${nw.chs[0].title}`, other: true } : null;
  }
  function endNav() {
    const n = nextCh();
    return `<div class="vrow kend" id="kEnd">
      <button class="mini" data-kact="top">⬆ 上へ戻る</button>
      ${n ? `<button class="send" data-kact="next">${n.other ? '次の作品へ' : '次の章へ'} ▶<small>${esc(n.title)}</small></button>` : '<span class="vnote">この作品の最後の章だよ</span>'}
    </div>`;
  }
  function goNext(play) {
    const n = nextCh(); if (!n) return;
    const other = n.work !== sel.work;
    sel.work = n.work; sel.ch = n.ch; editing = null; saveSel();
    window.scrollTo({ top: 0 });
    const after = () => { if (play) audio()?.play().catch(() => { }); };
    if (other) { load(); return; }
    render(); loadAudio().then(after);
  }
  function editBox(l, n) {
    n = n || {};
    return `<li class="gedit kedit"><span class="lbl">✋ どこが気になる？（あとで決めてもいいよ）</span>
      <div class="vrow">${Object.entries(KIND).map(([k, v]) => `<button class="opt" data-kact="kind" data-k="${k}" aria-pressed="${n.kind === k}">${v}</button>`).join('')}</div>
      <textarea data-kmemo="${l.i}" rows="2" placeholder="ひとことメモ（なくてもいい）">${esc(n.memo || '')}</textarea>
      <div class="vrow"><button class="send" data-kact="save" data-i="${l.i}">付箋を付ける</button>${n.at ? `<button class="mini" data-kact="unmark" data-i="${l.i}">付箋をはがす</button>` : ''}<button class="mini" data-kact="close">とじる</button></div></li>`;
  }
  // 付箋のまとめ（作品ごと）と、白あんに送ったもののようす
  function renderBox() {
    const ent = Object.entries(wn()).sort((a, b) => { const [x, y] = [a[0].split('_').map(Number), b[0].split('_').map(Number)]; return x[0] - y[0] || x[1] - y[1]; });
    const flow = ent.filter(([, n]) => n.kind === 'flow' && !n.sent), fix = ent.filter(([, n]) => (n.kind === 'word' || n.kind === 'read') && !n.gyou), none = ent.filter(([, n]) => !n.kind);
    const sent = Object.entries(status?.sent || {}).filter(([, s]) => s.work === sel.work).sort((a, b) => String(b[1].at).localeCompare(String(a[1].at)));
    const lost = status?.lost?.[sel.work] || [];
    const row = ([k, n], act) => { const [ch, i] = k.split('_'); return `<div class="krow"><small>第${ch}章 ${+i + 1}行 ${esc(n.role || '')}</small> <span class="gtext">${esc(n.text)}</span>${n.memo ? `<small class="vnote">メモ：${esc(n.memo)}</small>` : ''}${act || ''}</div>`; };
    let h = '';
    if (none.length) h += `<details class="vdone"><summary>種類がまだの付箋（${none.length}）</summary>${none.map(e => row(e, `<button class="mini" data-kact="go" data-k="${e[0]}">この行へ</button>`)).join('')}</details>`;
    if (fix.length) h += `<details class="vdone" open><summary>✂ 言い回し・読みの付箋（${fix.length}）</summary><p class="vnote">「行なおしで直す」で、その行を行なおしタブで開くよ。文言を直して作り直してね。</p>${fix.map(e => row(e, `<div class="vrow"><button class="mini" data-kact="gyou" data-k="${e[0]}">✂ 行なおしで直す</button><button class="mini" data-kact="go" data-k="${e[0]}">聞き直す</button></div>`)).join('')}</details>`;
    if (flow.length) h += `<details class="vdone" open><summary>📨 展開・流れの付箋（${flow.length}）</summary><p class="vnote">作品ごとにまとめて白あんに送るよ。白あんが直した章は、朝4時に声から作り直す（その章の行なおしの声は消えるけど、直した文言はかけ直すよ）。</p>
      ${flow.map(e => row(e, `<button class="mini" data-kact="go" data-k="${e[0]}">聞き直す</button>`)).join('')}
      <textarea id="kAll" rows="2" placeholder="白あんへ全体のひとこと（なくてもいい）">${esc(ls.get('cg_kikiAll', {})[sel.work] || '')}</textarea>
      <div class="vrow"><button class="send" data-kact="send">📨 白あんに送る（${flow.length}枚）</button></div></details>`;
    if (sent.length) h += `<details class="vdone" ${sent.some(([, s]) => s.state !== 'おわり') ? 'open' : ''}><summary>白あんに送ったもの（${sent.length}）</summary>${sent.map(([, s]) =>
      `<div class="krow"><span class="chip ${s.state === 'おわり' ? 'ok' : s.state === 'とまった' ? 'botsu' : 'pending'}">${esc(s.state)}</span> <small>${esc(String(s.at).slice(5))}・${s.n || ''}枚</small><small class="vnote">${esc(s.note || '')}</small></div>`).join('')}</details>`;
    const mine = Object.values(ls.get('cg_kikiSent', {})).filter(x => x.work === sel.work && !status?.sent?.[x.id]);
    if (mine.length) h += `<p class="vnote">PC に届くのを待っている送りもの ${mine.length}つ（30秒ほど）</p>`;
    if (lost.length) h += `<details class="vdone" open><summary>⚠ 台本の作り直しで見つからなくなった直し（${lost.length}）</summary><p class="vnote">行なおしで直した文言が、新しい台本の中に見つからなかったよ。もう一度直すなら行なおしタブで。</p>${lost.map(x =>
      `<div class="krow"><small>第${x.ch}章 ${esc(x.role || '')}</small> <span class="gtext">${esc(x.new)}</span><small class="vnote">もとは：${esc(x.old)}</small></div>`).join('')}</details>`;
    h += '<p class="note">おすすめの順番：展開の直しを先に送る → 白あんが書き直す → 声ができたら言い回しを行なおしで。</p>';
    $('#kBox').innerHTML = h;
  }

  // ---------- 音 ----------
  async function loadAudio() {
    const w = works().find(x => x.name === sel.work), c = w?.chs.find(x => x.ch === sel.ch);
    const k = `${sel.work}/${sel.ch}`;
    if (!c || audioKey === k) return;
    audioKey = k; cur = -1;
    const box = $('#kPlayer');
    box.innerHTML = '<small>音を取ってきてるよ…（1章で数MB）</small>';
    try {
      let url = blobs.get(k);
      if (!url) {
        const f = await GDrive.byPath(`YouTube版/${sel.work}/mp3/${c.title}.mp3`);
        if (!f) { if (audioKey === k) box.innerHTML = '<p class="vnote">この章はいま声の作り直し待ち（mp3 がまだない）。できたら聞けるよ</p>'; return; }
        url = URL.createObjectURL(await GDrive.media(f.id, 'blob')); blobs.set(k, url);
      }
      if (audioKey !== k) return;
      box.innerHTML = `<audio controls preload="auto" src="${url}"></audio>
        <div class="vrow kbar"><button class="mini" data-kact="back">⏪ 5秒</button><button class="send" data-kact="mark">✋ ここ気になる</button></div>`;
      const a = box.querySelector('audio');
      a.addEventListener('timeupdate', onTime);
      a.addEventListener('ended', () => { (doneCh[sel.work] ||= {})[sel.ch] = true; ls.set('cg_kikiDone', doneCh); const p = ls.get('cg_kikiPos', {}); delete p[k]; ls.set('cg_kikiPos', p); render(); document.getElementById('kEnd')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); toast('この章は聞き終わったよ。下の「次の章へ」で続けられるよ'); });
      const at = ls.get('cg_kikiPos', {})[k];
      if (at) a.currentTime = at;
    } catch (e) { box.innerHTML = `<small class="err">${esc(e.message)}</small> <button class="mini" data-kact="reaudio">もう一度</button>`; }
  }
  function lineAt(t) {
    const ts = times(); let lo = 0, hi = ts.length - 1, r = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (ts[m] <= t + 0.05) { r = m; lo = m + 1; } else hi = m - 1; }
    return r;
  }
  let posT = 0;
  function onTime(e) {
    const a = e.target, i = lineAt(a.currentTime);
    if (Date.now() - posT > 3000) { posT = Date.now(); const p = ls.get('cg_kikiPos', {}); p[audioKey] = a.currentTime; ls.set('cg_kikiPos', p); }
    if (i === cur) return;
    document.querySelector('.kline.now')?.classList.remove('now');
    cur = i;
    const li = document.querySelector(`.kline[data-i="${i}"]`);
    if (li) { li.classList.add('now'); if (follow && editing === null && !a.paused) li.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
  }
  const audio = () => $('#kPlayer audio');

  // ---------- 付箋 ----------
  function mark(i) {
    const l = lines().find(x => x.i === i); if (!l) return;
    const k = `${sel.ch}_${i}`, nn = wn();
    if (!nn[k]) { nn[k] = { kind: '', memo: '', text: l.t, role: l.r, at: local() }; persist(); }
    editing = i; renderList(); renderBox(); headCount();
    document.querySelector('.kedit')?.scrollIntoView({ block: 'center' });
  }
  function headCount() { const keep = editing; render(); editing = keep; }
  function persist() {
    ls.set('cg_kikiNotes', notes);
    clearTimeout(saveTimer); const work = sel.work;
    saveTimer = setTimeout(() => backup(work).catch(() => { }), 4000);
  }
  // 付箋の控えをドライブにも（スマホを替えても残るように。PC は読まない）
  async function backup(work) {
    const dir = await GDrive.myFolder(OUT_DIR, 'cg_kikiDir');
    const ids = ls.get('cg_kikiFiles', {}), body = JSON.stringify({ work, at: local(), notes: notes[work] || {}, done: doneCh[work] || {} }, null, 1);
    if (ids[work]) { try { await GDrive.update(ids[work], body); return; } catch { } }
    ids[work] = await GDrive.upload(dir, `付箋_${work}.json`, body); ls.set('cg_kikiFiles', ids);
  }
  async function sendFlow(b) {
    const flow = Object.entries(wn()).filter(([, n]) => n.kind === 'flow' && !n.sent);
    if (!flow.length) return;
    const memo = ($('#kAll')?.value || '').trim();
    if (!confirm(`展開・流れの付箋 ${flow.length}枚を白あんに送るね。いい？`)) return;
    b.disabled = true; b.textContent = '送ってるよ…';
    const id = stamp() + '_' + Math.random().toString(36).slice(2, 6);
    const body = { id, work: sel.work, at: local(), memo, notes: flow.map(([k, n]) => { const [ch, i] = k.split('_').map(Number); return { ch, i, role: n.role, text: n.text, memo: n.memo }; }) };
    const dir = await GDrive.myFolder(OUT_DIR, 'cg_kikiDir');
    await GDrive.upload(dir, `白あんへ_${id}.json`, JSON.stringify(body, null, 1));
    for (const [, n] of flow) n.sent = id;
    const s = ls.get('cg_kikiSent', {}); s[id] = { id, work: sel.work, at: body.at }; ls.set('cg_kikiSent', s);
    const all = ls.get('cg_kikiAll', {}); delete all[sel.work]; ls.set('cg_kikiAll', all);
    persist(); render();
    toast('ボスに渡したよ。白あんに頼んで、ようすはここに出るね');
  }
  function toGyou(k) {
    const n = wn()[k]; const [ch, i] = k.split('_').map(Number);
    n.gyou = local(); persist();
    audio()?.pause();
    Gyou.openLine('yt', sel.work, ch, i, n.text);
    document.querySelector('.tabs button[data-tab="gyou"]')?.click();
    if (n.memo) setTimeout(() => toast('メモ：' + n.memo), 800);
  }
  function go(k) {
    const [ch, i] = k.split('_').map(Number);
    if (ch !== sel.ch) { sel.ch = ch; saveSel(); editing = null; render(); loadAudio().then(() => seek(i)); return; }
    seek(i);
  }
  function seek(i) {
    const t = times()[i], a = audio();
    const li = document.querySelector(`.kline[data-i="${i}"]`); li?.scrollIntoView({ block: 'center' });
    if (a && t !== undefined) { a.currentTime = t; a.play().catch(() => { }); }
  }

  // ---------- 操作 ----------
  document.addEventListener('change', e => {
    if (e.target.dataset?.ksel === 'work') { sel.work = e.target.value; sel.ch = 0; editing = null; saveSel(); load(); return; }
    if (e.target.dataset?.kfollow !== undefined) { follow = e.target.checked; }
  });
  document.addEventListener('input', e => {
    if (e.target.id === 'kAll') { const all = ls.get('cg_kikiAll', {}); all[sel.work] = e.target.value; ls.set('cg_kikiAll', all); }
  });
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-kact]'); if (!b) return;
    const a = b.dataset.kact;
    try {
      if (a === 'reload') { audioKey = ''; load(true); return; }
      if (a === 'reaudio') { audioKey = ''; blobs.delete(`${sel.work}/${sel.ch}`); loadAudio(); return; }
      if (a === 'ch') { sel.ch = +b.dataset.c; editing = null; saveSel(); render(); loadAudio(); window.scrollTo({ top: 0 }); return; }
      if (a === 'line') {
        const i = +b.dataset.i;
        if (!times().length) { mark(i); return; }
        if (wn()[`${sel.ch}_${i}`] && editing !== i) { editing = i; renderList(); return; }
        seek(i); return;
      }
      if (a === 'mark') { const x = audio(); const i = cur >= 0 ? cur : 0; x?.pause(); mark(i); return; }
      if (a === 'back') { const x = audio(); if (x) x.currentTime = Math.max(0, x.currentTime - 5); return; }
      if (a === 'kind') {
        const n = wn()[`${sel.ch}_${editing}`]; if (!n) return;
        n.kind = n.kind === b.dataset.k ? '' : b.dataset.k;
        document.querySelectorAll('.kedit [data-kact="kind"]').forEach(x => x.setAttribute('aria-pressed', x.dataset.k === n.kind));
        persist(); return;
      }
      if (a === 'save') {
        const i = +b.dataset.i, n = wn()[`${sel.ch}_${i}`];
        if (n) { n.memo = (document.querySelector(`[data-kmemo="${i}"]`)?.value || '').trim(); persist(); }
        editing = null; render(); toast('付箋を付けたよ'); audio()?.play().catch(() => { }); return;
      }
      if (a === 'unmark') { delete wn()[`${sel.ch}_${+b.dataset.i}`]; editing = null; persist(); render(); return; }
      if (a === 'close') { editing = null; renderList(); return; }
      if (a === 'done') { const d = (doneCh[sel.work] ||= {}); if (d[sel.ch]) delete d[sel.ch]; else d[sel.ch] = true; ls.set('cg_kikiDone', doneCh); persist(); render(); return; }
      if (a === 'top') { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
      if (a === 'next') { goNext(true); return; }
      if (a === 'box') { $('#kBox').scrollIntoView({ behavior: 'smooth' }); return; }
      if (a === 'go') { go(b.dataset.k); return; }
      if (a === 'gyou') { toGyou(b.dataset.k); return; }
      if (a === 'send') { await sendFlow(b); return; }
    } catch (err) { toast(err.message); render(); }
  });
  document.addEventListener('gdrive-login', () => { if (!$('#v-kiki').hidden) load(true); });

  return { load };
})();
