// キャラシート・ガチャ本体
(function () {
  const { SIGNS, GLYPH, PLANET, PKEY, S, EL, SAT_H, PAIR, NECK, TOUCH } = Dict;
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const CITIES = [
    ['札幌', 43.06, 141.35], ['仙台', 38.27, 140.87], ['東京', 35.69, 139.69], ['金沢', 36.56, 136.66],
    ['名古屋', 35.18, 136.91], ['京都', 35.01, 135.77], ['大阪', 34.69, 135.50], ['広島', 34.39, 132.46],
    ['高知', 33.56, 133.53], ['福岡', 33.59, 130.40], ['鹿児島', 31.60, 130.56], ['那覇', 26.21, 127.68],
  ];
  const ROLES = {
    heroine: { title: 'ヒロイン', sub: '名前はナソ。人物像は毎回ちがう' },
    partner: { title: '相手役', sub: '名前は白あんが決める' },
    neck: { title: '封筒：ネック役', sub: '白あんが「試練は人にする」と決めたときだけ開く' },
  };

  // ---------- 状態 ----------
  let st = load() || { heroine: null, partner: null, neck: null, lock: {}, hideStars: false };

  function randBirth() {
    const y = 1950 + Math.floor(Math.random() * 66);
    const start = Date.UTC(y, 0, 1), days = (Date.UTC(y + 1, 0, 1) - start) / 864e5;
    const d = new Date(start + Math.floor(Math.random() * days) * 864e5);
    const c = Math.floor(Math.random() * CITIES.length);
    return { y, mo: d.getUTCMonth() + 1, d: d.getUTCDate(), h: Math.floor(Math.random() * 24), mi: Math.floor(Math.random() * 60), c };
  }
  const chartOf = b => Astro.chart({ ...b, lat: CITIES[b.c][1], lon: CITIES[b.c][2] });
  function roll(role) { st[role] = randBirth(); }
  function rollAll() {
    for (const r of ['heroine', 'partner', 'neck']) if (!st.lock[r] || !st[r]) roll(r);
    pushHist();
  }

  // ---------- 読み ----------
  const sg = (c, k) => c.pos[k].sign;
  const tag = (c, k, withHouse = true) => `${PLANET[k]} ${SIGNS[sg(c, k)]}${withHouse && !['asc', 'mc'].includes(k) ? ` ${c.pos[k].house}H` : ''}`;

  function profile(c, role) {
    const L = [];
    const add = (label, text, stars) => L.push({ label, text, stars });
    const dsc = (sg(c, 'asc') + 6) % 12;
    if (role === 'neck') {
      add('第一印象', S[sg(c, 'asc')].look, tag(c, 'asc'));
      add('守りたいもの', S[sg(c, 'sun')].core, tag(c, 'sun'));
      add('信じている正しさ', S[sg(c, 'saturn')].rule, tag(c, 'saturn'));
      add('戦い方・怒り方', S[sg(c, 'mars')].anger, tag(c, 'mars'));
      add('話し方', S[sg(c, 'mercury')].talk, tag(c, 'mercury'));
      add('いちばん怖いこと', S[sg(c, 'moon')].fear, tag(c, 'moon'));
      add('弱いところ', SAT_H[c.pos.saturn.house], tag(c, 'saturn'));
      add('本当に欲しいもの', S[sg(c, 'moon')].happy, tag(c, 'moon'));
      return L;
    }
    add('第一印象', S[sg(c, 'asc')].look, tag(c, 'asc'));
    add('生き方の芯', S[sg(c, 'sun')].core, tag(c, 'sun'));
    add('心が安らぐもの', S[sg(c, 'moon')].heart, tag(c, 'moon'));
    add('話し方', S[sg(c, 'mercury')].talk, tag(c, 'mercury'));
    add('恋のしかた', S[sg(c, 'venus')].love, tag(c, 'venus'));
    add('愛の示し方', EL.show[sg(c, 'venus') % 4], tag(c, 'venus', false));
    add('安心のしかた', EL.want[sg(c, 'moon') % 4], tag(c, 'moon', false));
    add('怒り方', S[sg(c, 'mars')].anger, tag(c, 'mars'));
    add('惹かれやすい人', S[(dsc + 6) % 12].attract, `DSC ${SIGNS[dsc]}`);
    add('いちばん怖いこと', S[sg(c, 'moon')].fear, tag(c, 'moon'));
    add('弱いところ', SAT_H[c.pos.saturn.house], tag(c, 'saturn'));
    add('幸せのかたち', S[sg(c, 'moon')].happy, tag(c, 'moon'));
    return L;
  }

  const ASP = [[0, 7, 'コンジャンクション'], [60, 4, 'セクスタイル'], [90, 6, 'スクエア'], [120, 6, 'トライン'], [180, 7, 'オポジション']];
  function aspect(a, b) {
    const d = Math.abs(((a - b) % 360 + 540) % 360 - 180);
    for (const [deg, orb, name] of ASP) if (Math.abs(d - deg) <= orb) return { deg, name, orb: Math.abs(d - deg) };
    return null;
  }
  const HEAVY = ['saturn', 'pluto'];
  function couple(h, p) {
    const good = [], hard = [], seen = new Set();
    for (const [A, B, gtext, htext] of PAIR) {
      for (const [x, y, xw, yw] of [[h, p, A, B], [h, p, B, A]]) {
        const key = `${xw}-${yw}`; if (seen.has(key)) continue; seen.add(key);
        const as = aspect(x.pos[xw].lon, y.pos[yw].lon); if (!as) continue;
        const tense = as.deg === 90 || as.deg === 180 || (as.deg === 0 && (HEAVY.includes(xw) || HEAVY.includes(yw) || (xw + yw).includes('mars') && (xw + yw).includes('moon')));
        const item = { text: tense ? htext : gtext, stars: `ナソの${PLANET[xw]}と相手の${PLANET[yw]}が${as.name}`, orb: as.orb };
        (tense ? hard : good).push(item);
      }
    }
    const uniq = arr => arr.sort((a, b) => a.orb - b.orb).filter((x, i, A) => A.findIndex(y => y.text === x.text) === i);
    const g2 = uniq(good), h2 = uniq(hard);
    const hm = sg(h, 'moon') % 4, pm = sg(p, 'moon') % 4, hv = sg(h, 'venus') % 4, pv = sg(p, 'venus') % 4;
    const gap = [];
    if (hm !== pv) gap.push({ text: `ナソは${EL.want[hm]}。相手は${EL.show[pv].replace('示す', '愛を示す')}`, stars: `ナソの月 ${SIGNS[sg(h, 'moon')]} × 相手の金星 ${SIGNS[sg(p, 'venus')]}` });
    if (pm !== hv) gap.push({ text: `相手は${EL.want[pm]}。ナソは${EL.show[hv].replace('示す', '愛を示す')}`, stars: `相手の月 ${SIGNS[sg(p, 'moon')]} × ナソの金星 ${SIGNS[sg(h, 'venus')]}` });
    if (!gap.length) gap.push({ text: '愛し方と安心のしかたがよく似ている。だからこそ、外からの揺さぶりにはふたりそろって弱い', stars: '月と金星のエレメントが一致' });
    if (sg(h, 'mercury') % 4 !== sg(p, 'mercury') % 4) gap.push({ text: `話し方がちがう。ナソは「${S[sg(h, 'mercury')].talk.split('。')[0]}」、相手は「${S[sg(p, 'mercury')].talk.split('。')[0]}」`, stars: `水星 ${SIGNS[sg(h, 'mercury')]} × ${SIGNS[sg(p, 'mercury')]}` });
    return { good: g2.slice(0, 3), hard: h2.slice(0, 3), gap };
  }

  function neckTouch(n, h, p) {
    const out = [];
    for (const k of Object.keys(NECK)) for (const [who, c] of [['ナソ', h], ['相手', p]]) for (const t of Object.keys(TOUCH)) {
      const as = aspect(n.pos[k].lon, c.pos[t].lon);
      if (as && as.deg !== 60 && as.deg !== 120 && as.orb <= 5) out.push({ text: `${who}の「${TOUCH[t]}」に対して、${NECK[k]}`, stars: `ネック役の${PLANET[k]}と${who}の${PLANET[t]}が${as.name}`, orb: as.orb });
    }
    out.sort((a, b) => a.orb - b.orb);
    return out.slice(0, 3);
  }

  // ---------- 描画 ----------
  const birthText = b => `${b.y}年${b.mo}月${b.d}日 ${String(b.h).padStart(2, '0')}:${String(b.mi).padStart(2, '0')}生まれ・${CITIES[b.c][0]}`;
  const SHORT = { sun: '太', moon: '月', mercury: '水', venus: '金', mars: '火', jupiter: '木', saturn: '土', uranus: '天', neptune: '海', pluto: '冥' };

  function wheel(c) {
    const W = 220, C = W / 2, r1 = 104, r2 = 84, r3 = 64;
    const asc = c.pos.asc.lon;
    const ang = l => (180 + (l - asc)) * Math.PI / 180; // ASC を左に
    const pt = (l, r) => [C + r * Math.cos(ang(l)), C - r * Math.sin(ang(l))];
    let s = `<svg viewBox="0 0 ${W} ${W}" class="wheel"><circle cx="${C}" cy="${C}" r="${r1}" class="w1"/><circle cx="${C}" cy="${C}" r="${r2}" class="w2"/><circle cx="${C}" cy="${C}" r="${r3 - 18}" class="w2"/>`;
    for (let i = 0; i < 12; i++) {
      const [x1, y1] = pt(i * 30, r2), [x2, y2] = pt(i * 30, r1), [gx, gy] = pt(i * 30 + 15, (r1 + r2) / 2);
      s += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="wl"/><text x="${gx}" y="${gy}" class="wg">${GLYPH[i]}</text>`;
    }
    c.cusps.forEach((cu, i) => { const [x1, y1] = pt(cu, r3 - 18), [x2, y2] = pt(cu, r2); s += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="${i % 3 === 0 ? 'wa' : 'wh'}"/>`; });
    const placed = [];
    for (const k of Astro.ORDER) {
      let l = c.pos[k].lon;
      while (placed.some(q => Math.abs(((q - l) % 360 + 540) % 360 - 180) < 8)) l += 8;
      placed.push(l);
      const [x, y] = pt(l, r3 + 2);
      s += `<text x="${x}" y="${y}" class="wp">${SHORT[k]}</text>`;
    }
    return s + `<text x="${pt(asc, r1 + 9)[0] + 2}" y="${C - 4}" class="wasc">ASC</text></svg>`;
  }

  function starTable(c) {
    const ks = [...Astro.ORDER, 'asc', 'mc'];
    return `<div class="stars">${ks.map(k => `<div class="st" data-k="${k}"><b>${PLANET[k]}</b><span>${GLYPH[c.pos[k].sign]}${SIGNS[c.pos[k].sign]} ${Math.floor(c.pos[k].lon % 30)}°</span><i>${['asc', 'mc'].includes(k) ? '' : c.pos[k].house + 'H'}</i></div>`).join('')}</div>`;
  }

  const row = it => `<div class="row"><div class="lb">${esc(it.label)}</div><div class="tx">${esc(it.text)}</div>${it.stars ? `<div class="sk">${esc(it.stars)}</div>` : ''}</div>`;
  const line = it => `<li><span class="tx">${esc(it.text)}</span>${it.stars ? `<span class="sk">${esc(it.stars)}</span>` : ''}</li>`;

  function card(role) {
    const b = st[role], c = chartOf(b), R = ROLES[role];
    const lock = st.lock[role];
    const body = `<div class="birth">${birthText(b)}</div>
      <details class="chart"><summary>星の配置を見る</summary>${wheel(c)}${starTable(c)}</details>
      ${profile(c, role).map(row).join('')}`;
    if (role === 'neck') {
      const t = neckTouch(c, chartOf(st.heroine), chartOf(st.partner));
      return `<section class="card neck" id="c-neck"><details ${st.openNeck ? 'open' : ''} id="neckBox"><summary><span class="ttl">✉ ${R.title}</span><span class="sub">${R.sub}</span></summary>
        <div class="tools"><button class="mini" data-roll="neck">🎲 この人だけ回す</button><button class="mini ${lock ? 'on' : ''}" data-lock="neck">${lock ? '🔒 固定中' : '🔓 固定'}</button></div>
        ${body}<h4>ふたりとの噛み合わなさ</h4><ul class="pairs">${t.length ? t.map(line).join('') : '<li><span class="tx">星の上では、ふたりとはっきりぶつからない。対立の理由は「信じている正しさ」から作るとよい</span></li>'}</ul></details></section>`;
    }
    return `<section class="card ${role}" id="c-${role}"><div class="head"><div><span class="ttl">${R.title}</span><span class="sub">${R.sub}</span></div>
      <div class="tools"><button class="mini" data-roll="${role}">🎲</button><button class="mini ${lock ? 'on' : ''}" data-lock="${role}">${lock ? '🔒' : '🔓'}</button></div></div>${body}</section>`;
  }

  function render() {
    document.body.classList.toggle('hide-stars', !!st.hideStars);
    $('#hideStars').checked = !!st.hideStars;
    if (!st.heroine) { $('#out').innerHTML = '<p class="empty">下の「ガチャを回す」を押してね</p>'; return; }
    const h = chartOf(st.heroine), p = chartOf(st.partner), cp = couple(h, p);
    $('#out').innerHTML = card('heroine') + card('partner') +
      `<section class="card two"><div class="head"><span class="ttl">ふたりのこと</span></div>
       <h4>惹かれ合うところ</h4><ul class="pairs">${cp.good.length ? cp.good.map(line).join('') : '<li><span class="tx">はっきりした引力は弱め。少しずつ、気づいたら離れられなくなる組み合わせ</span></li>'}</ul>
       <h4>試されるところ</h4><ul class="pairs">${cp.hard.length ? cp.hard.map(line).join('') : '<li><span class="tx">ふたりのあいだの摩擦は少なめ。試練は外から来るほうが映える</span></li>'}</ul>
       <h4>すれ違いやすいところ</h4><ul class="pairs">${cp.gap.map(line).join('')}</ul></section>` + card('neck');
    location.hash = encode();
    renderHist();
  }

  // ---------- ボスに渡す文 ----------
  // 白あんへのお願い（2026-12-12〜 ナソの希望。送るまでスマホに覚えておく）
  const wishBox = () => document.getElementById('wish');
  const wishText = () => (wishBox()?.value || '').trim().slice(0, 2000);
  (function initWish() {
    const w = wishBox(); if (!w) return;
    w.value = localStorage.getItem('cg_wish') || '';
    w.addEventListener('input', () => localStorage.setItem('cg_wish', w.value));
  })();

  function exportText() {
    const h = chartOf(st.heroine), p = chartOf(st.partner), n = chartOf(st.neck), cp = couple(h, p);
    const starsLine = c => [...Astro.ORDER, 'asc', 'mc'].map(k => `${PLANET[k]}${SIGNS[c.pos[k].sign]}${Math.floor(c.pos[k].lon % 30)}°${['asc', 'mc'].includes(k) ? '' : c.pos[k].house + 'H'}`).join(' / ');
    const sec = (title, b, c, role) => [`■${title}`, `生まれ：${birthText(b)}（北緯${CITIES[b.c][1]}・東経${CITIES[b.c][2]}）`, `星：${starsLine(c)}`, ...profile(c, role).map(it => `・${it.label}：${it.text}（${it.stars}）`)].join('\n');
    const li = arr => arr.map(it => `・${it.text}（${it.stars}）`).join('\n') || '・（目立つものなし）';
    return [
      `【キャラシートの下書き】ガチャ番号 ${encode()}`,
      'ボスへ：これを元に、白あん用の「キャラシート.md」と「封筒_ネック役.md」を作ってね（星の言葉は抜く）',
      '', sec('ヒロイン（ナソ）', st.heroine, h, 'heroine'),
      '', sec('相手役', st.partner, p, 'partner'),
      '', '■ふたりのこと', '〈惹かれ合うところ〉', li(cp.good), '〈試されるところ〉', li(cp.hard), '〈すれ違いやすいところ〉', li(cp.gap),
      '', sec('封筒：ネック役', st.neck, n, 'neck'), '〈ふたりとの噛み合わなさ〉', li(neckTouch(n, h, p)),
      ...(wishText() ? ['', '■ナソからのお願い（白あんに伝える）', wishText()] : []),
    ].join('\n');
  }

  async function copyOut() {
    const t = exportText();
    try { await navigator.clipboard.writeText(t); toast('コピーしたよ。ボスとのチャットに貼ってね'); }
    catch { const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); toast('コピーしたよ'); }
  }
  async function shareOut() {
    if (navigator.share) { try { await navigator.share({ title: 'キャラシートの下書き', text: exportText() }); } catch { } }
    else copyOut();
  }

  // ---------- 番号（URL）・保存・履歴 ----------
  const enc1 = b => `${b.y}${String(b.mo).padStart(2, '0')}${String(b.d).padStart(2, '0')}${String(b.h).padStart(2, '0')}${String(b.mi).padStart(2, '0')}${b.c.toString(16)}`;
  const dec1 = s => /^\d{12}[0-9a-f]$/.test(s) ? { y: +s.slice(0, 4), mo: +s.slice(4, 6), d: +s.slice(6, 8), h: +s.slice(8, 10), mi: +s.slice(10, 12), c: parseInt(s[12], 16) } : null;
  const encode = () => `${enc1(st.heroine)}-${enc1(st.partner)}-${enc1(st.neck)}`;
  function decode(s) { const a = s.replace('#', '').split('-').map(dec1); return a.length === 3 && a.every(Boolean) ? a : null; }

  function save() { localStorage.setItem('cg_state', JSON.stringify(st)); }
  function load() { try { return JSON.parse(localStorage.getItem('cg_state')); } catch { return null; } }
  function hist() { try { return JSON.parse(localStorage.getItem('cg_hist')) || []; } catch { return []; } }
  function pushHist() {
    const H = hist();
    H.unshift({ code: encode(), at: Date.now(), fav: false });
    const favs = H.filter(x => x.fav), rest = H.filter(x => !x.fav).slice(0, 20);
    localStorage.setItem('cg_hist', JSON.stringify([...rest, ...favs].sort((a, b) => b.at - a.at)));
  }
  function renderHist() {
    const H = hist();
    $('#hist').innerHTML = H.map((x, i) => {
      const [hb, pb] = decode(x.code) || [];
      if (!hb) return '';
      const h = chartOf(hb), p = chartOf(pb);
      const d = new Date(x.at);
      return `<li class="${x.code === encode() ? 'now' : ''}"><button class="hrow" data-h="${i}"><span>${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}</span><span class="hs">ナソ ${GLYPH[h.pos.sun.sign]}${GLYPH[h.pos.moon.sign]}・相手 ${GLYPH[p.pos.sun.sign]}${GLYPH[p.pos.moon.sign]}</span></button><button class="fav ${x.fav ? 'on' : ''}" data-f="${i}">${x.fav ? '★' : '☆'}</button></li>`;
    }).join('');
  }

  // ---------- ボスに送る（2026-12-13〜）----------
  // My Drive 直下の「キャラシートの注文」フォルダに 注文_時刻.json を置く。
  // PC の 音声作品\_しくみ\chara_order_watch.py が拾って、ボスが白あん用のシートを作り、muse.ai で知らせる
  // ログインとドライブへの出し入れは drive.js（2026-12-12〜 声えらび・進み具合と共通）
  const ORDER_DIR = 'キャラシートの注文';
  const gfetch = (url, opt) => GDrive.gfetch(url, opt);
  async function orderFolder() {
    let id = localStorage.getItem('cg_orderDir');
    if (id) return id;
    const q = encodeURIComponent(`name='${ORDER_DIR}' and mimeType='application/vnd.google-apps.folder' and 'root' in parents and trashed=false`);
    let r = await gfetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)&pageSize=1`);
    id = r.ok ? (await r.json()).files[0]?.id : null;
    if (!id) {
      r = await gfetch('https://www.googleapis.com/drive/v3/files?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: ORDER_DIR, mimeType: 'application/vnd.google-apps.folder' }) });
      if (!r.ok) throw new Error('フォルダを作れない ' + r.status);
      id = (await r.json()).id;
    }
    localStorage.setItem('cg_orderDir', id); return id;
  }
  async function sendBoss() {
    const btn = $('#send');
    if (!confirm('この組み合わせをボスに送るよ。\nボスがシートにして、白あんに知らせるね。')) return;
    btn.disabled = true; const label = btn.textContent; btn.textContent = '送っているところ…';
    try {
      const dir = await orderFolder();
      const name = `注文_${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
      const job = { code: encode(), at: new Date().toISOString(), text: exportText(), wish: wishText() };
      const b = 'cg' + Math.random().toString(36).slice(2);
      const body = `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [dir] })}\r\n` +
                   `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(job)}\r\n--${b}--`;
      const r = await gfetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST',
        headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body });
      if (r.status === 404) localStorage.removeItem('cg_orderDir');
      if (!r.ok) throw new Error('ドライブ ' + r.status);
      const sent = JSON.parse(localStorage.getItem('cg_sent') || '[]'); sent.push(encode()); localStorage.setItem('cg_sent', JSON.stringify(sent.slice(-50)));
      if (wishText()) { wishBox().value = ''; localStorage.removeItem('cg_wish'); }
      toast('ボスに送ったよ。できたらスマホに知らせるね');
    } catch (err) { alert('送れなかった：' + err.message); }
    finally { btn.disabled = false; btn.textContent = label; }
  }

  function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2200); }

  // ---------- 操作 ----------
  document.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'rollAll') { rollAll(); save(); render(); window.scrollTo({ top: 0, behavior: 'smooth' }); toast('回したよ'); }
    else if (b.dataset.roll) { const r = b.dataset.roll; roll(r); if (r === 'neck') st.openNeck = true; pushHist(); save(); render(); document.getElementById('c-' + r).scrollIntoView({ behavior: 'smooth' }); }
    else if (b.dataset.lock) { const r = b.dataset.lock; st.lock[r] = !st.lock[r]; if (r === 'neck') st.openNeck = true; save(); render(); }
    else if (b.id === 'copy') copyOut();
    else if (b.id === 'send') sendBoss();
    else if (b.id === 'share') shareOut();
    else if (b.dataset.h) { const x = hist()[+b.dataset.h], a = decode(x.code); [st.heroine, st.partner, st.neck] = a; save(); render(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
    else if (b.dataset.f) { const H = hist(); H[+b.dataset.f].fav = !H[+b.dataset.f].fav; localStorage.setItem('cg_hist', JSON.stringify(H)); renderHist(); }
  });
  document.addEventListener('toggle', e => { if (e.target.id === 'neckBox') { st.openNeck = e.target.open; save(); } }, true);
  $('#hideStars').addEventListener('change', e => { st.hideStars = e.target.checked; save(); render(); });

  // 起動：URL の番号があればそれを使う
  const fromUrl = location.hash.length > 5 && decode(location.hash);
  if (fromUrl) { [st.heroine, st.partner, st.neck] = fromUrl; save(); }
  render();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
})();
