#!/usr/bin/env node
/* Qwen Code Skin Vault — local, persistent home for imported DIY skin packs.
 *
 * Qwen Code Web Shell gets a fresh random localhost port on every launch, so
 * browser storage (localStorage / IndexedDB) is partitioned by origin and
 * cannot keep an imported wallpaper across restarts.  This tiny loopback-only
 * service keeps the normalized skin records on disk and hands them to the
 * page through a sandbox-free hidden iframe (the page CSP allows frame-src
 * http:, while it does not allow connect-src to another port).
 */
'use strict';

const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { URL } = require('node:url');

require(path.join(__dirname, 'skinPack.js'));
const PACK = globalThis.__QWEN_SKIN_PACK__;

const HOST = '127.0.0.1';
const PORT = Number(process.env.QWEN_SKIN_VAULT_PORT || 43177);
const DIR = process.env.QWEN_SKIN_VAULT_DIR || path.join(os.homedir(), '.qwen-code-skin', 'vault');
const STORE = path.join(DIR, 'themes.json');
const LOG = path.join(DIR, 'vault.log');
const NS = 'qwen-code-skin-vault';
const MAX_UPLOAD = 32 * 1024 * 1024;

function log(line) {
  try {
    fs.mkdirSync(DIR, { recursive: true });
    fs.appendFileSync(LOG, new Date().toISOString() + ' ' + line + '\n');
  } catch (e) { /* logging must never break the vault */ }
}

// Every request must present the per-install token.  It lives in a file only
// readable by this user and is copied into the app's same-origin vault-config.js
// by install.ps1.  Cross-origin web pages cannot read it (and without it they
// cannot use the vault endpoints at all).
const TOKEN_FILE = process.env.QWEN_SKIN_VAULT_TOKEN_FILE || path.join(os.homedir(), '.qwen-code-skin', 'vault-token');
let TOKEN = '';
try { TOKEN = fs.readFileSync(TOKEN_FILE, 'utf8').trim(); } catch (e) { /* reported below */ }
if (!/^[0-9a-f]{64}$/.test(TOKEN)) {
  const message = 'Qwen Code Skin Vault: missing or invalid token file: ' + TOKEN_FILE;
  log(message);
  console.error(message);
  process.exit(1);
}
const TOKEN_BUF = Buffer.from(TOKEN, 'utf8');
const EXPECTED_HOST = HOST + ':' + PORT;

function tokenOk(url) {
  const got = Buffer.from(String(url.searchParams.get('token') || ''), 'utf8');
  return got.length === TOKEN_BUF.length && crypto.timingSafeEqual(got, TOKEN_BUF);
}

function loopbackOrigin(raw) {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'http:') return null;
    if (u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') return null;
    if (!u.port) return null;
    return u.origin;
  } catch (e) { return null; }
}

function authorize(req, url) {
  // Host check blocks DNS rebinding and requests addressed to another name.
  if (String(req.headers.host || '').toLowerCase() !== EXPECTED_HOST) return null;

  const rawOrigin = String(req.headers.origin || '');
  // Chromium serialises `Origin: null` on cross-origin form POSTs when the
  // document has Referrer-Policy: no-referrer (Qwen Code Web Shell sends it).
  // Treat that like an absent Origin: the per-install token, Host check and
  // the loopback `origin` query parameter below still gate the request.
  const origin = rawOrigin === 'null' ? '' : rawOrigin;
  const referer = String(req.headers.referer || '');
  const claimedOrigin = String(url.searchParams.get('origin') || '');
  // Browsers attach Origin and/or Referer to the app's iframe navigation and
  // form POST.  If present they must be an ephemeral localhost Web Shell origin.
  // Non-browser callers (installer health check) send neither; they still need
  // the token below.
  if ((origin && !loopbackOrigin(origin)) || (referer && !loopbackOrigin(referer))) return null;
  if (!tokenOk(url)) return null;
  if (!origin && !referer && claimedOrigin && !loopbackOrigin(claimedOrigin)) return null;
  // Some WebView requests carry neither Origin nor Referer.  In that case the
  // authenticated page names its own loopback origin in the query string; it is
  // validated here so postMessage still never needs a wildcard target.
  const targetOrigin = loopbackOrigin(origin || referer) || loopbackOrigin(claimedOrigin);
  return { targetOrigin: targetOrigin };
}

// Qwen Code merges the UI language `general.language` across scopes:
// system settings > workspace .qwen/settings.json > user
// ~/.qwen/settings.json > default "auto".  Qwen Code Desktop's settings UI
// writes the choice into the *workspace* file, so reading only the user file
// misses it.  The active workspace is recorded in
// %APPDATA%/com.alibaba.qwen-code/desktop-state.json ("workspace").
// Read on every /boot so a language change is picked up without reinstalling.
function readLangSetting(filePath) {
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    try {
      const s = JSON.parse(raw);
      const lang = s && s.general && s.general.language;
      if (typeof lang === 'string') return lang;
      return null;
    } catch (e) { /* JSONC with comments — fall back to a narrow scan */ }
    const m = raw.match(/"general"\s*:\s*\{[^{}]*"language"\s*:\s*"([^"]*)"/);
    return m ? m[1] : null;
  } catch (e) { return null; }
}

function desktopWorkspacePath() {
  try {
    const appData = process.env.APPDATA || '';
    if (appData) {
      const state = JSON.parse(fs.readFileSync(path.join(appData, 'com.alibaba.qwen-code', 'desktop-state.json'), 'utf8'));
      if (state && typeof state.workspace === 'string' && state.workspace.trim()) return state.workspace;
    }
  } catch (e) { /* fall back to the default workspace below */ }
  return path.join(os.homedir(), 'Documents', 'Qwen');
}

function readDesktopLang() {
  const systemSettings = process.env.QWEN_CODE_SYSTEM_SETTINGS_PATH ||
    path.join(process.env.ProgramData || 'C:\\ProgramData', 'qwen-code', 'settings.json');
  const sources = [
    systemSettings,
    path.join(desktopWorkspacePath(), '.qwen', 'settings.json'),
    path.join(os.homedir(), '.qwen', 'settings.json')
  ];
  for (const file of sources) {
    const raw = readLangSetting(file);
    if (raw === null) continue;
    const value = String(raw).trim();
    // This scope explicitly set a language (including "auto"), so it wins;
    // "auto"/empty means no explicit UI language -> caller falls back to OS.
    if (!value || /^auto$/i.test(value)) return '';
    return /^[A-Za-z0-9_-]{1,20}$/.test(value) ? value : '';
  }
  return '';
}

// ---------------------------------------------------------------------------
// Persistent store
//
// Writes are atomic: the full payload goes to a temp file in the same
// directory, is fsynced, then renamed over themes.json.  A crash, power loss or
// full disk therefore leaves either the old store or the new one, never half a
// JSON document.
//
// A store that cannot be parsed is never silently treated as empty and then
// overwritten.  It is renamed to themes.json.corrupt-<timestamp> so its bytes
// stay recoverable.  If even that rename fails — or the file cannot be read at
// all — all writes are locked until someone repairs the directory, and /ping
// reports the lock reason.
// ---------------------------------------------------------------------------
let storeError = '';

function storeTimestamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function quarantineStore(reason) {
  const base = STORE + '.corrupt-' + storeTimestamp();
  let target = base;
  for (let i = 2; i < 1000 && fs.existsSync(target); i++) target = base + '-' + i;
  try {
    fs.renameSync(STORE, target);
    log('corrupt store quarantined as ' + path.basename(target) + ' (' + reason + ')');
    return path.basename(target);
  } catch (e) {
    storeError = '皮肤仓库文件已损坏且无法隔离（' + reason + '；' + String(e && e.code || '重命名失败') + '），已停止写入以保护原文件';
    log('corrupt store quarantine failed: ' + (e && e.stack || e));
    return null;
  }
}

function loadSkins() {
  let raw;
  try {
    raw = fs.readFileSync(STORE, 'utf8');
  } catch (e) {
    if (e && e.code === 'ENOENT') return [];  // first run: no store yet
    storeError = '皮肤仓库文件无法读取（' + String(e && e.code || '读取失败') + '），已停止写入以保护原文件';
    log('store read error: ' + (e && e.stack || e));
    return [];
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    quarantineStore('JSON 解析失败');
    return [];
  }
  const list = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.skins) ? parsed.skins : null);
  if (!list) {
    quarantineStore('顶层结构不符合预期');
    return [];
  }
  return list.filter(function (t) { return t && typeof t.id === 'string' && t.id.indexOf('diy-') === 0; });
}

let skins = loadSkins();

function saveSkins(nextSkins) {
  if (storeError) throw new Error(storeError);
  fs.mkdirSync(DIR, { recursive: true });
  const payload = JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), skins: nextSkins });
  const tmp = STORE + '.tmp-' + process.pid + '-' + crypto.randomBytes(6).toString('hex');
  let fd = -1;
  try {
    fd = fs.openSync(tmp, 'wx', 0o600);
    fs.writeFileSync(fd, payload, 'utf8');
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = -1;
    fs.renameSync(tmp, STORE);
    // Make the rename durable where the platform can fsync a directory handle.
    try {
      const dfd = fs.openSync(DIR, 'r');
      try { fs.fsyncSync(dfd); } finally { fs.closeSync(dfd); }
    } catch (e) { /* best effort; Windows cannot fsync a directory */ }
  } catch (err) {
    if (fd !== -1) { try { fs.closeSync(fd); } catch (e) { /* ignore */ } }
    try { fs.unlinkSync(tmp); } catch (e) { /* ignore */ }
    log('store write error: ' + (err && err.stack || err));
    // Keep the page-facing message free of absolute paths; the log has details.
    const wrapped = new Error('保存皮肤仓库失败（' + String(err && (err.code || err.message) || '写入错误') + '），本次更改未保存');
    wrapped.cause = err;
    throw wrapped;
  }
}

function json(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(body);
}

function bridgePage(payload, targetOrigin) {
  let data = JSON.stringify(payload)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  const target = JSON.stringify(targetOrigin || '');
  return '<!doctype html><html><head><meta charset="utf-8"><title>Qwen Code Skin Vault</title></head>' +
    '<body style="font:13px system-ui;padding:16px;color:#333;background:#f6f6f8">' +
    '<p>Qwen Code Skin Vault — 可以关闭此标签页。</p>' +
    '<script>(function(){var p=' + data + ';var t=' + target + ';try{if(t&&window.parent&&window.parent!==window)window.parent.postMessage(p,t);}catch(e){}})();</script>' +
    '</body></html>';
}

function page(res, payload, targetOrigin) {
  const body = bridgePage(payload, targetOrigin);
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(body);
}

function readBody(req, limit) {
  return new Promise(function (resolve, reject) {
    let size = 0;
    const chunks = [];
    req.on('data', function (chunk) {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('文件太大：单次导入上限约 32 MB（原始包请小于 18 MB）'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', function () { resolve(Buffer.concat(chunks)); });
    req.on('error', reject);
  });
}

async function dataUrl(asset) {
  if (!asset || !asset.blob) return undefined;
  if (!/^image\/(png|jpeg|webp|gif|svg\+xml)$/i.test(String(asset.mime || ''))) return undefined;
  const ab = await asset.blob.arrayBuffer();
  return 'data:' + asset.mime + ';base64,' + Buffer.from(ab).toString('base64');
}

async function themeFromPack(result, fileName) {
  const m = result.manifest || {};
  const assets = result.bundledAssets || [];
  function firstSlot(names) {
    for (let n = 0; n < names.length; n++) {
      for (let i = 0; i < assets.length; i++) {
        if ((assets[i].slots || []).indexOf(names[n]) !== -1) return assets[i];
      }
    }
    return null;
  }
  const wall = await dataUrl(firstSlot(['wallpaper']));
  const intro = await dataUrl(firstSlot(['introPortrait', 'introImage']));
  const mascot = await dataUrl(firstSlot(['mascotChibi']));
  const mascotFull = await dataUrl(firstSlot(['mascotFullbody']));
  const swatch = result.swatch || {};
  const introInfo = m.intro || {};
  const baseId = String(m.id || 'custom').replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 48) || 'custom';
  const theme = {
    id: 'diy-' + baseId,
    custom: true,
    isCustom: true,
    name: m.name || '自定义皮肤',
    subtitle: m.subtitle || 'DIY 皮肤包',
    badge: m.badge ? ('DIY · ' + m.badge) : 'DIY 导入',
    ground: m.baseGround === 'light' ? 'light' : 'dark',
    description: m.description || '',
    accent: swatch.accent || (m.accentPresets && m.accentPresets[0]) || '#e5b969',
    kicker: introInfo.kicker || ('DIY · ' + (m.name || '自定义皮肤')),
    tagline: introInfo.line || m.description || m.subtitle || '',
    tokens: m.tokens || {},
    defaults: m.defaults || {},
    intro: introInfo,
    particle: m.particleTheme || {},
    accentPresets: m.accentPresets || [],
    mascotLines: m.mascotLines || [],
    sourceName: fileName || '',
    importedAt: new Date().toISOString()
  };
  if (wall) theme.wallpaperSrc = wall;
  if (intro) theme.introSrc = intro;
  if (mascot) theme.mascotSrc = mascot;
  if (mascotFull) theme.mascotFullSrc = mascotFull;
  return theme;
}

function decodeBase64Payload(buf) {
  let text = buf.toString('utf8');
  if (text.indexOf('payload=') === 0) text = text.slice(8);
  text = text.replace(/\s+/g, '');
  if (!text) throw new Error('没有收到文件内容');
  return Buffer.from(text, 'base64');
}

async function handleImport(req, res, url, targetOrigin) {
  try {
    let fileName = 'custom.qwskin.zip';
    try { fileName = decodeURIComponent(url.searchParams.get('name') || fileName); } catch (e) { /* keep default */ }
    const body = await readBody(req, MAX_UPLOAD);
    const raw = decodeBase64Payload(body);
    if (raw.length < 4) throw new Error('导入文件为空');
    const result = await PACK.inspectSkinPack(new Uint8Array(raw), fileName);
    const theme = await themeFromPack(result, fileName);
    if (!theme.wallpaperSrc) theme.wallpaperSrc = '';
    const oldIndex = skins.findIndex(function (t) { return t.id === theme.id; });
    const replaced = oldIndex >= 0;
    // Build the next state, persist it, and only then publish it in memory: a
    // failed write must leave both the store and the loaded skins untouched.
    const next = skins.slice();
    if (replaced) next[oldIndex] = theme; else next.push(theme);
    saveSkins(next);
    skins = next;
    log('import ' + theme.id + ' (' + theme.name + ') ' + raw.length + 'B replaced=' + replaced);
    page(res, { ns: NS, type: 'imported', id: theme.id, name: theme.name, replaced: replaced, skins: skins }, targetOrigin);
  } catch (err) {
    log('import error: ' + (err && err.stack || err));
    page(res, { ns: NS, type: 'error', action: 'import', message: String(err && err.message || err) }, targetOrigin);
  }
}

async function handleDelete(req, res, url, targetOrigin) {
  try {
    // Drain (and bound) the form body so keep-alive connections stay clean.
    await readBody(req, 64 * 1024);
    const id = String(url.searchParams.get('id') || '');
    if (!/^diy-[a-zA-Z0-9_-]{1,80}$/.test(id)) throw new Error('无效的自定义皮肤 ID');
    const idx = skins.findIndex(function (t) { return t.id === id; });
    if (idx < 0) throw new Error('未找到该自定义皮肤');
    const removed = skins[idx];
    // Same write-first rule as import: do not drop the skin from memory until
    // the remaining list is safely on disk.
    const next = skins.filter(function (_, i) { return i !== idx; });
    saveSkins(next);
    skins = next;
    log('delete ' + id + ' (' + (removed && removed.name || '') + ')');
    page(res, { ns: NS, type: 'deleted', id: id, name: removed && removed.name || '', skins: skins }, targetOrigin);
  } catch (err) {
    log('delete error: ' + (err && err.stack || err));
    page(res, { ns: NS, type: 'error', action: 'delete', message: String(err && err.message || err) }, targetOrigin);
  }
}

// The request target must be an origin-form path: a single leading '/', no
// backslash and no control characters.  This rejects protocol-relative forms
// such as "//[" that make `new URL()` throw (previously before authorize()
// ran, killing the whole process) as well as absolute-form targets.
function parseRequestUrl(req) {
  const raw = req && req.url;
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 8192) return null;
  if (raw.charAt(0) !== '/' || raw.charAt(1) === '/') return null;
  if (/[\\\s\u0000-\u001f\u007f]/.test(raw)) return null;
  try { return new URL(raw, 'http://' + HOST + ':' + PORT); } catch (e) { return null; }
}

function failRequest(res, status, error) {
  try {
    if (!res.headersSent) return json(res, status, { ok: false, error: error });
    if (!res.writableEnded) res.end();
  } catch (e) {
    try { res.destroy(); } catch (e2) { /* the socket is already gone */ }
  }
}

function asyncFailure(action, res) {
  return function (err) {
    log(action + ' handler failure: ' + (err && err.stack || err));
    failRequest(res, 500, 'internal error');
  };
}

const server = http.createServer(function (req, res) {
  try {
    const url = parseRequestUrl(req);
    if (!url) {
      log('rejected malformed request target');
      return json(res, 400, { ok: false, error: 'bad request' });
    }
    const access = authorize(req, url);
    if (!access) {
      return json(res, 403, { ok: false, error: 'forbidden' });
    }
    if (req.method === 'GET' && url.pathname === '/ping') {
      const pong = { ok: true, ns: NS, count: skins.length, port: PORT, auth: true };
      // Present only after a store failure locked writes; the healthy response
      // format is unchanged.
      if (storeError) { pong.locked = true; pong.storeError = storeError; }
      return json(res, 200, pong);
    }
    if (req.method === 'GET' && url.pathname === '/boot') {
      return page(res, { ns: NS, type: 'boot', skins: skins, deskLang: readDesktopLang() }, access.targetOrigin);
    }
    if (req.method === 'POST' && url.pathname === '/import') {
      handleImport(req, res, url, access.targetOrigin).catch(asyncFailure('import', res));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/delete') {
      handleDelete(req, res, url, access.targetOrigin).catch(asyncFailure('delete', res));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/') {
      const body = '<!doctype html><meta charset="utf-8"><title>Qwen Code Skin Vault</title>' +
        '<body style="font:14px system-ui;padding:24px"><h2>Qwen Code Skin Vault</h2>' +
        '<p>本地皮肤仓库正在运行。已保存自定义皮肤：' + skins.length + ' 套。</p></body>';
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(body);
    }
    json(res, 404, { ok: false, error: 'not found' });
  } catch (err) {
    // One bad request must never take the vault (and the user's DIY skins) down.
    log('request handler error: ' + (err && err.stack || err));
    failRequest(res, 500, 'internal error');
  }
});

server.on('error', function (err) {
  if (err && err.code === 'EADDRINUSE') {
    // Never probe the port occupant: whatever claimed the port first could be
    // a local squatter, and a token-bearing request would hand it the token.
    // Refuse to start and make the failure visible through the exit code.
    const message = 'Qwen Code Skin Vault: port ' + PORT + ' is already in use; refusing to start a second instance';
    log(message);
    console.error(message);
    process.exit(1);
  }
  log('server error: ' + (err && err.stack || err));
  const message = 'Qwen Code Skin Vault: server error: ' + String(err && err.message || err);
  console.error(message);
  process.exit(1);
});

server.listen(PORT, HOST, function () {
  log('vault listening on http://' + HOST + ':' + PORT + ' store=' + STORE + ' skins=' + skins.length);
});
