// Google ドライブとのやりとり（2026-12-12 ボス。ガチャ・声えらび・進み具合で共通）
// 読む：drive.readonly（PC が置いた えらび帳.json・mp3・進み具合.json）
// 書く：drive.file（アプリが作ったフォルダ「キャラシートの注文」「声のえらび帳の返事」にだけ）
window.GDrive = (function () {
  const CLIENT_ID = '353261537596-9iuvv9soapdubbgingmc5fv9bqfu59tp.apps.googleusercontent.com';
  const SCOPE = 'https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.file';
  const API = 'https://www.googleapis.com/drive/v3/';
  const ROOT = '音声作品(個人で楽しむ用)';
  let tokenClient = null;

  const ls = {
    get: (k, d = null) => { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } },
  };
  // 前のログイン（drive.file だけ）は使えないので、範囲が広がった印 scope2 が無ければログインし直し
  const saved = () => (ls.get('cg_scope2') && Date.now() < ls.get('cg_tokenExp', 0)) ? ls.get('cg_token') : null;

  function loadGsi() {
    return new Promise((ok, ng) => {
      if (window.google?.accounts?.oauth2) return ok();
      const sc = document.createElement('script'); sc.src = 'https://accounts.google.com/gsi/client';
      sc.onload = ok; sc.onerror = () => ng(new Error('Google につながらない')); document.head.appendChild(sc);
    });
  }
  // ボタンを押したときだけ呼ぶ（窓が開くので）
  // 2026-12-18 ログインを長持ちに：
  //  ・前のアカウントを login_hint で伝え、アカウント選びと同意の画面を出さない（Google にログイン中なら窓が一瞬で閉じる）
  //  ・同意画面（consent）は最初の一回だけ。範囲が足りないときだけ出す
  //  ・鍵（1時間で切れる Google の決まり）が切れそうなら、画面をさわったときに裏で取り直す（10分に1回まで）
  let pending = null;
  async function login(quiet) {
    const t = saved(); if (t && !quiet) return t;
    if (pending) return pending;
    await loadGsi();
    pending = new Promise((ok, ng) => {
      const email = ls.get('cg_email');
      tokenClient = google.accounts.oauth2.initTokenClient({
        client_id: CLIENT_ID, scope: SCOPE,
        ...(email ? { login_hint: email, hint: email } : {}),
        callback: r => {
          if (!r.access_token) return ng(new Error('ログインできなかった'));
          const fresh = !saved();
          ls.set('cg_token', r.access_token); ls.set('cg_tokenExp', Date.now() + (r.expires_in - 60) * 1000); ls.set('cg_scope2', true);
          if (!email) rememberEmail(r.access_token);
          if (fresh) document.dispatchEvent(new Event('gdrive-login'));
          ok(r.access_token);
        },
        error_callback: () => ng(new Error('ログインの窓が閉じられた')),
      });
      tokenClient.requestAccessToken({ prompt: ls.get('cg_scope2') ? (quiet ? 'none' : '') : 'consent' });
    }).finally(() => { pending = null; });
    return pending;
  }
  // 次のログインで同じアカウントをすぐ選べるよう、メールだけ覚えておく（ドライブの範囲で読める）
  async function rememberEmail(t) {
    try { const r = await fetch(API + 'about?fields=user(emailAddress)', { headers: { Authorization: 'Bearer ' + t } }); const d = await r.json(); if (d.user?.emailAddress) ls.set('cg_email', d.user.emailAddress); } catch { }
  }
  // 鍵の残りが15分を切ったら、次にタップしたとき裏で取り直す（ポップアップはタップの中でしか開けないので）
  let lastQuiet = 0;
  document.addEventListener('click', () => {
    if (!ls.get('cg_scope2') || !ls.get('cg_email')) return;
    const left = ls.get('cg_tokenExp', 0) - Date.now();
    if (left > 15 * 60000 || left < 0 || Date.now() - lastQuiet < 10 * 60000) return;
    lastQuiet = Date.now(); login(true).catch(() => { });
  }, true);
  // 前にログインしたことがあるか（帯の文言用）
  const known = () => !!ls.get('cg_scope2');
  function forget() { ls.set('cg_tokenExp', 0); }

  async function gfetch(url, opt = {}) {
    const t = saved() || await login();
    const r = await fetch(url.startsWith('http') ? url : API + url, { ...opt, headers: { ...(opt.headers || {}), Authorization: 'Bearer ' + t } });
    if (r.status === 401) forget();
    return r;
  }
  async function json(url) { const r = await gfetch(url); if (!r.ok) throw new Error('ドライブ ' + r.status); return r.json(); }
  const q = s => encodeURIComponent(s);
  const nameQ = s => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

  // フォルダの中を名前→id で（ページをまたいで全部）
  async function list(parent, extra = '') {
    const out = []; let page = '';
    do {
      const d = await json(`files?q=${q(`'${parent}' in parents and trashed=false${extra}`)}&fields=nextPageToken,files(id,name,mimeType,modifiedTime)&pageSize=1000${page ? '&pageToken=' + page : ''}`);
      out.push(...d.files); page = d.nextPageToken || '';
    } while (page);
    return out;
  }
  async function child(parent, name) {
    const d = await json(`files?q=${q(`'${parent}' in parents and name='${nameQ(name)}' and trashed=false`)}&fields=files(id,name,modifiedTime)&pageSize=1`);
    return d.files[0] || null;
  }
  let rootId = ls.get('cg_rootId');
  async function root() {
    if (rootId) return rootId;
    const d = await json(`files?q=${q(`name='${nameQ(ROOT)}' and mimeType='application/vnd.google-apps.folder' and trashed=false`)}&fields=files(id)&pageSize=1`);
    if (!d.files[0]) throw new Error(`ドライブに「${ROOT}」が見つからない`);
    rootId = d.files[0].id; ls.set('cg_rootId', rootId); return rootId;
  }
  // 音声作品フォルダからの道のり（"_声のえらび帳/えらび帳.json" など）でファイルを探す
  async function byPath(path) {
    let id = await root(), f = null;
    for (const part of path.split('/')) { f = await child(id, part); if (!f) return null; id = f.id; }
    return f;
  }
  async function media(id, as = 'json') {
    const r = await gfetch(`files/${id}?alt=media`);
    if (!r.ok) throw new Error('ドライブ ' + r.status);
    return as === 'json' ? r.json() : as === 'text' ? r.text() : r.blob();
  }

  // アプリが作るフォルダ（My Drive 直下）。PC からは作らない：drive.file はアプリが作ったものにしか書けないため
  async function myFolder(name, key) {
    let id = ls.get(key);
    if (id) return id;
    const d = await json(`files?q=${q(`name='${nameQ(name)}' and mimeType='application/vnd.google-apps.folder' and 'root' in parents and trashed=false`)}&fields=files(id)&pageSize=1`);
    id = d.files[0]?.id;
    if (!id) {
      const r = await gfetch('files?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder' }) });
      if (!r.ok) throw new Error('フォルダを作れない ' + r.status);
      id = (await r.json()).id;
    }
    ls.set(key, id); return id;
  }
  async function upload(folder, name, body, type = 'application/json; charset=UTF-8') {
    const b = 'cg' + Math.random().toString(36).slice(2);
    const head = `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [folder] })}\r\n--${b}\r\nContent-Type: ${type}\r\n\r\n`;
    const blob = new Blob([head, body, `\r\n--${b}--`]);
    const r = await gfetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST',
      headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body: blob });
    if (!r.ok) throw new Error('ドライブ ' + r.status);
    return (await r.json()).id;
  }

  // アプリが作ったファイルの中身を置きかえる（聞いてチェックの付箋の控え）
  async function update(id, body, type = 'application/json; charset=UTF-8') {
    const r = await gfetch(`https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=media&fields=id`, { method: 'PATCH', headers: { 'Content-Type': type }, body });
    if (!r.ok) throw new Error('ドライブ ' + r.status);
    return id;
  }

  return { login, saved, known, forget, gfetch, json, list, child, byPath, root, media, myFolder, upload, update, ls };
})();
