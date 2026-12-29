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

// ---------------------------------------------------------------------------
// Storage limits
//
// The vault is the last line of defence: it never assumes the browser-side
// importer (skinPack.js) sanitised anything.  Every field persisted here is
// bounded, image MIME types are restricted to the three formats the importer
// actually produces (PNG / JPEG / WebP — never SVG, GIF or remote URLs), and
// image bytes are checked against their declared MIME.
//
// Existing stores are deliberately NOT validated or truncated while loading:
// a store written by an older version must stay readable and deletable.  The
// count / size limits below are enforced only when a new import is written
// (deletes are always allowed so an oversized store can be shrunk).
// ---------------------------------------------------------------------------
const DEFAULT_MAX_STORE_BYTES = 128 * 1024 * 1024; // 128 MiB serialized store JSON
const MAX_STORE_BYTES = (function () {
  const raw = process.env.QWEN_SKIN_VAULT_MAX_STORE_BYTES;
  if (raw === undefined || raw === '') return DEFAULT_MAX_STORE_BYTES;
  const n = Number(raw);
  // Test / constrained-install override.  It can only make the cap stricter;
  // it can never raise it above the 128 MiB default.
  if (!Number.isFinite(n) || n < 1024) return DEFAULT_MAX_STORE_BYTES;
  return Math.min(DEFAULT_MAX_STORE_BYTES, Math.floor(n));
})();
const MAX_SKINS = 64;
const MAX_ASSET_BYTES = 6 * 1024 * 1024; // 6 MiB decoded per image (matches skinPack)
const MAX_ASSET_B64_CHARS = Math.ceil(MAX_ASSET_BYTES / 3) * 4;
const MAX_THEME_BYTES = 34 * 1024 * 1024; // 34 MiB serialized per skin (4 max images + metadata)
const MAX_TOKENS = 256;
const MAX_TOKEN_KEY = 80;
const MAX_TOKEN_VALUE = 1024;
const MAX_MASCOT_LINES = 8;
const MAX_MASCOT_LINE = 200;
const MAX_ACCENT_PRESETS = 12;
const MAX_COLOR_VALUE = 64;
const MAX_PARTICLE_COLORS = 8;
const MAX_PARTICLE_TYPE = 40;
const MAX_PARTICLE_COUNT = 1000;
const MAX_PAGE_ERROR_CHARS = 400;
const THEME_TEXT_LIMITS = Object.freeze({
  name: 120,
  subtitle: 160,
  badge: 80,
  description: 600,
  kicker: 120,
  tagline: 400,
  sourceName: 255,
  importedAt: 40
});
const INTRO_TEXT_LIMITS = Object.freeze({
  style: 40,
  kicker: 120,
  title: 120,
  line: 400,
  subtitle: 160,
  kickerEn: 80,
  titleEn: 60,
  lineEn: 160,
  curtainColor: 40,
  bridge: 20,
  titleAlign: 20
});
const ASSET_FIELDS = Object.freeze(['wallpaperSrc', 'introSrc', 'mascotSrc', 'mascotFullSrc']);
// Lowercase only, matching skinPack.js and the frontend's applyThemeTokens:
// an uppercase key would be accepted here but silently ignored downstream.
const TOKEN_KEY_RE = /^--(?:ty|qw)-[a-z0-9-]+$/;
// Same rule the importer applies to CSS values; repeated here so the vault
// does not depend on the importer.
const FORBIDDEN_CSS_RE = /[;{}<>\\]|\/\*|\burl\s*\(|@import\b|expression\s*\(|javascript\s*:|[\r\n]/i;
const HEX_COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const RGB_COLOR_RE = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*(?:0|1(?:\.0+)?|0?\.\d+))?\s*\)$/i;
// Any Windows drive path, UNC path, URL/file URL, POSIX absolute path, home
// path or ".." traversal in an error message triggers the generic fallback.
const PATH_LEAK_RE = /(?:^|[^A-Za-z0-9])[A-Za-z]:(?:[\\/]|[A-Za-z0-9_.~-])|\\\\[^\\\s]+\\|(?:^|[\s"'`(\[=:：,，「『（）」])\\[^\\\s]+\\|(?:^|[\s"'`(\[=:：,，「『（）」])\/(?:[^\s\/"'`<>]|$)|(?:^|[\s"'`(\[=:：,，「『（）」])~[\\/]|\b[a-z][a-z0-9+.-]*:\/\/|(?:^|[\s"'`(\[=:：,，「『（）」])\/\/[^/\s]+|(?:^|[\s"'`(\[=:：,，「『（）」\\/])\.\.[\\/]/i;
const JSON_CSP = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
const BRIDGE_FRAME_ANCESTORS = 'http://127.0.0.1:* http://localhost:*';
const IMPORT_ERROR_FALLBACK = '皮肤包内容未通过校验，详情见本地皮肤仓库日志';
const DELETE_ERROR_FALLBACK = '删除未完成，详情见本地皮肤仓库日志';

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

function formatByteCap(bytes) {
  if (bytes >= 1024 * 1024) return (Math.round(bytes / (1024 * 1024) * 10) / 10) + ' MB';
  return Math.max(1, Math.round(bytes / 1024)) + ' KB';
}

function saveSkins(nextSkins, options) {
  if (storeError) throw new Error(storeError);
  const payload = JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), skins: nextSkins });
  // Only imports pass enforceStoreCap.  Deletes must still be able to shrink a
  // store that was already over the cap (or written by an older version).
  if (options && options.enforceStoreCap && Buffer.byteLength(payload, 'utf8') > MAX_STORE_BYTES) {
    throw new Error('皮肤仓库已达到大小上限（' + formatByteCap(MAX_STORE_BYTES) +
      '），本次导入未保存，请先删除不需要的皮肤');
  }
  const tmp = STORE + '.tmp-' + process.pid + '-' + crypto.randomBytes(6).toString('hex');
  let fd = -1;
  try {
    fs.mkdirSync(DIR, { recursive: true });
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
    const wrapped = new Error('保存皮肤仓库失败（' + String(err && err.code || '写入错误') + '），本次更改未保存');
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
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': JSON_CSP
  });
  res.end(body);
}

function newNonce() {
  return crypto.randomBytes(18).toString('base64');
}

function writeHtml(res, body, csp) {
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': csp
  });
  res.end(body);
}

function bridgePage(payload, targetOrigin, nonce) {
  let data = JSON.stringify(payload)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  const target = JSON.stringify(targetOrigin || '');
  return '<!doctype html><html><head><meta charset="utf-8"><title>Qwen Code Skin Vault</title>' +
    '<style nonce="' + nonce + '">html,body{font:13px system-ui;padding:16px;color:#333;background:#f6f6f8}</style>' +
    '</head><body>' +
    '<p>Qwen Code Skin Vault — 可以关闭此标签页。</p>' +
    '<script nonce="' + nonce + '">(function(){var p=' + data + ';var t=' + target + ';try{if(t&&window.parent&&window.parent!==window)window.parent.postMessage(p,t);}catch(e){}})();</script>' +
    '</body></html>';
}

function page(res, payload, targetOrigin) {
  const nonce = newNonce();
  const body = bridgePage(payload, targetOrigin, nonce);
  // The bridge must stay embeddable in the Qwen Web Shell's loopback origin.
  // Inline script/style are allowed only through this response's nonce.
  writeHtml(res, body, "default-src 'none'; script-src 'nonce-" + nonce + "'; style-src 'nonce-" + nonce +
    "'; base-uri 'none'; form-action 'none'; frame-ancestors " + BRIDGE_FRAME_ANCESTORS);
}

function rootPage(res) {
  const nonce = newNonce();
  const body = '<!doctype html><html><head><meta charset="utf-8"><title>Qwen Code Skin Vault</title>' +
    '<style nonce="' + nonce + '">body{font:14px system-ui;padding:24px}</style></head><body>' +
    '<h2>Qwen Code Skin Vault</h2>' +
    '<p>本地皮肤仓库正在运行。已保存自定义皮肤：' + skins.length + ' 套。</p></body></html>';
  writeHtml(res, body, "default-src 'none'; style-src 'nonce-" + nonce +
    "'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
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

// ---------------------------------------------------------------------------
// Page-facing error redaction
//
// The full error (stack, filesystem paths, rejected values) goes to vault.log;
// the bridge page only receives a short message.  Any message that looks like
// it carries a filesystem path or URL is replaced with a generic fallback.
// ---------------------------------------------------------------------------
function sanitizePageError(err, fallback) {
  const safeFallback = (typeof fallback === 'string' && fallback) ? fallback : '操作失败，详情见本地皮肤仓库日志';
  let message = '';
  if (typeof err === 'string') message = err;
  else if (err && typeof err.message === 'string') message = err.message;
  else if (err !== undefined && err !== null) {
    try { message = String(err); } catch (e) { message = ''; }
  }
  message = String(message || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!message || PATH_LEAK_RE.test(message)) return safeFallback;
  if (message.length > MAX_PAGE_ERROR_CHARS) message = message.slice(0, MAX_PAGE_ERROR_CHARS - 1) + '…';
  return message;
}

// ---------------------------------------------------------------------------
// Independent theme validation (see the limits block at the top of the file)
// ---------------------------------------------------------------------------
function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isCssColorValue(value) {
  return typeof value === 'string' && value.length <= MAX_COLOR_VALUE &&
    (HEX_COLOR_RE.test(value) || RGB_COLOR_RE.test(value));
}

function imageMimeFromBytes(bytes) {
  if (!bytes || bytes.length < 3) return '';
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
      bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp';
  return '';
}

// Reject nested values that are unreasonable for the small metadata objects
// (intro / defaults / particle) even when they carry unknown keys.
function assertBoundedJson(value, label, limits) {
  let text;
  try { text = JSON.stringify(value); } catch (e) { throw new Error(label + '格式无效'); }
  if (typeof text !== 'string') throw new Error(label + '格式无效');
  if (Buffer.byteLength(text, 'utf8') > limits.maxBytes) {
    throw new Error(label + '超过 ' + Math.round(limits.maxBytes / 1024) + ' KB 上限');
  }
  let nodes = 0;
  (function walk(v, depth) {
    nodes++;
    if (nodes > limits.maxNodes) throw new Error(label + '结构过于复杂');
    if (depth > limits.maxDepth) throw new Error(label + '嵌套层级过深');
    if (typeof v === 'string') {
      if (v.length > limits.maxString) throw new Error(label + '包含过长的文本');
      return;
    }
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) throw new Error(label + '包含无效数字');
      return;
    }
    if (v === null || typeof v === 'boolean' || typeof v === 'undefined') return;
    if (Array.isArray(v)) {
      if (v.length > limits.maxArray) throw new Error(label + '数组过长');
      for (let i = 0; i < v.length; i++) walk(v[i], depth + 1);
      return;
    }
    if (typeof v === 'object') {
      const proto = Object.getPrototypeOf(v);
      if (proto !== Object.prototype && proto !== null) throw new Error(label + '格式无效');
      const keys = Object.keys(v);
      if (keys.length > limits.maxKeys) throw new Error(label + '字段过多');
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (typeof k !== 'string' || k.length > limits.maxKey) throw new Error(label + '包含过长的字段名');
        walk(v[k], depth + 1);
      }
      return;
    }
    throw new Error(label + '包含不支持的数据类型');
  })(value, 0);
}

function validatePoint(point, label, withZoom) {
  if (!isPlainObject(point)) throw new Error('皮肤开场字段 "' + label + '" 格式无效');
  const axes = ['x', 'y'];
  for (let i = 0; i < axes.length; i++) {
    const axis = axes[i];
    const v = point[axis];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1) {
      throw new Error('皮肤开场字段 "' + label + '.' + axis + '" 超出 0–1 范围');
    }
  }
  if (withZoom) {
    const z = point.z;
    if (typeof z !== 'number' || !Number.isFinite(z) || z < 1.4 || z > 4) {
      throw new Error('皮肤开场字段 "' + label + '.z" 超出 1.4–4 范围');
    }
  }
}

function validateIntro(intro) {
  if (!isPlainObject(intro)) throw new Error('皮肤字段 "intro" 必须是对象');
  const textFields = Object.keys(INTRO_TEXT_LIMITS);
  for (let i = 0; i < textFields.length; i++) {
    const field = textFields[i];
    if (intro[field] === undefined) continue;
    if (typeof intro[field] !== 'string') throw new Error('皮肤开场字段 "intro.' + field + '" 必须是字符串');
    if (intro[field].length > INTRO_TEXT_LIMITS[field]) {
      throw new Error('皮肤开场字段 "intro.' + field + '" 超过 ' + INTRO_TEXT_LIMITS[field] + ' 字符上限');
    }
  }
  if (intro.style !== undefined && !/^[A-Za-z0-9_-]{1,40}$/.test(intro.style)) {
    throw new Error('皮肤开场字段 "intro.style" 不合法');
  }
  if (intro.bridge !== undefined && intro.bridge !== 'curtain' && intro.bridge !== 'none') {
    throw new Error('皮肤开场字段 "intro.bridge" 不合法');
  }
  if (intro.titleAlign !== undefined && intro.titleAlign !== 'right') {
    throw new Error('皮肤开场字段 "intro.titleAlign" 不合法');
  }
  if (intro.curtainColor !== undefined && !isCssColorValue(intro.curtainColor)) {
    throw new Error('皮肤开场字段 "intro.curtainColor" 不是受支持的颜色');
  }
  if (intro.focus !== undefined) validatePoint(intro.focus, 'intro.focus', false);
  if (intro.anchor !== undefined) validatePoint(intro.anchor, 'intro.anchor', false);
  if (intro.wallpaperFocus !== undefined) validatePoint(intro.wallpaperFocus, 'intro.wallpaperFocus', false);
  if (intro.crops !== undefined) {
    if (!Array.isArray(intro.crops) || intro.crops.length !== 4) {
      throw new Error('皮肤开场字段 "intro.crops" 必须是 4 个裁切点');
    }
    for (let i = 0; i < intro.crops.length; i++) validatePoint(intro.crops[i], 'intro.crops', true);
  }
  assertBoundedJson(intro, '皮肤开场信息', {
    maxBytes: 16 * 1024, maxDepth: 4, maxKeys: 32, maxArray: 8, maxString: 400, maxKey: 64, maxNodes: 512
  });
}

function validateDefaults(defaults) {
  if (!isPlainObject(defaults)) throw new Error('皮肤字段 "defaults" 必须是对象');
  const ranges = {
    wpOpacity: [0.1, 1],
    wpBlur: [0, 14],
    surfaceOpacity: [0.45, 0.98],
    scrimOpacity: [0, 1],
    wpPosX: [35, 100],
    mascotOpacity: [0.2, 1]
  };
  const rangeKeys = Object.keys(ranges);
  for (let i = 0; i < rangeKeys.length; i++) {
    const field = rangeKeys[i];
    if (defaults[field] === undefined) continue;
    const v = defaults[field];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < ranges[field][0] || v > ranges[field][1]) {
      throw new Error('皮肤字段 "defaults.' + field + '" 超出允许范围');
    }
  }
  const booleans = ['particles', 'clickEffects', 'parallax'];
  for (let i = 0; i < booleans.length; i++) {
    const field = booleans[i];
    if (defaults[field] !== undefined && typeof defaults[field] !== 'boolean') {
      throw new Error('皮肤字段 "defaults.' + field + '" 必须是布尔值');
    }
  }
  if (defaults.radiusStyle !== undefined && ['sharp', 'balanced', 'soft'].indexOf(defaults.radiusStyle) === -1) {
    throw new Error('皮肤字段 "defaults.radiusStyle" 不合法');
  }
  if (defaults.mascotMode !== undefined && ['none', 'chibi', 'fullbody'].indexOf(defaults.mascotMode) === -1) {
    throw new Error('皮肤字段 "defaults.mascotMode" 不合法');
  }
  assertBoundedJson(defaults, '皮肤参数', {
    maxBytes: 8 * 1024, maxDepth: 3, maxKeys: 32, maxArray: 8, maxString: 128, maxKey: 64, maxNodes: 256
  });
}

function validateParticle(particle) {
  if (!isPlainObject(particle)) throw new Error('皮肤字段 "particle" 必须是对象');
  if (particle.type !== undefined) {
    if (typeof particle.type !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(particle.type)) {
      throw new Error('皮肤粒子类型不合法');
    }
  }
  if (particle.colors !== undefined) {
    if (!Array.isArray(particle.colors) || particle.colors.length > MAX_PARTICLE_COLORS) {
      throw new Error('皮肤粒子颜色最多 ' + MAX_PARTICLE_COLORS + ' 个');
    }
    for (let i = 0; i < particle.colors.length; i++) {
      if (!isCssColorValue(particle.colors[i])) throw new Error('皮肤粒子颜色必须是受支持的十六进制或 rgb/rgba 颜色');
    }
  }
  if (particle.count !== undefined) {
    const n = particle.count;
    if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > MAX_PARTICLE_COUNT || Math.floor(n) !== n) {
      throw new Error('皮肤粒子数量不合法');
    }
  }
  assertBoundedJson(particle, '皮肤粒子主题', {
    maxBytes: 4 * 1024, maxDepth: 3, maxKeys: 16, maxArray: 16, maxString: 64, maxKey: 64, maxNodes: 128
  });
}

function validateTokens(tokens) {
  if (!isPlainObject(tokens)) throw new Error('皮肤字段 "tokens" 必须是对象');
  const keys = Object.keys(tokens);
  if (keys.length > MAX_TOKENS) throw new Error('皮肤 Token 数量超过上限（最多 ' + MAX_TOKENS + ' 个）');
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (typeof key !== 'string' || key.length > MAX_TOKEN_KEY || !TOKEN_KEY_RE.test(key)) {
      throw new Error('皮肤 Token 键名不合法或超过 ' + MAX_TOKEN_KEY + ' 字符上限');
    }
    const value = tokens[key];
    if (typeof value !== 'string' || !value.trim()) {
      throw new Error('皮肤 Token "' + key + '" 的值必须为非空字符串');
    }
    if (value.length > MAX_TOKEN_VALUE) {
      throw new Error('皮肤 Token "' + key + '" 的值超过 ' + MAX_TOKEN_VALUE + ' 字符上限');
    }
    if (FORBIDDEN_CSS_RE.test(value)) {
      throw new Error('皮肤 Token "' + key + '" 含禁止的 CSS 字符或外链规则');
    }
  }
}

function validateAccentPresets(presets) {
  if (!Array.isArray(presets) || presets.length > MAX_ACCENT_PRESETS) {
    throw new Error('皮肤强调色预设最多 ' + MAX_ACCENT_PRESETS + ' 个');
  }
  for (let i = 0; i < presets.length; i++) {
    if (!isCssColorValue(presets[i])) throw new Error('皮肤强调色预设必须是受支持的十六进制或 rgb/rgba 颜色');
  }
}

function validateMascotLines(lines) {
  if (!Array.isArray(lines) || lines.length > MAX_MASCOT_LINES) {
    throw new Error('皮肤挂件台词最多 ' + MAX_MASCOT_LINES + ' 条');
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (typeof line !== 'string' || !line.trim() || line.length > MAX_MASCOT_LINE) {
      throw new Error('皮肤挂件台词格式无效或超过 ' + MAX_MASCOT_LINE + ' 字符上限');
    }
  }
}

function validateAssetDataUrl(field, value) {
  const m = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!m) throw new Error('图片素材字段 "' + field + '" 格式无效（仅支持 PNG / JPEG / WebP Data URL）');
  const mime = m[1];
  const b64 = m[2];
  if (b64.length % 4 !== 0 || b64.length > MAX_ASSET_B64_CHARS) {
    throw new Error('图片素材字段 "' + field + '" 超过 ' + (MAX_ASSET_BYTES / (1024 * 1024)) + ' MB 单图上限或编码长度无效');
  }
  const bytes = Buffer.from(b64, 'base64');
  if (bytes.length > MAX_ASSET_BYTES) {
    throw new Error('图片素材字段 "' + field + '" 超过 ' + (MAX_ASSET_BYTES / (1024 * 1024)) + ' MB 单图上限');
  }
  const actual = imageMimeFromBytes(bytes);
  if (!actual) throw new Error('图片素材字段 "' + field + '" 不是有效的 PNG / JPEG / WebP 图片');
  if (actual !== mime) throw new Error('图片素材字段 "' + field + '" 的魔数与声明的 MIME 不一致');
}

function validateTheme(theme) {
  if (!isPlainObject(theme)) throw new Error('皮肤数据格式无效');
  if (typeof theme.id !== 'string' || !/^diy-[a-zA-Z0-9_-]{1,80}$/.test(theme.id)) throw new Error('皮肤 ID 不合法');
  if (theme.custom !== undefined && typeof theme.custom !== 'boolean') throw new Error('皮肤字段 "custom" 必须是布尔值');
  if (theme.isCustom !== undefined && typeof theme.isCustom !== 'boolean') throw new Error('皮肤字段 "isCustom" 必须是布尔值');
  if (theme.ground !== 'light' && theme.ground !== 'dark') throw new Error('皮肤字段 "ground" 不合法');
  const textFields = Object.keys(THEME_TEXT_LIMITS);
  for (let i = 0; i < textFields.length; i++) {
    const field = textFields[i];
    const value = theme[field];
    if (typeof value !== 'string') throw new Error('皮肤字段 "' + field + '" 必须是字符串');
    if (value.length > THEME_TEXT_LIMITS[field]) {
      throw new Error('皮肤字段 "' + field + '" 超过 ' + THEME_TEXT_LIMITS[field] + ' 字符上限');
    }
  }
  if (!theme.name.trim()) throw new Error('皮肤字段 "name" 不能为空');
  if (!isCssColorValue(theme.accent)) throw new Error('皮肤字段 "accent" 不是受支持的颜色');
  validateTokens(theme.tokens);
  validateDefaults(theme.defaults);
  validateIntro(theme.intro);
  validateParticle(theme.particle);
  validateAccentPresets(theme.accentPresets);
  validateMascotLines(theme.mascotLines);
  for (let i = 0; i < ASSET_FIELDS.length; i++) {
    const field = ASSET_FIELDS[i];
    const value = theme[field];
    if (value === undefined || value === '') continue;
    if (typeof value !== 'string') throw new Error('图片素材字段 "' + field + '" 格式无效');
    validateAssetDataUrl(field, value);
  }
  let serialized;
  try { serialized = JSON.stringify(theme); } catch (e) { throw new Error('皮肤数据无法序列化'); }
  if (typeof serialized !== 'string') throw new Error('皮肤数据无法序列化');
  if (Buffer.byteLength(serialized, 'utf8') > MAX_THEME_BYTES) {
    throw new Error('单套皮肤数据超过 ' + (MAX_THEME_BYTES / (1024 * 1024)) + ' MB 上限');
  }
  return theme;
}

async function dataUrl(asset, slot) {
  if (!asset || !asset.blob) return undefined;
  const label = slot || '图片素材';
  const declared = typeof asset.mime === 'string' ? asset.mime.trim().toLowerCase() : '';
  // skinPack only ever produces these three formats (see detectImageMime and
  // IMAGE_EXT_RE in skinPack.js).  GIF is never produced; SVG is rejected.
  if (!/^image\/(?:png|jpeg|webp)$/.test(declared)) {
    throw new Error('图片素材（' + label + '）类型不受支持（仅支持 PNG / JPEG / WebP）');
  }
  if (typeof asset.blob.size === 'number' && asset.blob.size > MAX_ASSET_BYTES) {
    throw new Error('图片素材（' + label + '）超过 ' + (MAX_ASSET_BYTES / (1024 * 1024)) + ' MB 单图上限');
  }
  let bytes;
  try {
    bytes = Buffer.from(await asset.blob.arrayBuffer());
  } catch (e) {
    throw new Error('图片素材（' + label + '）读取失败');
  }
  if (bytes.length > MAX_ASSET_BYTES) {
    throw new Error('图片素材（' + label + '）超过 ' + (MAX_ASSET_BYTES / (1024 * 1024)) + ' MB 单图上限');
  }
  const actual = imageMimeFromBytes(bytes);
  if (!actual) throw new Error('图片素材（' + label + '）不是有效的 PNG / JPEG / WebP 图片');
  if (actual !== declared) throw new Error('图片素材（' + label + '）的魔数与声明的 MIME 不一致');
  return 'data:' + declared + ';base64,' + bytes.toString('base64');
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
  const wall = await dataUrl(firstSlot(['wallpaper']), 'wallpaper');
  const intro = await dataUrl(firstSlot(['introPortrait', 'introImage']), 'intro');
  const mascot = await dataUrl(firstSlot(['mascotChibi']), 'mascotChibi');
  const mascotFull = await dataUrl(firstSlot(['mascotFullbody']), 'mascotFullbody');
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
    let theme;
    try {
      theme = await themeFromPack(result, fileName);
    } finally {
      // The importer creates a preview object URL for the wallpaper; the vault
      // only needs the blob bytes.  Revoke it so repeated or rejected imports
      // cannot pin image data in this long-running process.
      if (result && result.previewWallpaperUrl) {
        try { URL.revokeObjectURL(result.previewWallpaperUrl); } catch (e) { /* best effort */ }
      }
    }
    if (!theme.wallpaperSrc) theme.wallpaperSrc = '';
    // Independent vault-side checks: never rely on the importer alone.
    validateTheme(theme);
    const oldIndex = skins.findIndex(function (t) { return t.id === theme.id; });
    const replaced = oldIndex >= 0;
    if (!replaced && skins.length >= MAX_SKINS) {
      throw new Error('自定义皮肤数量已达上限（最多 ' + MAX_SKINS + ' 套），请先删除不需要的皮肤后再导入');
    }
    // Build the next state, persist it, and only then publish it in memory: a
    // failed write must leave both the store and the loaded skins untouched.
    const next = skins.slice();
    if (replaced) next[oldIndex] = theme; else next.push(theme);
    // enforceStoreCap applies to imports only; deletes must still be able to
    // shrink a store that is already larger than the cap.
    saveSkins(next, { enforceStoreCap: true });
    skins = next;
    log('import ' + theme.id + ' (' + theme.name + ') ' + raw.length + 'B replaced=' + replaced);
    page(res, { ns: NS, type: 'imported', id: theme.id, name: theme.name, replaced: replaced, skins: skins }, targetOrigin);
  } catch (err) {
    log('import error: ' + (err && err.stack || err));
    page(res, { ns: NS, type: 'error', action: 'import', message: sanitizePageError(err, IMPORT_ERROR_FALLBACK) }, targetOrigin);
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
    page(res, { ns: NS, type: 'error', action: 'delete', message: sanitizePageError(err, DELETE_ERROR_FALLBACK) }, targetOrigin);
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
      return rootPage(res);
    }
    json(res, 404, { ok: false, error: 'not found' });
  } catch (err) {
    // One bad request must never take the vault (and the user's DIY skins) down.
    log('request handler error: ' + (err && err.stack || err));
    failRequest(res, 500, 'internal error');
  }
});

if (require.main === module) {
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
}

// Exported for test-vault-auth.cjs (independent validator tests).  Importing
// this file as a module never starts the HTTP server; install.ps1 and the
// tests launch it as the main script.
module.exports = {
  limits: Object.freeze({
    MAX_SKINS: MAX_SKINS,
    MAX_STORE_BYTES: MAX_STORE_BYTES,
    DEFAULT_MAX_STORE_BYTES: DEFAULT_MAX_STORE_BYTES,
    MAX_ASSET_BYTES: MAX_ASSET_BYTES,
    MAX_ASSET_B64_CHARS: MAX_ASSET_B64_CHARS,
    MAX_THEME_BYTES: MAX_THEME_BYTES,
    MAX_TOKENS: MAX_TOKENS,
    MAX_TOKEN_KEY: MAX_TOKEN_KEY,
    MAX_TOKEN_VALUE: MAX_TOKEN_VALUE,
    MAX_MASCOT_LINES: MAX_MASCOT_LINES,
    MAX_MASCOT_LINE: MAX_MASCOT_LINE,
    MAX_ACCENT_PRESETS: MAX_ACCENT_PRESETS,
    MAX_COLOR_VALUE: MAX_COLOR_VALUE,
    MAX_PARTICLE_COLORS: MAX_PARTICLE_COLORS,
    MAX_PARTICLE_TYPE: MAX_PARTICLE_TYPE,
    MAX_PARTICLE_COUNT: MAX_PARTICLE_COUNT,
    MAX_PAGE_ERROR_CHARS: MAX_PAGE_ERROR_CHARS,
    THEME_TEXT_LIMITS: THEME_TEXT_LIMITS,
    INTRO_TEXT_LIMITS: INTRO_TEXT_LIMITS
  }),
  dataUrl: dataUrl,
  themeFromPack: themeFromPack,
  validateTheme: validateTheme,
  validateAssetDataUrl: validateAssetDataUrl,
  sanitizePageError: sanitizePageError
};
