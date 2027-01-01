// 聞いてチェック（2026-12-17 ボス。ナソ「YouTube版を自分で聞いて、言い回しや展開のおかしなところを直したい」）
// YouTube 版の章を聞きながら、いまの行が光る。気になった行に付箋（種類は PICK の6つ）を付ける。
//   読む … 音声作品\_行なおし\目次.json・目次\yt_<作品>.json（ts＝行の始まりの秒）・聞いてチェック.json、YouTube版\<作品>\mp3\<章>.mp3
//   書く … My Drive 直下「聞いてチェック」に 付箋_<作品>.json（控え）と 白あんへ_<id>.json（展開・流れの付箋。PC の見張り番が拾って白あんへ）
//   言い回し・読みの付箋は、その場で行の下に行なおしの箱（gyou.js）を開く
// 2026-12-17 夜 ナソ「聞くタブに行なおしタブをまとめて」：ナソ用／YouTube 用の切りかえ、行ごとの ✂、
//   上に聞きくらべ待ち・頼んだ行。ナソ用は 目次\nasu_<作品>.json と <作品>\mp3\<章>.mp3（展開・流れの付箋は YouTube 用だけ）
// 2026-12-20 ナソ「どの端末でも同じチェックに」：付箋・聞き終わった章の✓・続きの位置を、付箋_<作品>.json で端末をまたいでそろえる。
//   開いたとき・↻・アプリに戻ったときに読んで混ぜ、変えたら4秒後に書き戻す。項目ごとに「変えた時刻」を持ち、新しい方が勝つ（はがした・外したも残る）
// 2026-12-20 ナソ「作品を最後までチェックしたら、ボスに修正を依頼するボタン。ボスが読みに来て直す。直した後を確かめられるように」
//   全部の章に✓ → 「🛠 ボスに修正を依頼」で「聞いてチェック」に 修正依頼_<id>.json を置く。PC のボスが拾って、展開・言い回し・読みを全部直す（白あんには回さない）
//   付箋の段階：🟡チェック中 → 🔵直し中 → 🟠確認待ち → 🟢確認OK。ボスは _行なおし/聞いてチェック.json の req に進み具合を書く
//   🟠 の行は上の「最終チェック」にしまってある（開くと確認待ちの行だけ並ぶ）。聞いて「これでOK」か「まだ直したい」（🟡に戻る）
// 2026-12-23 ナソ「販売用のチェックは、かぶる所が多いから、本当に必要なところだけ分かるように」：
//   販売用は、同じ作品の YouTube 用・ナソ用の目次と、章ごとに並び（役＋文）をくらべる。くらべるのは端末の中だけ。
//   add＝YouTube 用に無い行（差し込んだ所）／fresh＝どちらの版にも無い行（声が新しい行）／seam＝行が抜けただけのつなぎ目。
//   見せ方は3つ（差し込んだ所／声が新しい行だけ／全部）。それ以外はたたんで、再生も飛ばす。まったく同じ章は聞かなくてよい（✓ と同じあつかい）
window.Kiki = (function () {
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const { ls } = GDrive;
  const DIR = '_行なおし', OUT_DIR = '聞いてチェック';
  // 2026-12-31 付箋の種類を6つに（ナソ「私が依頼を出した傾向を見て、新しい形に」→「このタブでやってほしいな」）。展開・流れは「作品全体へのお願い」の欄で書く
  const PICK = { act: '演技・気持ち', line: 'セリフ・話', voice: '音が変・声がちがう', read: '読み・イントネーション', pace: '間・速さ', cut: 'いらない' };
  const KIND = { ...PICK, word: '言い回し', flow: '展開・流れ' };   // word・flow は前の種類。付けてある付箋の表示にだけ使う
  const KCLS = { act: 'pending', line: 'fix', voice: 'fix', read: 'ok', pace: 'ok', cut: 'botsu', word: 'fix', flow: 'pending' };

  const VER = { yt: 'YouTube 用', nasu: 'ナソ用', seijin: '販売用' };
  // 版ごとの、付箋の鍵の頭・音と続きの位置の鍵の頭（フォルダは目次の dir があればそれ。2026-12-22 販売用を足した）
  const NP = { yt: '', nasu: 'ナソ用:', seijin: '販売用:' }, AP = { yt: '', nasu: 'nasu/', seijin: 'seijin/' };
  const verOf = w => w.startsWith(NP.nasu) ? 'nasu' : w.startsWith(NP.seijin) ? 'seijin' : 'yt';   // 付箋の鍵 → 版
  const POSRE = /^(nasu\/|seijin\/)?(.+)\/(\d+)$/;
  const verOfPos = a => a === AP.nasu ? 'nasu' : a === AP.seijin ? 'seijin' : 'yt';
  let idx = null, hide = null, details = {}, heroes = null, pub = null, status = null, kawa = null, sel = ls.get('cg_kikiSel', { ver: 'yt', work: '', ch: 0 }), busy = false;
  if (!VER[sel.ver]) sel.ver = 'yt';
  const notes = ls.get('cg_kikiNotes', {});   // 作品（ナソ用は「ナソ用:作品」）→ { "章_行": {kind, memo, text, role, at, sent, gyou} }
  const mkOk = ls.get('cg_kikiMk', {});   // 同じ鍵 → { 変わった行の印の id: true }（確かめて消した印）
  const doneCh = ls.get('cg_kikiDone', {});   // 同じ鍵 → { 章: true }
  let editing = null, follow = true, cur = -1, audioKey = '';
  const saveTimers = {};
  const blobs = new Map();
  const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2600); };
  const local = () => { const d = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4); return d.toISOString().replace('T', ' ').slice(0, 19); };
  const stamp = () => new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
  const saveSel = () => ls.set('cg_kikiSel', sel);
  const nk = (w = sel.work, v = sel.ver) => NP[v] + w;   // 付箋・聞き終わりの鍵（YouTube 用は前のまま）
  const wn = () => (notes[nk()] ||= {});
  const dk = () => `${sel.ver}_${sel.work}`;
  async function readJson(path) { const f = await GDrive.byPath(path); return f ? GDrive.media(f.id, 'json') : null; }

  // ---------- 番号の付け直し（2026-12-21）----------
  // 作品番号を 01〜47 の通し番号に付け直した（lore 音声作品_番号の対応表.md）。この端末に残っている付箋・聞き終わり・続きの位置・
  // えらんでいた作品が古い番号の名前（「41獣人の里と…」など）のままだと、作品をえらぶ欄と合わないので、目次の名前に読みかえる。
  // 番号を外した題名で 1つだけ合うときだけ読みかえる（同じ題名が2つあれば触らない）。
  const bare = s => String(s || '').replace(/^\[[^\]]*\]/, '').replace(/^\d+/, '').trim();
  let renMap = null;
  function ren(w) {   // 作品名（「ナソ用:」付きも）→ いまの名前
    if (!renMap || !w) return w;
    const pre = NP[verOf(w)], n = w.slice(pre.length);
    return pre + (renMap.get(n) || n);
  }
  function migrate() {
    const names = new Set((idx?.works || []).map(x => x.name)), byTitle = new Map();
    for (const n of names) { const t = bare(n); byTitle.set(t, byTitle.has(t) ? null : n); }
    renMap = new Map();
    const look = n => { if (!n || names.has(n)) return; const m = byTitle.get(bare(n)); if (m) renMap.set(n, m); };
    const raw = w => w.slice(NP[verOf(w)].length);
    for (const w of [...Object.keys(notes), ...Object.keys(doneCh), ...Object.keys(mkOk), ...Object.keys(meta), ...Object.keys(snap), ...Object.keys(ls.get('cg_kikiFiles', {}))]) look(raw(w));
    for (const k of Object.keys(ls.get('cg_kikiPos', {}))) { const m = k.match(POSRE); if (m) look(m[2]); }
    look(sel.work);
    if (!renMap.size) return;
    const moveObj = (o, mergeFn) => { let ch = false; for (const k of Object.keys(o)) { const nk2 = ren(k); if (nk2 === k) continue; o[nk2] = k in o && nk2 in o ? mergeFn(o[k], o[nk2]) : o[k]; delete o[k]; ch = true; } return ch; };
    const both = (a, b) => ({ ...a, ...b });
    const metaMax = (a, b) => { const o = {}; for (const t of T3) { o[t] = { ...(a[t] || {}) }; for (const [k, v] of Object.entries(b[t] || {})) o[t][k] = Math.max(o[t][k] || 0, v); } return o; };
    moveObj(notes, both); moveObj(doneCh, both); moveObj(mkOk, both); moveObj(meta, metaMax);
    for (const k of Object.keys(snap)) if (ren(k) !== k) { delete snap[k]; snap[ren(k)] = {}; }   // 次の stamp3 で、読みかえた分を「いま変えた」とみなしてドライブへ書き戻す
    const pos = ls.get('cg_kikiPos', {});
    for (const k of Object.keys(pos)) { const m = k.match(POSRE); if (m && renMap.has(m[2])) { const nk2 = `${m[1] || ''}${renMap.get(m[2])}/${m[3]}`; if (!(nk2 in pos)) pos[nk2] = pos[k]; delete pos[k]; } }
    const files = ls.get('cg_kikiFiles', {}); for (const k of Object.keys(files)) if (ren(k) !== k) { if (!files[ren(k)]) files[ren(k)] = files[k]; delete files[k]; }
    const all = ls.get('cg_kikiAll', {}); moveObj(all, (a, b) => b || a);
    for (const k of ['cg_kikiOne', 'cg_kikiOneDraft']) { const o = ls.get(k, {}); moveObj(o, (a, b) => Array.isArray(a) ? [...a, ...b] : b || a); ls.set(k, o); }
    const reqs = ls.get('cg_kikiReqs', {}); for (const r of Object.values(reqs)) if (r?.key) r.key = ren(r.key);
    if (renMap.has(sel.work)) { sel.work = renMap.get(sel.work); saveSel(); }
    ls.set('cg_kikiNotes', notes); ls.set('cg_kikiDone', doneCh); ls.set('cg_kikiMk', mkOk); ls.set('cg_kikiMeta', meta); ls.set('cg_kikiSnap', snap);
    ls.set('cg_kikiPos', pos); ls.set('cg_kikiFiles', files); ls.set('cg_kikiAll', all); ls.set('cg_kikiReqs', reqs);
    ls.set('cg_kikiSeen', {});   // ドライブの 付箋_*.json を全部読み直して、古い名前の中身も読みかえて混ぜる
    for (const w of new Set([...renMap.values()])) { for (const v of Object.values(NP)) if (notes[v + w] || doneCh[v + w] || mkOk[v + w]) stamp3(v + w); }
  }

  // 2026-12-31 直しが終わると目次が書き直される（中身が変わったときだけ）。開きっぱなしの画面は古い行と音を持ったままなので、
  // もどってきたときに目次の日時を見て、変わっていたら読み直す。聞いている最中・書いている最中はそっとしておく（続きの位置は端末に残る）
  const detailAt = {};
  async function readDetail(k) {
    const f = await GDrive.byPath(`${DIR}/目次/${k}.json`);
    if (!f) return null;
    const d = await GDrive.media(f.id, 'json'); detailAt[k] = f.modifiedTime; return d;
  }
  let lastNewer = 0;
  const inUse = () => busy || editing !== null || (audio() && !audio().paused) || !!document.querySelector('#v-kiki .gedit')
    || !!document.activeElement?.matches?.('#v-kiki textarea, #v-kiki input, #v-kiki select');
  async function newer() {
    const k = dk();
    if (!GDrive.saved() || !detailAt[k] || inUse() || Date.now() - lastNewer < 30000) return;
    lastNewer = Date.now();
    const f = await GDrive.byPath(`${DIR}/目次/${k}.json`).catch(() => null);
    if (!f || f.modifiedTime === detailAt[k] || k !== dk() || inUse()) return;
    audioKey = ''; blobs.clear(); await load(true);
  }
  async function load(force) {
    const hd = document.querySelector('header'); if (hd) document.documentElement.style.setProperty('--hh', hd.offsetHeight + 'px');
    if (!GDrive.saved()) { $('#kSum').innerHTML = '<button class="mini login" data-act="login">🔑 Google でログイン</button>'; $('#kHead').innerHTML = $('#kList').innerHTML = $('#kBox').innerHTML = $('#kPick').innerHTML = $('#kBook').innerHTML = $('#kDone').innerHTML = ''; return; }
    if (busy) return; busy = true;
    try {
      if (!idx || force) { $('#kSum').textContent = '読みこみ中…'; const h = await readJson(DIR + '/聞くタブ_引っこめ.json'); idx = await readJson(DIR + '/目次.json'); hide = h; details = {}; bases = {}; migrate(); }
      if (!status || force) { status = await readJson(DIR + '/聞いてチェック.json').catch(() => null); lastStatus = Date.now(); }
      if (!kawa || force) kawa = await readKawa();
      if (!pub || force) pub = await readJson(DIR + '/公開順.json').catch(() => null);
      if (!heroes || force) { heroes = await readJson(DIR + '/ヒロインの名前.json').catch(() => null); Gyou.setHeroes(heroes); }
      const pulled = pull(force || !lastPull);   // 待たずに描く。ほかの端末の分が混ざったら描き直す
      Gyou.load();
      if (pick) await pickOnOpen(pulled);
      if (!works().length) sel.ver = ['yt', 'nasu', 'seijin'].find(v => worksOf(v).length) || sel.ver;
      const ws = works();
      if (!ws.length) { renderEmpty(); return; }
      if (!ws.find(w => w.name === sel.work)) { sel.work = ws[0].name; sel.ch = 0; }
      const w = ws.find(w => w.name === sel.work);
      const fresh0 = !w.chs.find(c => c.ch === sel.ch);
      if (fresh0) sel.ch = w.chs[0]?.ch || 0;
      saveSel();
      if (force || !details[dk()]) details[dk()] = await readDetail(dk());
      if (sel.ver === 'seijin' && !bases[sel.work]) {   // くらべる相手。読めなければ今までどおり全部出す
        const [yt, nasu] = await Promise.all(['yt', 'nasu'].map(v => readJson(`${DIR}/目次/${v}_${sel.work}.json`).catch(() => null)));
        bases[sel.work] = { yt, nasu }; if (details[dk()]) delete details[dk()]._diff;
      }
      if (fresh0) { const c = w.chs.find(c => !isDone(c.ch)); if (c) { sel.ch = c.ch; saveSel(); } }   // 開いたら、まだ聞いていない章から
      render(); loadAudio();
    } catch (e) { $('#kSum').innerHTML = `<span class="err">${esc(e.message)}</span> <button class="mini" data-kact="reload">↻</button>`; }
    finally { busy = false; }
  }
  // ---------- 開いたときの作品（2026-12-26 ナソ「最終チェックが途中の作品を、いつも最初に」）----------
  // 途中＝🟠確認待ちがある／聞き始めたのに全部の章に✓が付いていない／全部聞いたのに 🟡 の付箋を渡していない
  let pick = true, touched = false;
  const open_ = () => { pick = true; load(); };
  async function midCheck(w, v) {
    const k = nk(w.name, v), ns = Object.entries(notes[k] || {});
    if (checkCount(w.name, v)) return true;
    const started = ns.length || Object.keys(doneCh[k] || {}).length || Object.keys(posOf(k)).length;
    if (!started) return false;
    if (ns.some(([key, n]) => stOf(key, n, w.name, v) === 'wait')) return true;
    if (w.chs.every(c => doneCh[k]?.[c.ch])) return false;
    if (v === 'seijin' && !bases[w.name]) {   // YouTube 用と同じ章は聞かなくてOKなので、くらべてから決める
      const [own, yt, nasu] = await Promise.all(['seijin', 'yt', 'nasu'].map(x => readJson(`${DIR}/目次/${x}_${w.name}.json`).catch(() => null)));
      if (own) details[`seijin_${w.name}`] = own;
      bases[w.name] = { yt, nasu };
    }
    return !w.chs.every(c => isDone(c.ch, w.name, v));
  }
  // いま選んでいる作品が途中ならそのまま。ちがえば、途中の中でいちばん最近さわった作品にする。選び直したら true
  async function pickWork() {
    const now = worksOf(sel.ver).find(w => w.name === sel.work);
    if (now && await midCheck(now, sel.ver)) return false;
    const last = k => Math.max(0, ...T3.flatMap(t => Object.values(meta[k]?.[t] || {})));
    const all = ['yt', 'nasu', 'seijin'].flatMap(v => worksOf(v).map(w => ({ v, w, at: last(nk(w.name, v)) }))).sort((a, b) => b.at - a.at);
    for (const { v, w } of all) {
      if (!await midCheck(w, v)) continue;
      sel.ver = v; sel.work = w.name; sel.ch = 0; editing = null; Gyou.close(); saveSel();
      return true;
    }
    return false;
  }
  async function pickOnOpen(pulled) {
    if (audio() && !audio().paused) { pick = false; return; }   // 流している最中は動かさない
    touched = false;
    // ほかの端末の分を少しだけ待つ。間に合わなければ、届いたあと何もさわっていないときに選び直す
    let ready = false;
    await Promise.race([pulled.then(() => { ready = true; }), new Promise(r => setTimeout(r, 5000))]);
    await pickWork(); pick = false;
    if (ready) return;
    const late = async () => {
      if (busy) return setTimeout(late, 500);
      if (!touched && !(audio() && !audio().paused) && await pickWork()) load();
    };
    pulled.then(late);
  }
  document.addEventListener('pointerdown', e => { if (e.target.closest?.('#v-kiki')) touched = true; }, true);

  // 作品をえらぶ欄は YouTube の公開順（2026-12-28 ナソ）。順番は _行なおし/公開順.json の order＝作品番号の並び（正は Notion の公開管理表の公開予定日）。
  // そこに無い作品（公開日がまだ）は、後ろに番号順。
  const noOf = n => +(String(n).match(/^(?:\[[^\]]*\])?(\d+)/)?.[1] ?? 9999);
  const rank = n => { const i = pub?.order?.indexOf(noOf(n)) ?? -1; return i < 0 ? 1e6 : i; };
  // YouTube に予約投稿が済んだ作品（公開順.json の reserved＝作品番号の並び）は一番下へ（2026-12-28 ナソ、YouTube 用だけ）。
  // まだ 🟢 になっていない付箋がある間は、元の公開順の位置に戻る。
  const reserved = (n, v) => v === 'yt' && !!pub?.reserved?.includes(noOf(n)) && !Object.entries(notes[nk(n, v)] || {}).some(([k, x]) => stOf(k, x, n, v) !== 'ok');
  // 前の版の作品を引っこめる（2026-12-29 ナソ「聞くタブの作品も結局今はゼロになっていい」）。_行なおし/聞くタブ_引っこめ.json の
  // before（時刻）より前に作った音の作品は出さない。目次の at＝全部の章がそろった作品の、いちばん古い章の音ができた時刻（秒）。
  // at が before より新しくなる（＝全部の章を作り直した）と、また出る。show の作品（"yt_作品名"）はいつも出す。ファイルが無い・before が空なら全部出す。
  // 2026-12-31 ナソ「もう声ができていて、公開できるものは置いといて」で、YouTube 用は全部 show に入れた。before より前の音の作品には［前の版］と出す
  const older = w => { const t = Date.parse(hide?.before || ''); return !!t && !((w.at || 0) * 1000 > t); };
  const hidden = w => older(w) && !hide.show?.includes(`${w.ver}_${w.name}`);
  const worksOf = v => (idx?.works || []).filter(w => w.ver === v && !hidden(w)).sort((a, b) => reserved(a.name, v) - reserved(b.name, v) || rank(a.name) - rank(b.name) || noOf(a.name) - noOf(b.name));
  const works = () => worksOf(sel.ver);
  const lines = () => details[dk()]?.chs?.[String(sel.ch)] || [];
  const times = () => details[dk()]?.ts?.[String(sel.ch)] || [];
  const ak = () => `${AP[sel.ver]}${sel.work}/${sel.ch}`;   // 音と続きの位置の鍵
  const chNotes = ch => Object.entries(wn()).filter(([k]) => +k.split('_')[0] === ch);

  // ---------- 新しい所だけ（2026-12-23・販売用）----------
  let bases = {}, focus = ls.get('cg_kikiFocus', 'add');   // bases：作品 → { yt, nasu }（くらべる相手の目次）
  const openSkip = new Set();   // 開いてある「もう聞いた」のかたまり（作品_章_始まりの行）
  // a の行のうち、b の並びに無い行。cut＝b の行だけが抜けた所（その次の行の番号）
  function lineDiff(a, b) {
    const key = l => l.r + '\t' + l.t, A = a.map(key), B = b.map(key), n = A.length, m = B.length;
    const T = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) T[i][j] = A[i] === B[j] ? T[i + 1][j + 1] + 1 : Math.max(T[i + 1][j], T[i][j + 1]);
    const add = new Set(), cut = new Set(); let i = 0, j = 0, gap = false;
    while (i < n) {
      if (j < m && A[i] === B[j]) { if (gap && !add.has(i - 1)) cut.add(i); gap = false; i++; j++; }
      else if (j < m && T[i][j + 1] > T[i + 1][j]) { gap = true; j++; }
      else add.add(i++);
    }
    if (j < m && n && !add.has(n - 1)) cut.add(n);
    return { add, cut };
  }
  // 章のちがい。くらべられないとき（ほかの版・YouTube 用の目次が無い）は null ＝ 今までどおり全部出す
  function diffOf(ch, w = sel.work, v = sel.ver) {
    const d = details[`${v}_${w}`], b = bases[w];
    if (v !== 'seijin' || !d?.chs || !b?.yt?.chs) return null;
    const c = (d._diff ||= {}); if (c[ch]) return c[ch];
    const a = d.chs[String(ch)] || [], { add, cut } = lineDiff(a, b.yt.chs[String(ch)] || []);
    let fresh = null;
    if (b.nasu?.chs) { const x = lineDiff(a, b.nasu.chs[String(ch)] || []).add; fresh = new Set([...add].filter(i => x.has(i))); }
    return (c[ch] = { n: a.length, add, fresh, cut, same: !add.size && !cut.size, keep: {} });
  }
  const hasFresh = () => !!bases[sel.work]?.nasu?.chs;
  const mode = () => focus === 'new' && !hasFresh() ? 'add' : focus;
  // その見せ方で聞く行。つなぎ目を確かめられるよう、前後の行も残す
  function keepOf(ch, md = mode()) {
    const f = diffOf(ch); if (!f || md === 'all') return null;
    if (f.keep[md]) return f.keep[md];
    const k = new Set(), put = (from, to) => { for (let i = Math.max(0, from); i <= Math.min(f.n - 1, to); i++) k.add(i); };
    if (md === 'add') for (const i of f.add) put(i - 2, i + 2);
    else {
      for (const i of f.fresh) put(i - 1, i + 1);
      for (const i of f.add) { if (!f.add.has(i - 1)) put(i - 1, i); if (!f.add.has(i + 1)) put(i, i + 1); }
    }
    for (const i of f.cut) put(i - 2, i + 1);
    return (f.keep[md] = k);
  }
  const sameCh = (ch, w, v) => !!diffOf(ch, w, v)?.same;
  const isDone = (ch, w = sel.work, v = sel.ver) => !!doneCh[nk(w, v)]?.[ch] || sameCh(ch, w, v);
  // ---------- 変わった行の印（2027-01-01 ナソ「聞くタブでわかるように印か色で」）----------
  // PC の _しくみ\kawatta.py が _行なおし\変わった行.json に書く。本文は無く、役＋文の符号（h）と前後の行の符号（p・x）だけ。
  // 今の行と見くらべて場所を決めるので、行が増減しても同じ文の行に付く。「確かめた」は mkOk に入り、付箋・✓ はさわらない
  const MK = { add: '➕ 足した', fix: '✏️ 直した', voice: '🔊 声を直した' };
  const readKawa = () => readJson(DIR + '/変わった行.json').catch(() => null).then(x => x || kawa || { works: {} });
  function sign(r, t) {   // kawatta.py の sign と同じ
    const s = `${r}\t${t}`; let h = 0x811c9dc5;
    for (let k = 0; k < s.length; k++) h = Math.imul(h ^ s.charCodeAt(k), 0x01000193) >>> 0;
    return h.toString(16).padStart(8, '0') + s.length;
  }
  const mkMemo = new WeakMap();   // 章の行の配列 → 符号
  let lastOk = null;   // さっき消した印 { key, ch, i, ids }（i は消したボタンの行。-1＝章ごと）
  function marks(ch) {   // 行の番号 → { k, ids }。同じ行に重なったら新しい印を見せる
    const ls_ = details[dk()]?.chs?.[String(ch)] || [], out = new Map(), ms = (kawa?.works?.[dk()] || []).filter(m => m.ch === ch);
    if (!ms.length || !ls_.length) return out;
    let hs = mkMemo.get(ls_); if (!hs) mkMemo.set(ls_, hs = ls_.map(l => sign(l.r, l.t)));
    const ok = mkOk[nk()] || {}, okAt = {};   // okAt：付箋を「これでOK」にした行 → その時刻。それより前に付いた印は、もう聞いたので出さない（2027-01-02 ナソ「手間が一回増えた」）
    for (const [k, n] of Object.entries(wn())) if (n.ok) okAt[n.now || k] = n.ok;
    for (const m of ms) {
      if (ok[m.id]) continue;
      let at = -1, best = null;
      hs.forEach((h, k) => {
        if (h !== m.h) return;
        const v = [(k ? hs[k - 1] : '') === m.p ? 1 : 0, (hs[k + 1] ?? '') === m.x ? 1 : 0], x = [-(v[0] + v[1]), Math.abs(k - m.i)];
        if (!best || x[0] < best[0] || (x[0] === best[0] && x[1] < best[1])) { best = x; at = k; }
      });
      if (at < 0) continue;
      const i = ls_[at].i, o = out.get(i);
      if ((okAt[`${ch}_${i}`] || '') >= (m.at || '0')) continue;
      out.set(i, { k: m.k, ids: [...(o?.ids || []), m.id] });
    }
    return new Map([...out].sort((a, b) => a[0] - b[0]));
  }
  const mkChs = () => (works().find(x => x.name === sel.work)?.chs || []).map(c => ({ ...c, mk: [...marks(c.ch).keys()] })).filter(c => c.mk.length);
  function mkNext(i) {   // この章の i より後 → 次の章 → 先頭へもどる
    const here = [...marks(sel.ch).keys()], a = here.find(x => x > i);
    if (a !== undefined) return [sel.ch, a];
    const order = (works().find(x => x.name === sel.work)?.chs || []).map(c => c.ch), at = order.indexOf(sel.ch), cs = mkChs();
    const c = cs.find(c => order.indexOf(c.ch) > at) || cs.find(c => c.ch !== sel.ch);
    if (c) return [c.ch, c.mk[0]];
    return here.length && here[0] !== i ? [sel.ch, here[0]] : null;
  }
  function mkHead() {
    const m = [...marks(sel.ch).values()], back = lastOk && lastOk.key === nk() && lastOk.ch === sel.ch && lastOk.i < 0 ? '<button class="mini" data-kact="mkback">↩ 消した印を戻す</button>' : '';
    if (!m.length) {
      const nx = mkNext(Infinity); if (!nx && !back) return '';
      const c = nx && mkChs().find(c => c.ch === nx[0]);
      return `<div class="kkawa"><small>この章に変わった行はないよ</small><div class="vrow">${back}${nx ? `<button class="mini" data-kact="mknext" data-i="999999">変わった行がある章へ ▶ ${esc(c.title)}（${c.mk.length}行）</button>` : ''}</div></div>`;
    }
    const by = Object.keys(MK).map(k => [k, m.filter(x => x.k === k).length]).filter(x => x[1]).map(([k, n]) => `<span class="chip mk-${k}">${MK[k]} ${n}</span>`).join(' ');
    return `<div class="kkawa"><b>この章の変わった行 ${m.length}</b> ${by}<div class="vrow"><button class="mini" data-kact="mknext" data-i="-1">▶ 最初の変わった行へ</button>${back}<button class="mini" data-kact="mkall">👂 この章は全部確かめた</button></div></div>`;
  }
  function mkPut(ch, i, ids) {   // 印を消す
    const o = (mkOk[nk()] ||= {}); for (const id of ids) o[id] = true;
    lastOk = { key: nk(), ch, i, ids }; keepMemo(); persist(); render();
  }
  // たたんである行のかたまり [始まり, 終わり]（付箋・✂・開いてある行は、たたまない）
  function skipsOf(ch) {
    const k = keepOf(ch), out = []; if (!k) return out;
    const nn = wn(), mk = marks(ch), n = diffOf(ch).n, show = i => k.has(i) || nn[`${ch}_${i}`] || mk.has(i) || editing === i || Gyou.isOpen(i) || Gyou.chip(i);
    for (let i = 0; i < n; i++) { if (show(i)) continue; const s = i; while (i + 1 < n && !show(i + 1)) i++; out.push([s, i]); }
    return out;
  }
  const skipKey = (ch, s) => `${sel.work}_${ch}_${s}`;
  const skipAt = i => skipsOf(sel.ch).find(([s, e]) => i >= s && i <= e && !openSkip.has(skipKey(sel.ch, s)));
  const mmss = s => s >= 3600 ? `${Math.floor(s / 3600)}時間${Math.round(s % 3600 / 60)}分` : `${Math.max(1, Math.round(s / 60))}分`;
  // その見せ方で聞く長さ（秒）
  function secOf(md) {
    const d = details[dk()]; let sum = 0;
    for (const c of works().find(x => x.name === sel.work)?.chs || []) {
      const t = d?.ts?.[String(c.ch)] || [], k = keepOf(c.ch, md);
      if (!k) sum += t[t.length - 1] || 0; else for (const i of k) sum += Math.max(0, (t[i + 1] ?? t[i]) - t[i]) || 0;
    }
    return sum;
  }
  function renderFocus(w) {
    if (!w || !diffOf(sel.ch)) return '';
    const need = w.chs.filter(c => !sameCh(c.ch)), md = mode();
    const b = (k, t) => `<button class="opt" data-kact="focus" data-m="${k}" aria-pressed="${md === k}">${t}<small>約${mmss(secOf(k))}</small></button>`;
    const how = { add: 'YouTube 用に無い行と、その前後2行だけを続けて流すよ。', new: '🆕 声を新しく作った行・つなぎ目と、その前後1行だけを続けて流すよ。ナソ用と同じ声の行は飛ばすね。', all: '全部の行を、飛ばさずに流すよ。' };
    return `<div class="kfocus"><b>${need.length ? `聞くのは ${need.length}章だけでOK` : 'YouTube 用とまったく同じ。聞かなくてOK'}</b><div class="vrow">${b('add', '差し込んだ所')}${hasFresh() ? b('new', '🆕 声が新しい行') : ''}${b('all', '全部')}</div><small class="vnote">${how[md]}</small></div>`;
  }

  // ---------- 付箋の段階（2026-12-20）----------
  const ST4 = { wait: ['🟡', 'チェック中'], doing: ['🔵', '直し中'], check: ['🟠', '確認待ち'], ok: ['🟢', '確認OK'] };
  const DONE_ITEM = ['直し済み', 'やめた'], DONE_REQ = ['おわり'];
  // 付箋 n（鍵 k）がいまどの段階か。w・v は作品と版（ナソ用/YouTube 用）
  function stInfo(k, n, w = sel.work, v = sel.ver) {
    if (n.ok) return { s: 'ok' };
    const [ch, i] = k.split('_').map(Number);
    if (n.req) {   // 修正依頼（ボスが拾って _行なおし/聞いてチェック.json の req に書く）
      const r = status?.req?.[n.req], it = r?.items?.[k];
      if (it && DONE_ITEM.includes(it.state)) return { s: 'check', note: it.note || '', it, who: 'ボス' };
      if (!it && r && DONE_REQ.includes(r.state)) return { s: 'check', note: r.note || '', who: 'ボス' };
      return { s: 'doing', note: it?.note || r?.note || (r ? '' : 'ボスに届くのを待っているよ'), who: 'ボス' };
    }
    if (n.sent) {   // 前のしくみ：白あんに送った展開・流れ
      const s = status?.sent?.[n.sent];
      return s?.state === 'おわり' ? { s: 'check', note: s.note || '', who: '白あん' } : { s: 'doing', note: s?.note || '', who: '白あん' };
    }
    if (n.gyou) {   // ✂ で自分で頼んだ行なおし
      const g = Gyou.find(v, w, ch, i);
      if (g && g.state === '差し替え済み') return { s: 'check', note: '行なおしで差し替えたよ', who: '行なおし' };
      if (g && g.state !== 'やめた') return { s: 'doing', note: g.state === 'えらび待ち' ? 'いちばん上で聞きくらべてね' : g.state, who: '行なおし' };
    }
    return { s: 'wait' };
  }
  const stOf = (k, n, w, v) => stInfo(k, n, w, v).s;
  const stChip = (k, n) => { const x = stInfo(k, n); return `<span class="chip st-${x.s}">${ST4[x.s][0]}${ST4[x.s][1]}${x.s === 'doing' && x.who ? '（' + esc(x.who) + '）' : ''}</span>`; };
  const checkCount = (w, v, ch) => Object.entries(notes[nk(w, v)] || {}).filter(([k, n]) => (ch === undefined || +k.split('_')[0] === ch) && stOf(k, n, w, v) === 'check').length;
  // 2026-12-31 行き先の行が無い付箋（行番号が -1、または依頼が「見つからなかった」で返った）。頼み直しても必ず戻るので、片づけるだけにする（ナソ）
  const noLine = k => +k.split('_')[1] < 0;
  const lost = (k, x) => noLine(k) || /その(行|章)が見つから/.test(x.note || '');
  const reqTargets = () => Object.entries(wn()).filter(([k, n]) => !noLine(k) && stOf(k, n) === 'wait');
  // どの章の付箋が何枚か（例：第一章 3枚・第二章 5枚）
  const byChText = (tg, w) => { const m = new Map(); for (const [k] of tg) { const c = +k.split('_')[0]; m.set(c, (m.get(c) || 0) + 1); } return [...m].sort((a, b) => a[0] - b[0]).map(([c, n]) => `${w.chs.find(x => x.ch === c)?.title || `第${c}章`} ${n}枚`).join('・'); };
  function allDone() { const w = works().find(x => x.name === sel.work); return !!w && w.chs.length > 0 && w.chs.every(c => isDone(c.ch)); }
  // 作品の上の「📌 決まったこと」は 2026-12-31 に外した（ナソ「もう決まったことは全部外していいよ」）。中身は _行なおし/決まったこと.json に残してある（戻すなら v55 の renderKimari）
  // 上：修正の依頼ボタンと、最終チェック（🟠確認待ちの行）
  let finalOpen = false;
  function renderFinal() {
    const w = works().find(x => x.name === sel.work); if (!w) { $('#kFinal').innerHTML = ''; return; }
    const tg = reqTargets(), left = w.chs.filter(c => !isDone(c.ch)).length;
    let h = '';
    // 2027-01-01 ナソ「途中用のボタンほしい。☑️マークは日を跨いでこまめにチェックするから重宝してるんだ」：全部の章に✓が無くても、付箋があれば頼める。✓はさわらない
    if (tg.length) h += `<div class="kreq"><textarea id="kAll" rows="2" placeholder="ボスへ全体のひとこと（なくてもいい）">${esc(ls.get('cg_kikiAll', {})[nk()] || '')}</textarea><button class="send" data-kact="req"${sending ? ' disabled' : ''}>${sending ? '送ってるよ…' : left ? `📮 ここまでの分を依頼（付箋 ${tg.length}枚）` : `🛠 ボスに修正を依頼（付箋 ${tg.length}枚）`}</button><small>${left
      ? `送る付箋：${esc(byChText(tg, w))}<br>✓ がまだの章が ${left}章あっても頼めるよ。✓ はそのまま残るね。直している間は、送った章に新しい付箋を付けないで、続きの章を聞いてね（行の番号がずれるため）。`
      : '全部の章を聞き終わったから頼めるよ。展開・流れも言い回し・読みも、ボスがまとめて直して声を作り直すね。直ったら 🟠確認待ち になるよ。'}</small></div>`;
    else {   // 新しく頼む付箋がないとき：依頼ずみの印だけ出す
      const c = { doing: 0, check: 0, ok: 0 }; for (const [k, n] of Object.entries(wn())) if (n.req) c[stOf(k, n)]++;
      if (c.doing || c.check || c.ok) h += `<div class="kreq locked"><small>${c.doing ? '🛠 依頼ずみ' : '✅ 直し済み'}（${[c.doing && `🔵直し中 ${c.doing}枚`, c.check && `🟠確認待ち ${c.check}枚`, c.ok && `🟢確認OK ${c.ok}枚`].filter(Boolean).join('・')}）。新しく付箋を付けると、また頼めるよ</small></div>`;
    }
    const ent = Object.entries(wn()).map(([k, n]) => [k, n, stInfo(k, n)]).filter(x => x[2].s === 'check' || (noLine(x[0]) && x[2].s === 'wait'))
      .sort((a, b) => { const [x, y] = [a[0].split('_').map(Number), b[0].split('_').map(Number)]; return x[0] - y[0] || x[1] - y[1]; });
    // ふだんはしまっておき、チェック漏れを探すときだけ開く（2026-12-20 ナソ要望）。開け閉めは finalOpen で覚えて、描き直しても勝手に閉じない。
    if (ent.length) h += `<details class="kfinal"${finalOpen ? ' open' : ''}><summary>🟠 最終チェック：確認待ち ${ent.length}行</summary><p class="vnote">直ったところだよ。聞いて「これでOK」なら 🟢、まだなら「まだ直したい」で 🟡 に戻して、また依頼してね。</p>${ent.map(([k, n, x]) => {
      const [ch, i] = k.split('_').map(Number), title = w.chs.find(c => c.ch === ch)?.title || `第${ch}章`;
      return `<div class="krow"><small>${esc(title)} ${noLine(k) ? '（いまの台本には無い行）' : `${+i + 1}行`} ${esc(Gyou.who(n.role, sel.work, sel.ver))}</small> <span class="gtext">${esc(n.text)}</span>${n.memo ? `<small class="vnote">メモ：${esc(n.memo)}</small>` : ''}${x.note ? `<small class="vnote">${esc(x.who || '')}：${esc(x.note)}</small>` : ''}
        ${lost(k, x) ? `<div class="vrow"><button class="send" data-kact="drop" data-k="${k}">🗑 この付箋を片づける</button></div>` : `<div class="vrow"><button class="mini" data-kact="go" data-k="${n.now || k}">▶ 聞く</button><button class="send" data-kact="okfix" data-k="${k}">🟢 これでOK</button><button class="mini" data-kact="again" data-k="${k}">🟡 まだ直したい</button></div>`}</div>`;
    }).join('')}</details>`;
    $('#kFinal').innerHTML = h;
    $('#kFinal .kfinal')?.addEventListener('toggle', e => { finalOpen = e.target.open; });
  }
  let sending = false;   // 送っている間は、描き直されてもボタンを押せないままにする（二重の依頼よけ）
  async function sendReq(b) {
    if (sending) return;
    keepMemo();   // 書きかけの付箋のメモも入れて送る
    const tg = reqTargets(), w = works().find(x => x.name === sel.work), key = nk();
    if (!tg.length || !w) return;
    const part = !allDone();   // 途中までの依頼
    if (!confirm(part ? `ここまでの付箋 ${tg.length}枚を、ボスに頼むね。いい？\n\n${byChText(tg, w)}\n\n✓ はそのまま残るよ。` : `付箋 ${tg.length}枚の直しを、ボスにまとめて頼むね。いい？`)) return;
    sending = true; b.disabled = true; b.textContent = '送ってるよ…';
    try {
    const id = stamp() + '_' + Math.random().toString(36).slice(2, 6);
    const body = { id, type: '修正依頼', ver: sel.ver, work: sel.work, key, at: local(), memo: ($('#kAll')?.value || '').trim(),
      chapters: w.chs.map(c => ({ ch: c.ch, title: c.title, ...(part ? { heard: isDone(c.ch) || tg.some(([k]) => +k.split('_')[0] === c.ch) } : {}) })),   // heard は途中までの依頼のときだけ。PC はこれで「まだ聞いていない章」を知る
      notes: tg.map(([k, n]) => { const [ch, i] = k.split('_').map(Number); return { key: k, ch, i, kind: n.kind || '', role: n.role || '', text: n.text || '', memo: n.memo || '', again: n.again || '' }; }) };
    const dir = await GDrive.myFolder(OUT_DIR, 'cg_kikiDir');
    await GDrive.upload(dir, `修正依頼_${id}.json`, JSON.stringify(body, null, 1));
    for (const [k] of tg) if (notes[key]?.[k]) notes[key][k].req = id;   // 送っている間に混ぜ直されていても、いまの付箋に印を付ける
    const all = ls.get('cg_kikiAll', {}); delete all[key]; ls.set('cg_kikiAll', all);
    const s = ls.get('cg_kikiReqs', {}); s[id] = { id, key, at: body.at, n: tg.length }; ls.set('cg_kikiReqs', s);
    sending = false; persist(key); render();
    toast(part ? 'ここまでの分をボスに頼んだよ。続きの章は、そのまま聞いて付箋を付けてね' : 'ボスに頼んだよ。直ったところは 🟠確認待ち で上に出るね');
    } finally { sending = false; }
  }
  // 2026-12-31 ナソ「1セリフごとの付箋とは別に、作品全体を通して、読みの辞書登録やイントネーションの要望を投げられる項目がほしい」
  //   いつでも送れる（全章✓を待たない）。付箋なし・ひとことだけの修正依頼として届き、ボスが読み辞書（読み替え.json）に足して、その言葉の行を作り直す
  let oneOpen = false, oneDoneOpen = false, oneKey = '', oneSending = false;
  function oneList() {
    const all = ls.get('cg_kikiOne', {}), l = all[nk()] || [];
    let ch = false;
    const xs = l.map(o => {
      const r = status?.req?.[o.id];
      if (r && (o.state !== r.state || o.note !== (r.note || ''))) { o.state = r.state; o.note = r.note || ''; ch = true; }   // 一覧から古い依頼が消えても結果が残るように控える
      return o;
    });
    if (ch) ls.set('cg_kikiOne', all);
    const row = o => `<div class="krow"><b>${esc([o.word && `「${o.word}」`, o.yomi && `→ ${o.yomi}`].filter(Boolean).join(' ') || 'お願い')}</b>${o.memo ? ` <span class="gtext">${esc(o.memo)}</span>` : ''}
      <small class="vnote">${o.state === 'おわり' ? '✅ おわり' : o.state === 'とまった' ? '⚠ とまった' : o.state === '直し中' ? '🔵 直し中' : '🟡 送った'}：${esc(o.note || (o.state ? '' : 'ボスに届くのを待っているよ'))}</small></div>`;
    const rest = xs.filter(o => o.state !== 'おわり').reverse(), done = xs.filter(o => o.state === 'おわり').reverse();
    return { n: rest.length, h: rest.map(row).join('') + (done.length ? `<details class="konedone"${oneDoneOpen ? ' open' : ''}><summary>✅ おわったお願い ${done.length}件</summary>${done.map(row).join('')}</details>` : '') };
  }
  const oneTitle = n => `📖 作品全体へのお願い（読み・展開・伝えたいこと）${n ? ` <b class="count">${n}</b>件すすめ中` : ''}`;
  function renderOne() {
    const box = $('#kOne'), w = works().find(x => x.name === sel.work); if (!w) { box.innerHTML = ''; return; }
    const l = oneList();
    if (oneKey === nk() && box.contains(document.activeElement) && document.activeElement.dataset?.kone) {   // 書いている途中は、欄は描き直さない
      $('#kOneSum').innerHTML = oneTitle(l.n); $('#kOneList').innerHTML = l.h;
    } else {
      oneKey = nk();
      const d = ls.get('cg_kikiOneDraft', {})[nk()] || {};
      box.innerHTML = `<details class="kone"${oneOpen ? ' open' : ''}><summary id="kOneSum">${oneTitle(l.n)}</summary>
        <p class="vnote">いま選んでいる「${esc(w.name)}」（${VER[sel.ver]}）の全体について、ボスに伝えたいことを書く所だよ。全部聞き終わる前でも送れるよ。</p>
        <label>ボスに伝えたいこと（展開・流れ・イントネーションなど）<textarea data-kone="memo" rows="3" maxlength="1000" placeholder="例：第3章から急に仲良くなった感じがする。間に一場面ほしい">${esc(d.memo || '')}</textarea></label><div class="vrow">${micBtn('kone')}</div>
        <p class="vnote">読み方を直したい言葉があるときは、下に書いてね（なくてもいい）</p>
        <label>直したい言葉<input data-kone="word" maxlength="30" placeholder="例：獣神" value="${esc(d.word || '')}"></label>
        <label>読み方（分かるときだけ）<input data-kone="yomi" maxlength="60" placeholder="例：じゅうじん" value="${esc(d.yomi || '')}"></label>
        <button class="send" data-kact="one"${oneSending ? ' disabled' : ''}>${oneSending ? '送ってるよ…' : '📖 このお願いを送る'}</button>
        <p class="vnote">展開や流れは、ボスが台本と声を直すよ。読み方は辞書に登録して、その言葉の行の声を作り直すよ。イントネーションは近づけるところまで（ぴったりは約束できないんだ）。</p>
        <div id="kOneList">${l.h}</div></details>`;
      box.querySelector('.kone').addEventListener('toggle', e => { if (e.target.classList.contains('kone')) oneOpen = e.target.open; });
    }
    $('#kOneList .konedone')?.addEventListener('toggle', e => { oneDoneOpen = e.target.open; });
  }
  async function sendOne() {
    if (oneSending) return;
    const key = nk(), ver = sel.ver, work = sel.work, w = works().find(x => x.name === work); if (!w) return;
    const v = k => ($(`#kOne [data-kone="${k}"]`)?.value || '').replace(/\s+/g, ' ').trim(), word = v('word'), yomi = v('yomi'), memo = v('memo');
    if (yomi && !word) { toast('どの言葉の読み方か、「直したい言葉」に書いてね'); return; }
    if (!yomi && !memo) { toast(word ? '読み方か、伝えたいことを書いてね' : 'お願いを書いてね'); return; }
    oneSending = true; document.activeElement?.blur?.(); renderOne();
    try {
      const id = stamp() + '_' + Math.random().toString(36).slice(2, 6), at = local();
      const body = { id, type: '修正依頼', ver, work, key, at, chapters: w.chs.map(c => ({ ch: c.ch, title: c.title })), notes: [],
        memo: [`【作品全体への要望】${word ? '読み・イントネーション' : 'ボスに伝えたいこと'}`, word && `言葉：${word}`, yomi && `読み方：${yomi}`, memo && `${word ? 'どうしてほしいか' : '伝えたいこと'}：${memo}`].filter(Boolean).join('\n') };
      const dir = await GDrive.myFolder(OUT_DIR, 'cg_kikiDir');
      await GDrive.upload(dir, `修正依頼_${id}.json`, JSON.stringify(body, null, 1));
      const all = ls.get('cg_kikiOne', {}); (all[key] ||= []).push({ id, at, word, yomi, memo }); ls.set('cg_kikiOne', all);
      const dr = ls.get('cg_kikiOneDraft', {}); delete dr[key]; ls.set('cg_kikiOneDraft', dr);
      toast('お願いを送ったよ。進み具合はこの欄に出るね');
    } finally { oneSending = false; renderOne(); }
  }
  // 🟡 に戻す：前の頼みは hist に残す
  function again(k) {
    const n = wn()[k]; if (!n) return;
    (n.hist ||= []).push({ req: n.req, sent: n.sent, gyou: n.gyou, ok: n.ok, back: local() });
    delete n.req; delete n.sent; delete n.gyou; delete n.ok; n.again = local();
    persist(); render(); toast('🟡 に戻したよ。メモを書き足して、また依頼してね');
  }
  // 「まだ直したい」のまちがい押しを取り消す（2026-12-28 ナソ）。hist の最後に前の状態が残っていて、まだ頼み直していない付箋だけ
  const canUndo = n => { const h = n?.hist?.at(-1); return !!(n?.again && !n.req && !n.sent && !n.gyou && !n.ok && h && (h.req || h.sent || h.gyou || h.ok) && !(n.moved >= h.back)); };   // 行を移した付箋は、前の行での頼みには戻せない
  const undoBtn = (k, n) => canUndo(n) ? `<button class="mini" data-kact="unagain" data-k="${k}">↩ 「まだ直したい」を取り消す</button>` : '';
  function unagain(k) {
    const n = wn()[k]; if (!canUndo(n)) return;
    const h = n.hist.pop();
    for (const f of ['req', 'sent', 'gyou', 'ok']) if (h[f]) n[f] = h[f];
    const prev = n.hist.at(-1); if (prev) n.again = prev.back; else { delete n.again; delete n.hist; }
    persist(); render(); toast('↩ 前の状態に戻したよ');
  }
  let lastStatus = 0;
  async function refreshStatus() {
    if (!GDrive.saved() || Date.now() - lastStatus < 30000) return;
    lastStatus = Date.now();
    readKawa().then(x => { if (canon(x) === canon(kawa)) return; kawa = x; refresh(); });
    const s = await readJson(DIR + '/聞いてチェック.json').catch(() => null);
    if (s && canon(s) !== canon(status)) { status = s; refresh(); }
  }

  // ---------- 画面 ----------
  function renderEmpty() {
    audio()?.pause(); audioKey = ''; editing = null;
    for (const id of ['kPick', 'kBook', 'kFinal', 'kOne', 'kHead', 'kPlayer', 'kList', 'kBox', 'kDone']) $('#' + id).innerHTML = '';
    $('#kSum').innerHTML = 'いま聞く作品はないよ。新しい版の音声ができたら、ここに出るね <button class="mini" data-kact="reload">↻</button>';
  }
  function render() {
    if (!['yt', 'nasu', 'seijin'].some(v => worksOf(v).length)) { renderEmpty(); return; }
    const ws = works(), w = ws.find(x => x.name === sel.work), all = Object.values(wn());
    const open = Object.entries(wn()).filter(([k, n]) => stOf(k, n) === 'wait').length;
    const g = renderTop(), cc = checkCount(sel.work, sel.ver);
    renderFinal(); renderOne();
    $('#kSum').innerHTML = (g.waiting ? `✂ 聞きくらべ待ち <b class="count">${g.waiting}</b> 行（すぐ下）。` : '') + (cc ? `🟠 確認待ち <b class="count">${cc}</b> 行（すぐ下）。` : '') + `聞きながら「✋ ここ気になる」、直したい行は ✂。付箋 <b class="count">${all.length}</b>${open ? `（まだ渡していない ${open}）` : ''}${all.length ? ' <button class="mini" data-kact="box">付箋のまとめ ↓</button>' : ''} <button class="mini" data-kact="reload">↻</button>`;
    let h = `<div class="vrow gver">${['yt', 'nasu', 'seijin'].filter(v => worksOf(v).length).map(v => `<button class="opt" data-kact="ver" data-v="${v}" aria-pressed="${sel.ver === v}">${VER[v]}</button>`).join('')}</div>`;
    h += `<select class="gsel" data-ksel="work">${ws.map(x => {
      const n = Object.keys(notes[nk(x.name)] || {}).length, d = x.chs.filter(c => isDone(c.ch, x.name)).length, c = checkCount(x.name, sel.ver);
      return `<option value="${esc(x.name)}" ${x.name === sel.work ? 'selected' : ''}>${esc(x.name)}（${d}/${x.chs.length}章${n ? `・付箋${n}` : ''}${c ? `・確認待ち${c}` : ''}）${older(x) ? '［前の版］' : ''}${reserved(x.name, sel.ver) ? '［予約ずみ］' : ''}${x.busy ? `（${esc(x.busy)}）` : ''}</option>`;
    }).join('')}</select>`;
    h += renderFocus(w);
    if (w) h += `<div class="wtabs gch">${w.chs.map(c => {
      const n = chNotes(c.ch).length, d = doneCh[nk()]?.[c.ch], cc = checkCount(sel.work, sel.ver, c.ch), mc = marks(c.ch).size;
      const f = diffOf(c.ch), same = f?.same;
      return `<button class="mini${c.ch === sel.ch ? ' on' : ''}${same ? ' ksame' : ''}" data-kact="ch" data-c="${c.ch}">${d ? '✓ ' : ''}${esc(c.title)}${same ? ' <small>同じ</small>' : f ? ` <small class="kadd">＋${f.add.size}行</small>` : ''}${n ? ` <b class="kn">${n}</b>` : ''}${cc ? ` <b class="kn st-check">🟠${cc}</b>` : ''}${mc ? ` <b class="kn kmkn">変${mc}</b>` : ''}</button>`;
    }).join('')}</div>`;
    if (w?.busy) h += `<p class="err">この作品はいま${esc(w.busy)}。終わるまで ✂ の作り直しはできないよ（聞くのと付箋はできる）。</p>`;
    $('#kHead').innerHTML = h;
    renderList(); renderBox();
  }
  // 上：行なおしの聞きくらべ待ち・頼んだ行（版・作品に関係なく全部）
  function renderTop() {
    // 引っこめた作品の分は出さない。前の版の作品は、引っこめた後に頼んだ分だけ出す（昔の頼みが上に戻ってこないように）
    const t0 = Date.parse(hide?.before || ''), at = it => Date.parse(String(it.at).replace(' ', 'T'));
    const g = Gyou.top(t0 ? it => worksOf(it.ver).some(w => w.name === it.work && (!older(w) || at(it) > t0)) : null);
    $('#kPick').innerHTML = g.pick; $('#kBook').innerHTML = g.book; $('#kDone').innerHTML = g.done;
    return g;
  }
  function renderList() {
    const ls_ = lines(), ts = times(), nn = wn();
    const d = details[dk()];
    const w = works().find(x => x.name === sel.work);
    Gyou.setCtx({ ver: sel.ver, work: sel.work, ch: sel.ch, lines: ls_, busy: w?.busy || '' });
    if (d === undefined) { $('#kList').innerHTML = '<p class="empty2">読みこみ中…</p>'; return; }
    if (!d) { $('#kList').innerHTML = '<p class="empty2">この作品のセリフ一覧が見つからない。↻ で読み直してね</p>'; return; }
    const done = doneCh[nk()]?.[sel.ch];
    const f = diffOf(sel.ch), foc = f && mode() !== 'all', skips = new Map(skipsOf(sel.ch).map(([s, e]) => [s, e]));
    let h = '';
    if (foc && f.same) { const nx = w?.chs.find(c => !isDone(c.ch)); h += `<div class="kreq locked ksameb"><b>この章は YouTube 用とまったく同じ。聞かなくてOK</b>${nx ? `<button class="send" data-kact="ch" data-c="${nx.ch}">▶ 聞く章へ<small>${esc(nx.title)}</small></button>` : ''}</div>`; }
    h += `<div class="vrow kdone"><button class="mini${done ? ' on' : ''}" data-kact="done">${done ? '✓ この章は聞き終わった' : '☐ この章を聞き終わった'}</button>
      <label class="kfollow"><input type="checkbox" data-kfollow ${follow ? 'checked' : ''}> いまの行についていく</label></div>`;
    h += mkHead();
    const mks = marks(sel.ch), lo = lastOk && lastOk.key === nk() && lastOk.ch === sel.ch ? lastOk.i : -1;
    if (!ts.length) h += '<p class="vnote">この章は行の時刻がまだないので、行をタップしても飛べないよ（PC が目次を作り直すと出る）</p>';
    let hideTo = -1;
    h += `<ol class="glines klines${foc ? ' kfoc' : ''}">${ls_.map(l => {
      let pre = '';
      if (l.i <= hideTo) return '';
      if (skips.has(l.i)) {
        const e = skips.get(l.i), op = openSkip.has(skipKey(sel.ch, l.i));
        pre = `<li class="kskip"><button class="mini" data-kact="skip" data-i="${l.i}">${op ? '▾ たたむ' : '▸ 開く'}（${mode() === 'new' ? 'YouTube 用かナソ用と同じ' : 'もう聞いた・YouTube 用と同じ'} ${e - l.i + 1}行）</button></li>`;
        if (!op) { hideTo = e; return pre; }
      }
      const isAdd = f?.add.has(l.i), isNew = f?.fresh?.has(l.i);
      if (f && isAdd && !f.add.has(l.i - 1)) pre += '<li class="kseam">↓ ここから差し込んだ所</li>';
      else if (f && !isAdd && f.add.has(l.i - 1)) pre += '<li class="kseam end">↑ 差し込みはここまで</li>';
      else if (f?.cut.has(l.i)) pre += '<li class="kseam end">✂ ここで YouTube 用の行を抜いた</li>';
      const dc = f ? (isNew ? ' kfresh' : isAdd ? ' kins' : ' kold') : '';
      const n = nn[`${sel.ch}_${l.i}`], st = n ? stOf(`${sel.ch}_${l.i}`, n) : '';
      const tag = n ? stChip(`${sel.ch}_${l.i}`, n) + ` <span class="chip ${KCLS[n.kind] || ''}">✋${n.kind ? KIND[n.kind] : ''}${n.sent ? '・送った' : n.gyou ? '・行なおしへ' : ''}</span>` : '';
      const fo = Gyou.isOpen(l.i), m = mks.get(l.i);
      const mb = m ? `<span class="vrow kmkb">${!n || st === 'ok' ? `<button class="mini" data-kact="mkok" data-i="${l.i}">👂 確かめた</button>` : ''}<button class="mini" data-kact="mknext" data-i="${l.i}">次の変わった行 ▶</button></span>`
        : l.i === lo ? `<span class="vrow kmkb">${lastOk.ids.length ? '<button class="mini" data-kact="mkback">↩ 消した印を戻す</button>' : ''}${mkNext(l.i) ? `<button class="mini" data-kact="mknext" data-i="${l.i}">次の変わった行 ▶</button>` : ''}</span>` : '';
      let li = pre + `<li class="gline kline${dc}${l.i === cur ? ' now' : ''}${n ? ' marked st-' + st : ''}${m ? ' mk mk-' + m.k : ''}${fo ? ' open' : ''}" data-kact="line" data-i="${l.i}"><button class="kfix${fo ? ' on' : ''}" data-kact="fix" data-i="${l.i}" aria-label="この行を直す">✂</button><span class="kno">${l.i + 1}</span><span class="grole">${esc(Gyou.who(l.r, sel.work, sel.ver))}</span>${isNew ? '<span class="chip knew">🆕 声が新しい</span>' : ''}${m ? `<span class="chip mk-${m.k}">${MK[m.k] || '変わった'}</span>` : ''}${tag}${Gyou.chip(l.i)}<span class="gtext">${esc(l.t).replace(/^(\[[^\]]*\])/, '<small class="ktag">$1</small>')}</span>${n?.memo ? `<small class="vnote">メモ：${esc(n.memo)}</small>` : ''}${mb}</li>`;
      if (editing === l.i) li += editBox(l, n);
      li += Gyou.box(l);
      return li;
    }).join('')}</ol>`;
    h += endNav();
    $('#kList').innerHTML = h;
  }
  // 章の最後：次の章へ／上へ戻る（2026-12-17 ナソ「最後まで行ったら、次の章のチェックに続けて行けるように」）
  function nextCh() {
    const ws = works(), w = ws.find(x => x.name === sel.work); if (!w) return null;
    const k = w.chs.findIndex(c => c.ch === sel.ch);
    const nx = k < 0 ? null : w.chs.slice(k + 1).find(c => mode() === 'all' || !sameCh(c.ch));   // まったく同じ章は飛ばす
    if (nx) return { work: w.name, ch: nx.ch, title: nx.title };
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
  // ---------- 📕 辞書登録（2026-12-31 ナソ「私忘れンボうだからそのボタン欲しいな」） ----------
  // 付箋のメモに「辞書登録 言葉＝読み」の行を足す。PC の shusei_irai.py がこの行を読んで、作品の読み辞書に入れる
  let dic = null;   // 開いている欄 { k: 付箋の鍵, word, yomi }
  const workText = () => Object.values(details[dk()]?.chs || {}).flat().map(l => l.t);
  const dicWords = t => { const s = String(t || '').replace(/\[[^\]]*\]/g, ' '); const a = window.Intl?.Segmenter ? [...new Intl.Segmenter('ja', { granularity: 'word' }).segment(s)].filter(x => x.isWordLike).map(x => x.segment) : []; return [...new Set(a)]; };
  const dicCheck = () => { const w = dic?.word.trim(); return !w ? '' : workText().some(t => t.includes(w)) ? '✓ 台本にある言葉だよ' : '⚠ 台本に無い言葉だよ。台本と同じ字で書いてね'; };
  const dicBox = l => `<div class="kdic"><small class="vnote">下の言葉を順に押すと入るよ（手で書いてもいい）</small><div class="vrow kwords">${dicWords(l.t).map(w => `<button class="mini" data-kact="dicw" data-w="${esc(w)}">${esc(w)}</button>`).join('')}</div>
    <label>台本の言葉<input data-kdic="word" maxlength="30" value="${esc(dic.word)}"></label><button class="mini" data-kact="dicclear">言葉を消す</button><small class="vnote" id="kDicSay">${dicCheck()}</small>
    <label>読み方（かな）<input data-kdic="yomi" maxlength="60" value="${esc(dic.yomi)}" placeholder="例：はっか"></label>
    <div class="vrow"><button class="send" data-kact="dicadd">付箋のメモに入れる</button></div></div>`;
  function dicDraw() { const w = $('.kdic [data-kdic="word"]'), s = $('#kDicSay'); if (w) w.value = dic.word; if (s) s.textContent = dicCheck(); }
  function dicAdd() {
    const n = dic && wn()[dic.k]; if (!n) return;
    const w = dic.word.trim(), y = dic.yomi.replace(/\s/g, '');
    if (!w || !y) { toast('言葉と読み方の両方を書いてね'); return; }
    if (!/^[ぁ-ヿ↓↑、]+$/.test(y)) { toast('読み方は、ひらがなかカタカナで書いてね'); return; }
    if (!workText().some(t => t.includes(w))) { toast(`台本に「${w}」が無いよ。台本と同じ字で書いてね`); return; }
    keepMemo();
    n.memo = [n.memo, `辞書登録 ${w}＝${y}`].filter(Boolean).join('\n'); n.kind ||= 'read';
    dic = null; persist(); renderList(); toast('メモに入れたよ。「🛠 ボスに修正を依頼」で送ると登録されるよ');
  }
  function editBox(l, n) {
    n = n || {};
    const k = `${sel.ch}_${l.i}`, x = n.at ? stInfo(k, n) : { s: 'wait' };
    if (x.s === 'check') return `<li class="gedit kedit"><span class="lbl">🟠 直ったよ。聞いてみてね</span>${n.memo ? `<small class="vnote">メモ：${esc(n.memo)}</small>` : ''}${x.note ? `<small class="vnote">${esc(x.who || '')}：${esc(x.note)}</small>` : ''}
      <div class="vrow"><button class="send" data-kact="okfix" data-k="${k}">🟢 これでOK</button><button class="mini" data-kact="again" data-k="${k}">🟡 まだ直したい</button><button class="mini" data-kact="close">とじる</button></div></li>`;
    if (x.s === 'doing') return `<li class="gedit kedit"><span class="lbl">🔵 いま直してもらっているよ（${esc(x.who || '')}）</span>${x.note ? `<small class="vnote">${esc(x.note)}</small>` : ''}
      <div class="vrow"><button class="mini" data-kact="close">とじる</button></div></li>`;
    if (x.s === 'ok') return `<li class="gedit kedit"><span class="lbl">🟢 確認OKにしたよ</span>
      <div class="vrow"><button class="mini" data-kact="unok" data-k="${k}">確認OKを取り消す</button><button class="mini" data-kact="again" data-k="${k}">🟡 まだ直したい</button><button class="mini" data-kact="close">とじる</button></div></li>`;
    return `<li class="gedit kedit"><span class="lbl">✋ どこが気になる？（あとで決めてもいいよ）</span>${n.kind && !PICK[n.kind] ? `<small class="vnote">いまの種類：${KIND[n.kind]}（前の種類。このままでもいいよ）</small>` : ''}
      <div class="vrow kkinds">${Object.entries(PICK).map(([k, v]) => `<button class="opt" data-kact="kind" data-k="${k}" aria-pressed="${n.kind === k}">${v}</button>`).join('')}</div>
      <textarea data-kmemo="${l.i}" rows="2" placeholder="ひとことメモ（なくてもいい）">${esc(n.memo || '')}</textarea>
      <div class="vrow kyoko">${micBtn('kmemo')}${times().length ? `<button class="mini" data-kact="line" data-i="${l.i}">▶ この行をもう一度</button>` : ''}</div><div class="vrow kyoko"><button class="mini${dic?.k === k ? ' on' : ''}" data-kact="dic">📕 辞書登録</button></div>${dic?.k === k ? dicBox(l) : ''}${canUndo(n) ? `<div class="vrow">${undoBtn(k, n)}</div>` : ''}<div class="vrow kyoko"><button class="send" data-kact="save" data-i="${l.i}">付箋を付ける</button>${n.at ? `<button class="mini" data-kact="unmark" data-i="${l.i}">付箋をはがす</button>` : ''}<button class="mini" data-kact="close">とじる</button></div></li>`;
  }
  // 白あんに送ったもののようす（付箋を種類ごとに並べたまとめは、2026-12-31 ナソ「いらない」で外した。付箋はセリフの行で見る）
  function renderBox() {
    const sent = sel.ver !== 'yt' ? [] : Object.entries(status?.sent || {}).filter(([, s]) => s.work === sel.work).sort((a, b) => String(b[1].at).localeCompare(String(a[1].at)));
    const lost = sel.ver === 'yt' ? status?.lost?.[sel.work] || [] : [];
    let h = '';
    if (sent.length) h += `<details class="vdone"${Gyou.fold('sent', sent.some(([, s]) => s.state !== 'おわり'))}><summary>白あんに送ったもの（${sent.length}）</summary>${sent.map(([, s]) =>
      `<div class="krow"><span class="chip ${s.state === 'おわり' ? 'ok' : s.state === 'とまった' ? 'botsu' : 'pending'}">${esc(s.state)}</span> <small>${esc(String(s.at).slice(5))}・${s.n || ''}枚</small><small class="vnote">${esc(s.note || '')}</small></div>`).join('')}</details>`;
    const mine = Object.values(ls.get('cg_kikiSent', {})).filter(x => x.work === sel.work && !status?.sent?.[x.id]);
    if (mine.length) h += `<p class="vnote">PC に届くのを待っている送りもの ${mine.length}つ（30秒ほど）</p>`;
    if (lost.length) h += `<details class="vdone"${Gyou.fold('lost', true)}><summary>⚠ 台本の作り直しで見つからなくなった直し（${lost.length}）</summary><p class="vnote">行なおしで直した文言が、新しい台本の中に見つからなかったよ。もう一度直すなら、その行の ✂ で。</p>${lost.map(x =>
      `<div class="krow"><small>第${x.ch}章 ${esc(Gyou.who(x.role, sel.work, sel.ver))}</small> <span class="gtext">${esc(x.new)}</span><small class="vnote">もとは：${esc(x.old)}</small></div>`).join('')}</details>`;
    h += '<p class="note">おすすめの順番：聞いて付箋を付ける → 「📮 ここまでの分を依頼」（全部の章に ✓ なら「🛠 ボスに修正を依頼」） → 🟠確認待ちを聞いて確かめる。セリフや読みは ✂ で自分で直すこともできるよ。</p>';
    h += '<p class="note">✂ で「作り直す」と、ボスが声の案を3つ作るよ（GPU が空いていれば数分）。いちばん上で聞きくらべて「これにする」で、その行を差し替えて章をつなぎ直す。書斎に保存してある章は、保存し直してね。</p>';
    $('#kBox').innerHTML = h;
  }

  // ---------- 音 ----------
  async function loadAudio() {
    const w = works().find(x => x.name === sel.work), c = w?.chs.find(x => x.ch === sel.ch);
    const k = ak();
    if (!c || audioKey === k) return;
    audioKey = k; cur = -1; tapped = -1; from = 0;
    const box = $('#kPlayer');
    box.innerHTML = '<small>音を取ってきてるよ…（1章で数MB）</small>';
    try {
      let url = blobs.get(k);
      if (!url) {
        const f = await GDrive.byPath(`${works().find(x => x.name === sel.work)?.dir || (sel.ver === 'yt' ? 'YouTube版/' : '') + sel.work}/mp3/${c.title}.mp3`);
        if (!f) { if (audioKey === k) box.innerHTML = '<p class="vnote">この章はいま声の作り直し待ち（mp3 がまだない）。できたら聞けるよ</p>'; return; }
        url = URL.createObjectURL(await GDrive.media(f.id, 'blob')); blobs.set(k, url);
      }
      if (audioKey !== k) return;
      box.innerHTML = `<audio controls preload="auto" src="${url}"></audio>
        <div class="vrow kbar"><button class="mini" data-kact="back">⏪ 5秒</button><button class="send" data-kact="mark">✋ ここ気になる<small class="kto"></small></button></div>`;
      const a = box.querySelector('audio');
      a.addEventListener('timeupdate', onTime);
      a.addEventListener('seeking', () => onSeek(a));
      a.addEventListener('play', () => { if (!holdPlay(a)) skipOn(a); });
      a.addEventListener('pause', () => { if (a.ended || audioKey !== k) return; if (finished === k) { finished = ''; return; } const p = ls.get('cg_kikiPos', {}); p[k] = a.currentTime; ls.set('cg_kikiPos', p); persist(); });
      a.addEventListener('ended', () => { if (!held()) finish(k); });
      const at = ls.get('cg_kikiPos', {})[k];
      if (at) { from = at; a.currentTime = at; }
      showTo(a, lineAt(at || 0));
    } catch (e) { box.innerHTML = `<small class="err">${esc(e.message)}</small> <button class="mini" data-kact="reaudio">もう一度</button>`; }
  }
  // 章を聞き終わった
  let finished = '';
  function finish(k) {
    (doneCh[nk()] ||= {})[sel.ch] = true; ls.set('cg_kikiDone', doneCh);
    const p = ls.get('cg_kikiPos', {}); delete p[k]; ls.set('cg_kikiPos', p); posT = Date.now();
    persist(); render(); document.getElementById('kEnd')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    toast('この章は聞き終わったよ。下の「次の章へ」で続けられるよ');
  }
  // 流している所が「もう聞いた」行なら、次の聞く行へ飛ぶ。もう無ければ、その章は聞き終わり。飛んだら true
  function skipOn(a) {
    if (a.paused || !times().length) return false;
    const i = lineAt(a.currentTime), sk = i >= 0 && !diffOf(sel.ch)?.same && skipAt(i); if (!sk) return false;
    const ts = times();
    if (sk[1] + 1 < ts.length) { jump = a.currentTime; a.currentTime = ts[sk[1] + 1]; return true; }
    finished = audioKey; a.pause();
    a.currentTime = sk[0] > 0 && skipAt(0) ? ts[skipAt(0)[1] + 1] : 0;   // もう一度流すときは、最初の聞く行から
    finish(audioKey); return true;
  }
  function lineAt(t) {
    const ts = times(); let lo = 0, hi = ts.length - 1, r = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (ts[m] <= t + 0.05) { r = m; lo = m + 1; } else hi = m - 1; }
    return r;
  }
  let posT = 0;
  function onTime(e) {
    const a = e.target; if (a !== audio() || (!holdTick(a) && skipOn(a))) return;   // 章を変えた直後に届く、前の章の分は見ない
    const i = lineAt(a.currentTime); showTo(a, i);
    if (Date.now() - posT > 3000) { posT = Date.now(); const p = ls.get('cg_kikiPos', {}); p[audioKey] = a.currentTime; ls.set('cg_kikiPos', p); }
    if (i === cur) return;
    document.querySelector('.kline.now')?.classList.remove('now');
    cur = i;
    const li = document.querySelector(`.kline[data-i="${i}"]`);
    if (li) { li.classList.add('now'); if (follow && editing === null && !a.paused) li.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
  }
  const audio = () => $('#kPlayer audio');
  // 付箋を書く箱を開いている間は、その行だけ流す（2026-12-31 ナソ「開いてるときは、再生が先に進まず、該当のセリフ以外はできないように」）
  //   🟠確認待ち・🔵・🟢 の箱は、前後も流して確かめるので押さえない。開いただけでは再生の位置を動かさない（とじて流せば続きから）
  const HOLD = 0.06;   // 次の行の頭が鳴らないように、手前で止める秒
  let holdT = 0;
  function held() {
    if (editing === null || audioKey !== ak()) return null;
    const k = `${sel.ch}_${editing}`, n = wn()[k], ts = times(), s = ts[editing];
    if (!n || s === undefined || ['check', 'doing', 'ok'].includes(stInfo(k, n).s)) return null;
    return { i: editing, s, e: ts[editing + 1] ?? (audio()?.duration || Infinity) };
  }
  // 流し始めたとき：その行の外か終わりにいたら、行の頭から
  function holdPlay(a) {
    const h = held(); if (!h) return false;
    if (a.currentTime < h.s - 0.3 || a.currentTime >= h.e - HOLD - 0.05) a.currentTime = h.s;
    holdTick(a); return true;
  }
  // 流れている間：行の終わりで止める。押さえているなら true
  function holdTick(a) {
    clearTimeout(holdT);
    const h = held(); if (!h) return false;
    if (a.paused || a.seeking) return true;
    const rest = h.e - HOLD - a.currentTime;
    if (rest > 0.005) { if (rest < 3600) holdT = setTimeout(() => { if (a === audio()) holdTick(a); }, Math.max(5, rest / (a.playbackRate || 1) * 1000)); return true; }
    a.pause(); if (a.currentTime > h.e - HOLD + 0.01) a.currentTime = h.e - HOLD;
    return true;
  }
  // 書きかけのメモを付箋に入れておく（箱をほかの行へ移すとき）
  function keepMemo() {
    const n = editing !== null && wn()[`${sel.ch}_${editing}`], v = document.querySelector(`[data-kmemo="${editing}"]`)?.value;
    if (n && v !== undefined && v.trim() !== (n.memo || '')) { n.memo = v.trim(); persist(); }
  }
  const holdSay = h => toast(`いまは${h.i + 1}行だけ聞けるよ。ほかの行は、箱をとじてからね`);
  // ✋ を押したとき、どの行に付けるか（2026-12-31 ナソ「押している間に次の行へ行って、1行ずれて付く」）
  //   行をタップして聞いた … その行の終わりから2.5秒か、行の始まりから5秒までは、次の行へ進んでいてもタップした行
  //   流して聞いている … 次の行に入って1.5秒までは、1つ前の行（続けて流れてきたときだけ）
  let tapped = -1, tapEnd = 0, from = 0, jump = -1;   // タップした行・そこまでに押せばタップした行に付く秒・流し始めた秒・たたんだ行を飛ばす直前の秒（飛ばしていなければ -1）
  function onSeek(a) {
    const t = a.currentTime, h = held();
    if (h && (t < h.s - 0.3 || t >= h.e)) { a.currentTime = h.s; return; }   // 付箋の箱を開いている間は、その行の外へ出さない
    if (jump >= 0) { if (tapped >= 0) tapEnd = jump <= tapEnd ? t + tapEnd - jump : -1; jump = -1; }   // たたんだ行を自動で飛ばしただけなら、残りの秒を引きつぐ
    else if (tapped >= 0 && Math.abs(t - times()[tapped]) > 0.5) tapped = -1;   // 自分でバーを動かした
    from = t;
  }
  function markAt(t, i = lineAt(t)) {
    const ts = times();
    if (tapped >= 0 && t <= tapEnd) return tapped;
    if (i > 0 && t - ts[i] < 1.5 && from < ts[i] - 0.3 && !skipAt(i - 1)) return i - 1;
    return Math.max(0, i);
  }
  function showTo(a, i) { const e = $('#kPlayer .kto'); if (!e) return; const s = times().length ? `（${markAt(a.currentTime, i) + 1}行）` : ''; if (e.textContent !== s) e.textContent = s; }

  // ---------- 付箋 ----------
  function mark(i) {
    const l = lines().find(x => x.i === i); if (!l) return;
    const k = `${sel.ch}_${i}`, nn = wn();
    if (!nn[k]) { nn[k] = { kind: '', memo: '', text: l.t, role: l.r, at: local() }; persist(); }
    editing = i; renderList(); renderBox(); headCount();
    document.querySelector('.kedit')?.scrollIntoView({ block: 'center' });
  }
  function headCount() { const keep = editing; render(); editing = keep; }
  function persist(work = nk()) {
    ls.set('cg_kikiNotes', notes); ls.set('cg_kikiDone', doneCh); ls.set('cg_kikiMk', mkOk);
    stamp3(work);
    clearTimeout(saveTimers[work]);
    saveTimers[work] = setTimeout(() => { delete saveTimers[work]; sync(work).catch(() => { }); }, 4000);
  }

  // ---------- 端末をまたいでそろえる（2026-12-20）----------
  // ドライブの My Drive 直下「聞いてチェック」の 付箋_<作品>.json（PC は読まない）
  //   { work, at, notes, done, pos:{章:秒}, seen:{印のid:true}, meta:{ n:{行:時刻}, d:{章:時刻}, p:{章:時刻}, k:{印のid:時刻} } }  時刻は変えた・消したときの ms
  const meta = ls.get('cg_kikiMeta', {});   // 鍵 → 上の meta と同じ形（この端末の分）
  const snap = ls.get('cg_kikiSnap', {});   // 鍵 → { n, d, p } 前にくらべたときの中身（どこが変わったか見つける用）
  const T3 = ['n', 'd', 'p', 'k'];
  const noK = m => { const o = { ...m }; if (!Object.keys(o.k || {}).length) delete o.k; return o; };   // 印を使っていない作品のファイルを、書き直さないように
  const posPre = w => `${AP[verOf(w)]}${w.slice(NP[verOf(w)].length)}/`;   // ak() と同じ形
  function posOf(w) {
    const all = ls.get('cg_kikiPos', {}), pre = posPre(w), o = {};
    for (const [k, v] of Object.entries(all)) if (k.startsWith(pre) && /^\d+$/.test(k.slice(pre.length))) o[k.slice(pre.length)] = v;
    return o;
  }
  function setPos(w, o) {
    const all = ls.get('cg_kikiPos', {}), pre = posPre(w);
    for (const k of Object.keys(all)) if (k.startsWith(pre) && /^\d+$/.test(k.slice(pre.length))) delete all[k];
    for (const [c, v] of Object.entries(o)) all[pre + c] = v;
    ls.set('cg_kikiPos', all);
  }
  const cur3 = w => ({ n: notes[w] || {}, d: doneCh[w] || {}, p: posOf(w), k: mkOk[w] || {} });
  const canon = v => JSON.stringify(v, (k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : x);
  const copy = v => JSON.parse(JSON.stringify(v));
  // 前とくらべて変わった所（付けた・直した・はがした）に、いまの時刻を付ける
  function stamp3(w) {
    const c = cur3(w), s = snap[w] || {}, m = (meta[w] ||= {}), now = Date.now();
    for (const t of T3) {
      m[t] ||= {}; const st = s[t] || {};
      for (const k of new Set([...Object.keys(c[t]), ...Object.keys(st)])) if (canon(c[t][k]) !== canon(st[k])) m[t][k] = now;
    }
    snap[w] = copy(c); ls.set('cg_kikiSnap', snap); ls.set('cg_kikiMeta', meta);
  }
  // ドライブの中身 r と混ぜる。新しく変えた方が勝つ。どちらも時刻がない（前の版の控え）ときは、ある方を残す
  // 2026-12-22：PC で作った付箋（Duet より）の時刻が9時間先になっていて、「依頼ずみ」の印が古い中身で消されていた。
  //   先の時刻は「いちばん古い」とみなす。依頼の印（req）は、同じ付箋なら時刻で負けても消さない（🟡 に戻したものは hist にあるので除く）
  const past = m => { const lim = Date.now() + 6e5; for (const t of T3) for (const k of Object.keys(m?.[t] || {})) if (m[t][k] > lim) m[t][k] = 1; return m; };
  const keepReq = (x, y) => x && y?.req && !x.req && x.at === y.at && x.text === y.text && !(x.hist || []).some(h => h.req === y.req) ? { ...x, req: y.req, ...(y.now ? { now: y.now } : {}) } : x;
  function merge3(w, r) {
    past(meta[w]); stamp3(w);
    const c = cur3(w), m = meta[w], rm = past(copy(r.meta || {}));
    const rv = { n: r.notes || {}, d: r.done || {}, p: r.pos || {}, k: r.seen || {} };
    const out = copy(c);
    for (const t of T3) {
      const rmt = rm[t] || {};
      for (const k of new Set([...Object.keys(c[t]), ...Object.keys(rv[t]), ...Object.keys(m[t]), ...Object.keys(rmt)])) {
        const lt = m[t][k] || 0, rt = rmt[k] || 0, has = k in rv[t];
        if (rt > lt) { if (has) out[t][k] = rv[t][k]; else delete out[t][k]; m[t][k] = rt; }
        else if (rt === lt && !(k in c[t]) && has) out[t][k] = rv[t][k];
        if (t === 'n' && out.n[k]) out.n[k] = keepReq(keepReq(out.n[k], c.n[k]), rv.n[k]);
      }
    }
    const changed = canon(out) !== canon(c);
    if (changed) {
      if (Object.keys(out.n).length) notes[w] = out.n; else delete notes[w];
      if (Object.keys(out.d).length) doneCh[w] = out.d; else delete doneCh[w];
      if (Object.keys(out.k).length) mkOk[w] = out.k; else delete mkOk[w];
      setPos(w, out.p);
      ls.set('cg_kikiNotes', notes); ls.set('cg_kikiDone', doneCh); ls.set('cg_kikiMk', mkOk);
    }
    snap[w] = copy(out); ls.set('cg_kikiSnap', snap); ls.set('cg_kikiMeta', meta);
    return { changed, push: canon(out) !== canon(rv) || canon(noK(m)) !== canon(noK(r.meta || {})) };
  }
  const fileName = w => `付箋_${w.replace(':', '_')}.json`;
  // 1作品ぶん：ドライブを読んで混ぜてから、ちがっていれば書く（ほかの端末の変更を消さないように）
  const syncing = {};
  function sync(w) { return (syncing[w] = (syncing[w] || Promise.resolve()).then(() => syncNow(w)).catch(() => { })); }
  async function syncNow(w) {
    if (!GDrive.saved()) return;
    const dir = await GDrive.myFolder(OUT_DIR, 'cg_kikiDir'), ids = ls.get('cg_kikiFiles', {});
    let id = ids[w], r = null;
    if (!id) id = (await GDrive.child(dir, fileName(w)))?.id;
    if (id) r = await GDrive.media(id).catch(() => null);
    const res = merge3(w, r && ren(r.work) === w ? r : {});
    if (res.changed) refresh();
    if (id && r && !res.push) { ids[w] = id; ls.set('cg_kikiFiles', ids); return; }
    const body = JSON.stringify({ work: w, at: local(), notes: notes[w] || {}, done: doneCh[w] || {}, pos: posOf(w), ...(mkOk[w] ? { seen: mkOk[w] } : {}), meta: noK(meta[w] || {}) }, null, 1);
    if (id) { try { await GDrive.update(id, body); ids[w] = id; ls.set('cg_kikiFiles', ids); return; } catch { } }
    ids[w] = await GDrive.upload(dir, fileName(w), body); ls.set('cg_kikiFiles', ids);
  }
  // 全部の作品：フォルダの 付箋_*.json を読んで混ぜる（前に読んでから変わったファイルだけ）。この端末にしかない作品は書き出す
  let pulling = null, lastPull = 0;
  function pull(force) {
    if (!GDrive.saved()) return Promise.resolve();
    if (pulling) return pulling;
    if (!force && Date.now() - lastPull < 30000) return Promise.resolve();
    lastPull = Date.now();
    return (pulling = pullNow().catch(() => { }).finally(() => { pulling = null; }));
  }
  async function pullNow() {
    const dir = await GDrive.myFolder(OUT_DIR, 'cg_kikiDir');
    const fs = (await GDrive.list(dir, " and name contains '付箋_'")).sort((a, b) => String(b.modifiedTime).localeCompare(String(a.modifiedTime)));
    const ids = ls.get('cg_kikiFiles', {}), seen = ls.get('cg_kikiSeen', {}), got = new Set(), push = new Set();
    let changed = false;
    for (const f of fs) {
      if (seen[f.id] === f.modifiedTime && Object.values(ids).includes(f.id)) { got.add(Object.keys(ids).find(k => ids[k] === f.id)); continue; }
      const r = await GDrive.media(f.id).catch(() => null);
      seen[f.id] = f.modifiedTime;
      if (!r?.work) continue;
      r.work = ren(r.work);   // 古い番号の名前で書かれたファイルも、いまの名前で混ぜる
      if (got.has(r.work) && ids[r.work] !== f.id) { const res = merge3(r.work, r); changed ||= res.changed; push.add(r.work); continue; }   // 同じ作品のファイルが2つ：古い方も混ぜる
      got.add(r.work); if (!ids[r.work]) ids[r.work] = f.id;
      const res = merge3(r.work, r); changed ||= res.changed; if (res.push) push.add(r.work);
    }
    ls.set('cg_kikiFiles', ids); ls.set('cg_kikiSeen', seen);
    const mine = new Set([...Object.keys(notes), ...Object.keys(doneCh), ...Object.keys(mkOk)]);
    for (const k of Object.keys(ls.get('cg_kikiPos', {}))) { const m = k.match(POSRE); if (m) mine.add(NP[verOfPos(m[1])] + m[2]); }
    for (const w of mine) if (!got.has(w)) push.add(w);
    if (changed) refresh();
    for (const w of push) await sync(w);
  }
  // ほかの端末の分が混ざったら描き直す（付箋を書いている最中はそっとしておく）
  function refresh() {
    if ($('#v-kiki').hidden || !idx || editing !== null || document.activeElement?.matches?.('#v-kiki textarea')) return;
    render();
  }
  // アプリにもどったら読む・離れるときは待っている書き戻しをすぐやる
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { for (const [w, t] of Object.entries(saveTimers)) { clearTimeout(t); delete saveTimers[w]; sync(w); } return; }
    if (!$('#v-kiki').hidden) { pull(false); refreshStatus(); newer(); }
  });
  // 2026-12-20 ナソ「白あんに送るボタンは消して」：展開・流れも「🛠 ボスに修正を依頼」でボスが直す。前に送った 白あんへ_*.json のようすは「白あんに送ったもの」に出したまま
  // その行の下に、行なおしの箱を開く
  async function openFix(i, text) {
    audio()?.pause();
    editing = null;
    Gyou.setCtx({ ver: sel.ver, work: sel.work, ch: sel.ch, lines: lines(), busy: works().find(x => x.name === sel.work)?.busy || '' });
    Gyou.openLine(i, text);
    renderList();
    document.querySelector('.kline.open + li.gedit, .kline.open')?.scrollIntoView({ block: 'center' });
  }
  async function toGyou(k) {
    const n = wn()[k]; const [ch, i] = k.split('_').map(Number);
    n.gyou = local(); persist();
    if (ch !== sel.ch) { sel.ch = ch; saveSel(); render(); await loadAudio(); }
    openFix(i, n.text);
    renderBox();
    if (n.memo) setTimeout(() => toast('メモ：' + n.memo), 800);
  }
  // ✂ の頼みを取り消したあと（gyou.js の「取り消してボスに頼む」）：その行の付箋を 🟡 にして、書いてもらった直し方をメモに入れる（無ければ付ける）。
  // 書いてあれば、いま聞いている所から動かさない。空のときは、その行へ移って付箋を開く
  async function toBoss({ it, memo }) {
    for (let t = 0; busy && t < 100; t++) await new Promise(r => setTimeout(r, 200));
    const dkey = `${it.ver}_${it.work}`, key = nk(it.work, it.ver);
    const d = details[dkey] || await readJson(`${DIR}/目次/${dkey}.json`).catch(() => null);
    // 行の番号は台本の直しでずれることがあるので、文で確かめる。見つからなければ頼んだときの番号のまま
    const near = (d?.chs?.[String(it.ch)] || []).filter(l => l.t === it.text_old && (!it.role || l.r === it.role)).sort((a, b) => Math.abs(a.i - it.i) - Math.abs(b.i - it.i))[0];
    const i = near?.i ?? it.i, k = `${it.ch}_${i}`;
    if (!(i >= 0)) {   // 行が無いので付箋は作らない（作ると「確認待ち」に戻り続ける）。メモは作品全体へのお願いの下書きへ
      if (memo) { const o = ls.get('cg_kikiOneDraft', {}), d = (o[key] ||= {}); d.memo = [d.memo, `${it.text_old}：${memo}`].filter(Boolean).join('\n'); ls.set('cg_kikiOneDraft', o); }
      render(); toast(`取り消したよ。いまの台本にその行が無いので、付箋は付けてないよ${memo ? '。メモは「作品全体へのお願い」の下書きに入れたよ' : ''}`); return;
    }
    const nn = (notes[key] ||= {});
    const n = (nn[k] ||= { kind: '', memo: '', text: it.text_old, role: it.role, at: local() });
    const x = stInfo(k, n, it.work, it.ver), doing = (n.req || n.sent) && x.s === 'doing';
    delete n.gyou;
    if (!doing && (n.req || n.sent || n.ok)) {   // 前の直しが済んでいる付箋は 🟡 に戻す（again と同じ形）
      (n.hist ||= []).push({ req: n.req, sent: n.sent, ok: n.ok, back: local() });
      delete n.req; delete n.sent; delete n.ok; n.again = local();
    }
    if (memo) n.memo = n.memo ? `${n.memo}\n${memo}` : memo;
    persist(key);
    if (doing) { render(); toast(`取り消したよ。この行はもうボスが直しているところ${memo ? 'なので、メモだけ付箋に残したよ' : 'だよ'}`); return; }
    if (memo) { const keep = editing; render(); editing = keep; toast('取り消して、付箋に入れたよ。あとで「🛠 ボスに修正を依頼」で送ってね'); return; }
    if (!worksOf(it.ver).some(w => w.name === it.work)) { render(); toast('取り消して、付箋を付けたよ'); return; }
    audio()?.pause(); editing = null;
    const move = sel.ver !== it.ver || sel.work !== it.work || sel.ch !== it.ch;
    sel.ver = it.ver; sel.work = it.work; sel.ch = it.ch; saveSel();
    if (!details[dk()]) await load(); else if (move) { render(); await loadAudio(); }
    if (sel.ver === it.ver && sel.work === it.work && sel.ch === it.ch) mark(i);   // 待つ間にナソがほかへ移っていたら開かない
    toast('取り消して、付箋を付けたよ');
  }
  document.addEventListener('gyou-boss', e => toBoss(e.detail).catch(err => toast(err.message)));
  function go(k) {
    const [ch, i] = k.split('_').map(Number), h = held();
    if (h && (ch !== sel.ch || i !== h.i)) { holdSay(h); return; }
    if (ch !== sel.ch) { sel.ch = ch; saveSel(); editing = null; render(); loadAudio().then(() => seek(i)); return; }
    seek(i);
  }
  function seek(i) {
    const t = times()[i], a = audio(), sk = skipAt(i);
    if (sk) { openSkip.add(skipKey(sel.ch, sk[0])); renderList(); }   // たたんである行へ飛ぶときは開く
    const li = document.querySelector(`.kline[data-i="${i}"]`); li?.scrollIntoView({ block: 'center' });
    if (a && t !== undefined) { tapped = i; tapEnd = Math.max((times()[i + 1] ?? Infinity) + 2.5, t + 5); a.currentTime = t; a.play().catch(() => { }); }
  }

  // ---------- 🎤 声でメモ（2026-12-31 ナソ「一言メモを、音声で認識できる仕組みが作れるか」→ Chrome で開く） ----------
  //   Web Speech API。声は Google に送られて文字になる。Android の Chrome は続けて聞く・途中経過が当てにならないので、1回押したらひと区切りだけ聞いて書き足す
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let mic = null;   // { rec, t: 'kmemo'|'kone', k: 付箋の鍵, key: 作品の鍵 }
  const micLabel = t => mic?.t === t ? '🔴 聞いてるよ' : '🎤 声で書く';
  const micBtn = t => SR ? `<button type="button" class="mini kmic${mic?.t === t ? ' on' : ''}" data-kact="mic" data-t="${t}">${micLabel(t)}</button>` : '';
  const micDraw = () => document.querySelectorAll('.kmic').forEach(b => { b.textContent = micLabel(b.dataset.t); b.classList.toggle('on', mic?.t === b.dataset.t); });
  function micPut(m, text) {
    const join = o => (o || '').trim() ? `${o.trimEnd()} ${text}` : text;
    if (m.t === 'kone') {
      const el = m.key === nk() && $('#kOne [data-kone="memo"]'), o = ls.get('cg_kikiOneDraft', {}), d = (o[m.key] ||= {});
      d.memo = join(el ? el.value : d.memo).slice(0, 1000); if (el) el.value = d.memo; ls.set('cg_kikiOneDraft', o); return;
    }
    const n = notes[m.key]?.[m.k]; if (!n) return;   // はがした付箋には入れない
    const el = m.key === nk() && editing !== null && m.k === `${sel.ch}_${editing}` && document.querySelector(`[data-kmemo="${editing}"]`);
    n.memo = join(el ? el.value : n.memo); if (el) el.value = n.memo;   // 箱をとじたあとに届いても、話した付箋に入れる
    persist(m.key); if (!el) { keepMemo(); renderList(); }
  }
  async function micTap(t) {
    if (mic) { mic.rec.stop(); return; }
    const k = `${sel.ch}_${editing}`, key = nk(); if (t === 'kmemo' && !wn()[k]) return;
    audio()?.pause();   // 作品の声を拾わないように
    let st = ''; try { st = (await navigator.permissions.query({ name: 'microphone' })).state; } catch { }
    if (st === 'prompt') {   // 初めては許可だけ取る（許可と同時に聞き始めると、1回目が空振りする端末がある）
      try { (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach(x => x.stop()); toast('マイクを使えるようになったよ。もう一度 🎤 を押して話してね'); }
      catch { toast('マイクが使えなかったよ。Chrome のマイクを許可してね'); }
      return;
    }
    if (mic) return;
    const rec = new SR(), m = mic = { rec, t, k, key }; let got = false, err = '';
    rec.lang = 'ja-JP'; rec.continuous = false; rec.interimResults = false;
    rec.onresult = e => { const x = [...e.results].map(r => r[0].transcript).join('').trim(); if (x && !got) { got = true; micPut(m, x); } };
    rec.onerror = e => { err = e.error; };
    rec.onend = () => {
      if (mic === m) mic = null; micDraw();
      if (!got && err !== 'aborted') toast(/not-allowed/.test(err) ? 'マイクが止められているよ。スマホの設定で、Chrome のマイクを「アプリの使用中のみ許可」にしてね' : /network|service|language/.test(err) ? 'このブラウザでは声の入力が使えないみたい。Chrome で開いてね' : '聞き取れなかったよ。もう一度押して話してね');
    };
    try { rec.start(); micDraw(); } catch { mic = null; micDraw(); toast('🎤 を始められなかったよ。もう一度押してね'); }
  }
  // ---------- 操作 ----------
  document.addEventListener('change', e => {
    if (e.target.dataset?.ksel === 'work') { sel.work = e.target.value; sel.ch = 0; editing = null; Gyou.close(); saveSel(); load(); return; }
    if (e.target.dataset?.kfollow !== undefined) { follow = e.target.checked; }
  });
  document.addEventListener('input', e => {
    if (e.target.dataset?.kone) { const o = ls.get('cg_kikiOneDraft', {}); (o[nk()] ||= {})[e.target.dataset.kone] = e.target.value; ls.set('cg_kikiOneDraft', o); }
    if (e.target.dataset?.kdic && dic) { dic[e.target.dataset.kdic] = e.target.value; const s = $('#kDicSay'); if (s) s.textContent = dicCheck(); }
    if (e.target.id === 'kAll') { const all = ls.get('cg_kikiAll', {}); all[nk()] = e.target.value; ls.set('cg_kikiAll', all); }
  });
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-kact]'); if (!b) return;
    const a = b.dataset.kact;
    try {
      if (a === 'reload') { audioKey = ''; blobs.clear(); load(true); return; }
      if (a === 'reaudio') { audioKey = ''; blobs.delete(ak()); loadAudio(); return; }
      if (a === 'ver') { if (sel.ver === b.dataset.v) return; sel.ver = b.dataset.v; sel.work = ''; sel.ch = 0; editing = null; Gyou.close(); saveSel(); load(); return; }
      if (a === 'fix') { const i = +b.dataset.i; if (Gyou.isOpen(i)) { Gyou.close(); renderList(); return; } openFix(i); return; }
      if (a === 'focus') { focus = b.dataset.m; ls.set('cg_kikiFocus', focus); openSkip.clear(); render(); return; }
      if (a === 'skip') { const k = skipKey(sel.ch, +b.dataset.i); if (!openSkip.delete(k)) openSkip.add(k); renderList(); return; }
      if (a === 'ch') { sel.ch = +b.dataset.c; editing = null; Gyou.close(); saveSel(); render(); loadAudio(); window.scrollTo({ top: 0 }); return; }
      if (a === 'line') {
        const i = +b.dataset.i, h = held();
        if (!times().length) { keepMemo(); mark(i); return; }
        if (wn()[`${sel.ch}_${i}`] && editing !== i) { keepMemo(); editing = i; if (h || held()) audio()?.pause(); renderList(); return; }
        if (h && i !== h.i) { holdSay(h); return; }
        seek(i); return;
      }
      if (a === 'mark' && held()) { audio()?.pause(); document.querySelector('.kedit')?.scrollIntoView({ block: 'center' }); return; }   // もう箱を開いている：書きかけを消さずに、箱へ戻るだけ
      if (a === 'mark') { const x = audio(), i = x ? markAt(x.currentTime) : Math.max(0, cur); x?.pause(); mark(i); if (x) { tapped = -1; from = x.currentTime; showTo(x, lineAt(from)); } return; }   // 続けて押したら、いまの行
      if (mic && ['one', 'req'].includes(a)) { mic.rec.stop(); toast('🎤 の聞き取りを終わらせるね。文字が入ったら、もう一度押してね'); return; }
      if (a === 'back') { const x = audio(); if (x) x.currentTime = Math.max(0, x.currentTime - 5); return; }
      if (a === 'kind') {
        const n = wn()[`${sel.ch}_${editing}`]; if (!n) return;
        n.kind = n.kind === b.dataset.k ? '' : b.dataset.k;
        document.querySelectorAll('.kedit [data-kact="kind"]').forEach(x => x.setAttribute('aria-pressed', x.dataset.k === n.kind));
        persist(); return;
      }
      if (a === 'dic') { const k = `${sel.ch}_${editing}`; if (!wn()[k]) return; keepMemo(); dic = dic?.k === k ? null : { k, word: '', yomi: '' }; renderList(); return; }
      if (a === 'dicw') { if (dic) { dic.word = (dic.word + b.dataset.w).slice(0, 30); dicDraw(); } return; }
      if (a === 'dicclear') { if (dic) { dic.word = ''; dicDraw(); } return; }
      if (a === 'dicadd') { dicAdd(); return; }
      if (a === 'save') {
        const i = +b.dataset.i, n = wn()[`${sel.ch}_${i}`];
        if (n) { n.memo = (document.querySelector(`[data-kmemo="${i}"]`)?.value || '').trim(); persist(); }
        editing = null; render(); toast('付箋を付けたよ'); audio()?.play().catch(() => { }); return;
      }
      if (a === 'unmark') { delete wn()[`${sel.ch}_${+b.dataset.i}`]; editing = null; persist(); render(); return; }
      if (a === 'close') { editing = null; renderList(); return; }
      if (a === 'done') { const d = (doneCh[nk()] ||= {}); if (d[sel.ch]) delete d[sel.ch]; else d[sel.ch] = true; ls.set('cg_kikiDone', doneCh); persist(); render(); return; }
      if (a === 'mkok') { const i = +b.dataset.i, m = marks(sel.ch).get(i); if (m) mkPut(sel.ch, i, m.ids); return; }
      if (a === 'mkall') { const m = [...marks(sel.ch).values()]; if (m.length) { mkPut(sel.ch, -1, m.flatMap(x => x.ids)); toast('この章の「変わった行」の印を消したよ'); } return; }
      if (a === 'mkback') { const o = mkOk[lastOk?.key]; if (o && lastOk.key === nk()) { for (const id of lastOk.ids) delete o[id]; if (!Object.keys(o).length) delete mkOk[nk()]; lastOk = null; keepMemo(); persist(); render(); } return; }
      if (a === 'mknext') { const x = mkNext(+b.dataset.i); if (x) go(x.join('_')); else toast('変わった行は、ほかにはもうないよ'); return; }
      if (a === 'top') { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
      if (a === 'next') { goNext(true); return; }
      if (a === 'box') { $('#kBox').scrollIntoView({ behavior: 'smooth' }); return; }
      if (a === 'go') { go(b.dataset.k); return; }
      if (a === 'gyou') { await toGyou(b.dataset.k); return; }
      if (a === 'req') { await sendReq(b); return; }
      if (a === 'one') { await sendOne(); return; }
      if (a === 'mic') { await micTap(b.dataset.t); return; }
      if (a === 'drop') { if (wn()[b.dataset.k]) { delete wn()[b.dataset.k]; editing = null; persist(); render(); toast('🗑 片づけたよ'); } return; }
      if (a === 'okfix') { const n = wn()[b.dataset.k]; if (n) { const [c, i] = (n.now || b.dataset.k).split('_').map(Number); if (marks(c).has(i)) lastOk = { key: nk(), ch: c, i, ids: [] }; n.ok = local(); editing = null; persist(); render(); toast('🟢 確認OKにしたよ'); } return; }
      if (a === 'unok') { const n = wn()[b.dataset.k]; if (n) { delete n.ok; editing = null; persist(); render(); } return; }
      if (a === 'again') { editing = null; again(b.dataset.k); return; }
      if (a === 'unagain') { editing = null; unagain(b.dataset.k); return; }
    } catch (err) { toast(err.message); render(); }
  });
  document.addEventListener('gdrive-login', () => { if (!$('#v-kiki').hidden) load(true); });
  // 行なおしの中身が変わった（帳を読み直した・頼んだ・閉じた など）。打っている途中なら行の一覧は描き直さない
  document.addEventListener('gyou-changed', e => {
    if ($('#v-kiki').hidden || !idx) return;
    if (!e.detail?.force && document.activeElement?.closest?.('.gredo')) return;   // カードの直し欄を打っている途中は描き直さない
    if (!e.detail?.force && document.activeElement?.matches?.('#kList textarea, #kList .gedit input') && works().length) { renderTop(); return; }
    render();
  });

  return { load, open: open_ };
})();
