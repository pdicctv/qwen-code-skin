#!/usr/bin/env node
/* Starts skin-vault.cjs on a random loopback port with isolated temp storage
 * and verifies token / Host / Origin / Referer checks, the authenticated
 * POST /delete round trip, and that the old state-changing GET /delete stays
 * 404.  Additional isolated instances cover malformed request targets (must be
 * 400 without killing the service), token-file validation, EADDRINUSE exiting
 * nonzero without probing the port occupant, corrupt-store quarantine, a
 * locked store that refuses writes, and write-failure memory consistency.
 * Security-hardening coverage: response CSP / Referrer-Policy / nonce headers,
 * bridge nonce + JSON escaping, SVG/GIF/magic-byte rejection, per-theme and
 * total-store size limits (including deleting from an oversized store), the
 * preserved `replaced` flag, and page-facing error-path redaction.  Vault
 * internals are also required in-process (never listening) for validator tests
 * with isolated temp env vars; no real vault data or token is touched.
 * Every instance gets its own temp store, token file and random loopback port;
 * the real vault, its token and its store are never read, written or killed.
 * No network access beyond 127.0.0.1. */
'use strict';

const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const TOKEN = crypto.randomBytes(32).toString('hex');
const WRONG_TOKEN = crypto.randomBytes(32).toString('hex');
const GOOD_ORIGIN = 'http://127.0.0.1:65000';

function sleep(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }
function freePort() {
  return new Promise(function (resolve, reject) {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', function () {
      const port = s.address().port;
      s.close(function () { resolve(port); });
    });
  });
}

function rawRequest(port, requestText) {
  return new Promise(function (resolve, reject) {
    const socket = net.connect({ host: '127.0.0.1', port: port });
    const chunks = [];
    let settled = false;
    function finish(err) {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (err) reject(err); else resolve(Buffer.concat(chunks).toString('latin1'));
    }
    socket.setTimeout(5000, function () { finish(new Error('raw request timeout')); });
    socket.on('connect', function () { socket.write(requestText); });
    socket.on('data', function (chunk) { chunks.push(chunk); });
    socket.on('end', function () { finish(null); });
    socket.on('close', function () { finish(null); });
    socket.on('error', function (err) { finish(err); });
  });
}

function rawStatus(raw) {
  const m = /^HTTP\/1\.[01] (\d{3})/.exec(raw);
  return m ? Number(m[1]) : 0;
}

function waitExit(child, timeoutMs) {
  return new Promise(function (resolve) {
    if (child.exitCode !== null || child.signalCode !== null) return resolve(child.exitCode);
    let timer = null;
    child.once('exit', function (code) { if (timer) clearTimeout(timer); resolve(code); });
    timer = setTimeout(function () { resolve(null); }, timeoutMs || 8000);
  });
}

async function stopVault(handle) {
  if (!handle || !handle.child || handle.stopped) return;
  handle.stopped = true;
  const child = handle.child;
  if (child.exitCode !== null || child.signalCode !== null) return;
  child.kill();
  await Promise.race([new Promise(function (resolve) { child.once('exit', resolve); }), sleep(3000)]);
}

async function makeVaultEnv(tmp, name) {
  const root = path.join(tmp, name);
  const dir = path.join(root, 'vault');
  const tokenFile = path.join(root, 'vault-token');
  const homeDir = path.join(root, 'home');
  const appDataDir = path.join(root, 'appdata');
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(homeDir, { recursive: true });
  fs.mkdirSync(appDataDir, { recursive: true });
  const token = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(tokenFile, token, 'utf8');
  let port = await freePort();
  while (port === 43177) port = await freePort();  // never the real vault's fixed port
  return {
    root: root, dir: dir, tokenFile: tokenFile, token: token, port: port,
    homeDir: homeDir, appDataDir: appDataDir,
    systemSettingsPath: path.join(root, 'system-settings.json')
  };
}

function startVault(env, extraEnv) {
  const handle = { child: null, port: env.port, token: env.token, dir: env.dir, stderr: '', stdout: '', stopped: false };
  handle.child = spawn(process.execPath, [path.join(__dirname, 'skin-vault.cjs')], {
    env: Object.assign({}, process.env, {
      QWEN_SKIN_VAULT_PORT: String(env.port),
      QWEN_SKIN_VAULT_DIR: env.dir,
      QWEN_SKIN_VAULT_TOKEN_FILE: env.tokenFile,
      USERPROFILE: env.homeDir,
      HOME: env.homeDir,
      APPDATA: env.appDataDir,
      QWEN_CODE_SYSTEM_SETTINGS_PATH: env.systemSettingsPath
    }, extraEnv || {}),
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  });
  handle.child.stderr.on('data', function (chunk) { handle.stderr += chunk.toString('utf8'); });
  handle.child.stdout.on('data', function (chunk) { handle.stdout += chunk.toString('utf8'); });
  handle.child.on('error', function (err) { handle.stderr += 'spawn error: ' + err.message; });
  return handle;
}

async function waitReady(handle) {
  for (let i = 0; i < 80; i++) {
    if (handle.child.exitCode !== null || handle.child.signalCode !== null) {
      throw new Error('vault exited early (code ' + handle.child.exitCode + '): ' + handle.stderr);
    }
    try {
      const ping = await request(handle.port, { path: '/ping?token=' + handle.token });
      if (ping.status === 200) return JSON.parse(ping.body);
    } catch (e) { /* not listening yet */ }
    await sleep(100);
  }
  throw new Error('vault did not become ready: ' + handle.stderr);
}

function pingBody(port, token) {
  return request(port, { path: '/ping?token=' + token }).then(function (r) { return JSON.parse(r.body); });
}

function bootBody(port, token) {
  return request(port, { path: '/boot?token=' + token, headers: { Origin: GOOD_ORIGIN } }).then(function (r) { return r.body; });
}

function tempFilesIn(dir) {
  return fs.readdirSync(dir).filter(function (name) { return name.indexOf('themes.json.tmp-') === 0; });
}

function importManifest(env, id, name) {
  const manifest = JSON.stringify({
    schemaVersion: 1,
    id: id,
    name: name,
    baseGround: 'dark',
    tokens: {
      '--ty-theme-primary': '#ffcc66',
      '--ty-background-base': '#101010',
      '--ty-background-card': '#181818',
      '--ty-text-primary': '#ffffff',
      '--ty-text-secondary': '#dddddd'
    },
    defaults: { surfaceOpacity: 0.8, wpOpacity: 0.9, radiusStyle: 'sharp', particles: false }
  });
  return request(env.port, {
    method: 'POST',
    path: '/import?name=' + encodeURIComponent(id + '.json') + '&token=' + env.token + '&origin=' + encodeURIComponent(GOOD_ORIGIN),
    headers: { Origin: 'null', 'Content-Type': 'text/plain' },
    body: 'payload=' + Buffer.from(manifest, 'utf8').toString('base64')
  });
}

function request(port, options) {
  const opt = options || {};
  return new Promise(function (resolve, reject) {
    const headers = Object.assign({ Host: '127.0.0.1:' + port, Connection: 'close' }, opt.headers || {});
    const body = opt.body;
    if (body !== undefined) headers['Content-Length'] = Buffer.byteLength(body);
    const req = http.request({
      host: '127.0.0.1', port: port, path: opt.path || '/', method: opt.method || 'GET', headers: headers
    }, function (res) {
      const chunks = [];
      res.on('data', function (chunk) { chunks.push(chunk); });
      res.on('end', function () {
        resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') });
      });
    });
    req.setTimeout(4000, function () { req.destroy(new Error('request timeout')); });
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

function expect(name, condition, detail) {
  if (!condition) throw new Error(name + (detail ? ': ' + detail : ''));
  console.log('  OK  ' + name);
}

function expectThrow(name, fn, needle) {
  let err = null;
  try { fn(); } catch (e) { err = e; }
  expect(name, !!err && (!needle || String(err && err.message).includes(needle)),
    err ? 'message ' + String(err && err.message).slice(0, 180) : 'did not reject');
  return err;
}

async function expectReject(name, fn, needle) {
  let err = null;
  try { await fn(); } catch (e) { err = e; }
  expect(name, !!err && (!needle || String(err && err.message).includes(needle)),
    err ? 'message ' + String(err && err.message).slice(0, 180) : 'did not reject');
  return err;
}

function blobOf(bytes, type) {
  return new Blob([bytes], { type: type });
}

function manifestFor(id, name, mutate) {
  const manifest = {
    schemaVersion: 1,
    id: id,
    name: name,
    baseGround: 'dark',
    tokens: {
      '--ty-theme-primary': '#ffcc66',
      '--ty-background-base': '#101010',
      '--ty-background-card': '#181818',
      '--ty-text-primary': '#ffffff',
      '--ty-text-secondary': '#dddddd'
    },
    defaults: { surfaceOpacity: 0.8, wpOpacity: 0.9, radiusStyle: 'sharp', particles: false }
  };
  if (typeof mutate === 'function') mutate(manifest);
  return manifest;
}

function postImport(port, token, manifest, queryName) {
  return request(port, {
    method: 'POST',
    path: '/import?name=' + encodeURIComponent(queryName || 'pack.json') + '&token=' + token +
      '&origin=' + encodeURIComponent(GOOD_ORIGIN),
    headers: { Origin: 'null', 'Content-Type': 'text/plain' },
    body: 'payload=' + Buffer.from(JSON.stringify(manifest), 'utf8').toString('base64')
  });
}

function postDelete(port, token, id) {
  return request(port, {
    method: 'POST',
    path: '/delete?id=' + encodeURIComponent(id) + '&token=' + token +
      '&origin=' + encodeURIComponent(GOOD_ORIGIN),
    headers: { Origin: 'null', 'Content-Type': 'text/plain' },
    body: ''
  });
}

function rawHeaders(raw) {
  const head = String(raw || '').split('\r\n\r\n')[0] || '';
  const lines = head.split('\r\n').slice(1);
  const map = {};
  for (const line of lines) {
    const i = line.indexOf(':');
    if (i > 0) map[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
  }
  return map;
}

function htmlNonces(body) {
  const script = /<script nonce="([A-Za-z0-9+/=]+)">/.exec(body);
  const style = /<style nonce="([A-Za-z0-9+/=]+)">/.exec(body);
  return { script: script ? script[1] : '', style: style ? style[1] : '' };
}

// Requires skin-vault.cjs in this (test) process so the vault's own validators
// can be exercised directly.  Env vars point at a throwaway dir/token and are
// restored immediately; importing the module never starts its HTTP server.
function loadVaultModule(root, port) {
  const dir = path.join(root, 'vault');
  const tokenFile = path.join(root, 'vault-token');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(tokenFile, crypto.randomBytes(32).toString('hex'), 'utf8');
  const overrides = {
    QWEN_SKIN_VAULT_PORT: String(port),
    QWEN_SKIN_VAULT_DIR: dir,
    QWEN_SKIN_VAULT_TOKEN_FILE: tokenFile,
    QWEN_SKIN_VAULT_MAX_STORE_BYTES: ''
  };
  const previous = {};
  for (const key of Object.keys(overrides)) {
    previous[key] = Object.prototype.hasOwnProperty.call(process.env, key) ? process.env[key] : undefined;
    process.env[key] = overrides[key];
  }
  try {
    const modulePath = path.join(__dirname, 'skin-vault.cjs');
    delete require.cache[require.resolve(modulePath)];
    return require(modulePath);
  } finally {
    for (const key of Object.keys(overrides)) {
      if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key];
    }
  }
}

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qwen-skin-vault-test-'));
  const vault = loadVaultModule(path.join(tmp, 'internals'), await freePort());
  const tokenFile = path.join(tmp, 'vault-token');
  fs.writeFileSync(tokenFile, TOKEN, 'utf8');
  const homeDir = path.join(tmp, 'home');
  const appDataDir = path.join(tmp, 'appdata');
  const workspaceDir = path.join(tmp, 'workspace');
  const userSettings = path.join(homeDir, '.qwen', 'settings.json');
  const workspaceSettings = path.join(workspaceDir, '.qwen', 'settings.json');
  const systemSettings = path.join(tmp, 'system-settings.json');
  const desktopState = path.join(appDataDir, 'com.alibaba.qwen-code', 'desktop-state.json');
  fs.mkdirSync(path.dirname(userSettings), { recursive: true });
  fs.mkdirSync(path.dirname(workspaceSettings), { recursive: true });
  fs.mkdirSync(path.dirname(desktopState), { recursive: true });
  fs.writeFileSync(userSettings, JSON.stringify({ general: { language: 'zh-CN' } }), 'utf8');
  fs.writeFileSync(workspaceSettings, JSON.stringify({ general: { language: 'en' } }), 'utf8');
  fs.writeFileSync(desktopState, JSON.stringify({ workspace: workspaceDir }), 'utf8');
  const port = await freePort();
  const host = '127.0.0.1:' + port;
  const handles = [];
  let stderr = '';
  const child = spawn(process.execPath, [path.join(__dirname, 'skin-vault.cjs')], {
    env: Object.assign({}, process.env, {
      QWEN_SKIN_VAULT_PORT: String(port),
      QWEN_SKIN_VAULT_DIR: path.join(tmp, 'vault'),
      QWEN_SKIN_VAULT_TOKEN_FILE: tokenFile,
      USERPROFILE: homeDir,
      APPDATA: appDataDir,
      QWEN_CODE_SYSTEM_SETTINGS_PATH: systemSettings
    }),
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  });
  child.stderr.on('data', function (chunk) { stderr += chunk.toString('utf8'); });
  child.stdout.on('data', function () { /* drained */ });
  handles.push({ child: child, stopped: false });

  try {
    let ready = false;
    for (let i = 0; i < 60; i++) {
      if (child.exitCode !== null) throw new Error('vault exited early: ' + stderr);
      try {
        const ping = await request(port, { path: '/ping?token=' + TOKEN });
        if (ping.status === 200) { ready = true; break; }
      } catch (e) { /* not listening yet */ }
      await sleep(100);
    }
    if (!ready) throw new Error('vault did not become ready: ' + stderr);

    console.log('== vault auth ==');
    let r = await request(port, { path: '/ping' });
    expect('ping without token -> 403', r.status === 403, 'got ' + r.status);

    r = await request(port, { path: '/ping?token=' + WRONG_TOKEN });
    expect('ping with wrong token -> 403', r.status === 403, 'got ' + r.status);

    r = await request(port, { path: '/ping?token=' + TOKEN, headers: { Host: 'evil.example:' + port } });
    expect('correct token with foreign Host -> 403', r.status === 403, 'got ' + r.status);

    r = await request(port, { path: '/boot?token=' + TOKEN, headers: { Origin: 'http://evil.example' } });
    expect('foreign Origin on /boot -> 403', r.status === 403, 'got ' + r.status);

    r = await request(port, { path: '/boot?token=' + TOKEN, headers: { Referer: 'http://evil.example/page' } });
    expect('foreign Referer on /boot -> 403', r.status === 403, 'got ' + r.status);

    r = await request(port, { path: '/delete?id=diy-x&token=' + TOKEN });
    expect('state-changing GET /delete is gone -> 404', r.status === 404, 'got ' + r.status);

    r = await request(port, {
      method: 'POST', path: '/import?name=x.qwskin.zip&token=' + TOKEN,
      headers: { Origin: 'http://evil.example', 'Content-Type': 'text/plain' }, body: 'payload=AAAA'
    });
    expect('foreign Origin on /import -> 403', r.status === 403, 'got ' + r.status);

    r = await request(port, { path: '/ping?token=' + TOKEN });
    let pong = null;
    try { pong = JSON.parse(r.body); } catch (e) { /* checked below */ }
    expect('authorized ping -> 200 with auth marker', r.status === 200 && pong && pong.ok === true && pong.auth === true && pong.count === 0,
      'status ' + r.status + ' body ' + r.body.slice(0, 160));

    r = await request(port, { path: '/boot?token=' + TOKEN, headers: { Origin: GOOD_ORIGIN } });
    expect('authorized /boot -> 200 bridge page', r.status === 200 && r.body.includes('"type":"boot"') && r.body.includes('qwen-code-skin-vault'),
      'status ' + r.status);
    expect('bridge postMessage targets the validated app origin', r.body.includes('var t="' + GOOD_ORIGIN + '"') && r.body.includes('postMessage(p,t)'),
      'missing targeted postMessage');

    r = await request(port, { path: '/boot?token=' + TOKEN, headers: { Referer: GOOD_ORIGIN + '/chat' } });
    expect('authorized /boot via Referer -> 200 targeted bridge', r.status === 200 && r.body.includes('var t="' + GOOD_ORIGIN + '"') && r.body.includes('postMessage(p,t)'),
      'status ' + r.status + ' or missing targeted postMessage');

    r = await request(port, { path: '/boot?token=' + TOKEN });
    expect('token-only /boot never falls back to wildcard postMessage', r.status === 200 && r.body.includes('var t="";') && !r.body.includes('"*"'),
      'unexpected wildcard target');

    r = await request(port, { path: '/boot?token=' + TOKEN + '&origin=' + encodeURIComponent(GOOD_ORIGIN) });
    expect('token + loopback origin query -> targeted bridge without headers', r.status === 200 && r.body.includes('var t="' + GOOD_ORIGIN + '"') && r.body.includes('postMessage(p,t)'),
      'status ' + r.status + ' body ' + r.body.slice(0, 200));

    r = await request(port, { path: '/boot?token=' + TOKEN + '&origin=' + encodeURIComponent('http://evil.example') });
    expect('token + foreign origin query -> 403', r.status === 403, 'got ' + r.status);

    r = await request(port, {
      method: 'POST', path: '/import?name=x.qwskin.zip&token=' + TOKEN + '&origin=' + encodeURIComponent(GOOD_ORIGIN),
      headers: { 'Content-Type': 'text/plain' }, body: 'payload=AAAA'
    });
    expect('token + loopback origin query on POST /import -> targeted bridge', r.status === 200 && r.body.includes('var t="' + GOOD_ORIGIN + '"'),
      'status ' + r.status + ' body ' + r.body.slice(0, 200));

    r = await request(port, {
      method: 'POST', path: '/import?name=x.qwskin.zip&token=' + TOKEN + '&origin=' + encodeURIComponent(GOOD_ORIGIN),
      headers: { Origin: 'null', 'Content-Type': 'text/plain' }, body: 'payload=AAAA'
    });
    expect('Origin: null form POST (no-referrer page) -> loopback-targeted bridge', r.status === 200 && r.body.includes('"type":"error"') && r.body.includes('var t="' + GOOD_ORIGIN + '"'),
      'status ' + r.status + ' body ' + r.body.slice(0, 200));

    r = await request(port, {
      method: 'POST', path: '/import?name=x.qwskin.zip&token=' + TOKEN,
      headers: { Origin: GOOD_ORIGIN, 'Content-Type': 'text/plain' }, body: 'payload=AAAA'
    });
    expect('authorized malformed /import reaches the bridge (not 403)', r.status === 200 && r.body.includes('"ns":"qwen-code-skin-vault"') && r.body.includes('"type":"error"'),
      'status ' + r.status + ' body ' + r.body.slice(0, 160));

    console.log('\n== response security headers / bridge CSP ==');
    const JSON_CSP_EXPECTED = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
    const BRIDGE_ANCESTORS_EXPECTED = 'http://127.0.0.1:* http://localhost:*';
    const jsonHeaderOk = function (res) {
      return res.headers['content-security-policy'] === JSON_CSP_EXPECTED &&
        res.headers['referrer-policy'] === 'no-referrer' &&
        res.headers['x-content-type-options'] === 'nosniff' &&
        res.headers['cache-control'] === 'no-store' &&
        res.headers['content-type'] === 'application/json; charset=utf-8';
    };
    r = await request(port, { path: '/ping?token=' + TOKEN });
    expect('200 JSON response carries strict CSP, no-referrer, nosniff and no-store', jsonHeaderOk(r),
      'headers ' + JSON.stringify(r.headers));
    r = await request(port, { path: '/ping' });
    expect('403 JSON response carries the same security headers', r.status === 403 && jsonHeaderOk(r),
      'status ' + r.status + ' headers ' + JSON.stringify(r.headers));
    r = await request(port, { path: '/missing?token=' + TOKEN });
    expect('404 JSON response carries the same security headers', r.status === 404 && jsonHeaderOk(r),
      'status ' + r.status + ' headers ' + JSON.stringify(r.headers));
    const badRaw = await rawRequest(port,
      'GET //[ HTTP/1.1\r\nHost: 127.0.0.1:' + port + '\r\nConnection: close\r\n\r\n');
    const badHdr = rawHeaders(badRaw);
    expect('400 JSON response carries the same security headers',
      rawStatus(badRaw) === 400 && badHdr['content-security-policy'] === JSON_CSP_EXPECTED &&
      badHdr['referrer-policy'] === 'no-referrer' && badHdr['x-content-type-options'] === 'nosniff' &&
      badHdr['cache-control'] === 'no-store',
      'status ' + rawStatus(badRaw) + ' headers ' + JSON.stringify(badHdr));

    r = await request(port, { path: '/boot?token=' + TOKEN, headers: { Origin: GOOD_ORIGIN } });
    const bootNonces = htmlNonces(r.body);
    const bridgeCsp = "default-src 'none'; script-src 'nonce-" + bootNonces.script + "'; style-src 'nonce-" +
      bootNonces.script + "'; base-uri 'none'; form-action 'none'; frame-ancestors " + BRIDGE_ANCESTORS_EXPECTED;
    expect('bridge page uses one fresh script/style nonce and loopback-only frame-ancestors in CSP',
      r.status === 200 && bootNonces.script.length >= 16 && bootNonces.script === bootNonces.style &&
      r.headers['content-security-policy'] === bridgeCsp &&
      !r.headers['content-security-policy'].includes('unsafe-inline'),
      'status ' + r.status + ' nonces ' + JSON.stringify(bootNonces) + ' csp ' + r.headers['content-security-policy']);
    expect('bridge page carries no-referrer, nosniff, no-store, HTML content type and accurate length',
      r.headers['referrer-policy'] === 'no-referrer' && r.headers['x-content-type-options'] === 'nosniff' &&
      r.headers['cache-control'] === 'no-store' && r.headers['content-type'] === 'text/html; charset=utf-8' &&
      r.headers['content-length'] === String(Buffer.byteLength(r.body, 'utf8')),
      'headers ' + JSON.stringify(r.headers));
    const bootAgain = await request(port, { path: '/boot?token=' + TOKEN, headers: { Origin: GOOD_ORIGIN } });
    const bootNonces2 = htmlNonces(bootAgain.body);
    expect('bridge nonce changes between responses',
      !!bootNonces.script && !!bootNonces2.script && bootNonces.script !== bootNonces2.script &&
      bootNonces2.script === bootNonces2.style,
      'nonce1 ' + bootNonces.script + ' nonce2 ' + bootNonces2.script);

    r = await request(port, { path: '/?token=' + TOKEN });
    const rootNonces = htmlNonces(r.body);
    const rootCsp = "default-src 'none'; style-src 'nonce-" + rootNonces.style +
      "'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
    expect('root informational page has a nonce-only style policy, no script and no-referrer',
      r.status === 200 && !/<script/i.test(r.body) && rootNonces.style.length >= 16 &&
      r.headers['content-security-policy'] === rootCsp && r.headers['referrer-policy'] === 'no-referrer' &&
      r.headers['x-content-type-options'] === 'nosniff' && r.headers['cache-control'] === 'no-store' &&
      r.headers['content-type'] === 'text/html; charset=utf-8',
      'status ' + r.status + ' headers ' + JSON.stringify(r.headers));

    r = await request(port, {
      method: 'POST', path: '/import?name=x.qwskin.zip&token=' + TOKEN + '&origin=' + encodeURIComponent(GOOD_ORIGIN),
      headers: { Origin: 'null', 'Content-Type': 'text/plain' }, body: 'payload=AAAA'
    });
    const errNonces = htmlNonces(r.body);
    const errCsp = "default-src 'none'; script-src 'nonce-" + errNonces.script + "'; style-src 'nonce-" +
      errNonces.script + "'; base-uri 'none'; form-action 'none'; frame-ancestors " + BRIDGE_ANCESTORS_EXPECTED;
    expect('error bridge page uses the same nonce-guarded CSP with loopback frame-ancestors',
      r.status === 200 && r.body.includes('"type":"error"') && errNonces.script.length >= 16 &&
      errNonces.script === errNonces.style && r.headers['content-security-policy'] === errCsp &&
      r.headers['referrer-policy'] === 'no-referrer',
      'status ' + r.status + ' headers ' + JSON.stringify(r.headers));

    console.log('\n== bridge JSON escaping ==');
    r = await postImport(port, TOKEN, manifestFor('xss-name-probe', '</script><img src=x>'));
    expect('setup: a skin whose name looks like markup still imports',
      r.status === 200 && r.body.includes('"type":"imported"'),
      'status ' + r.status + ' body ' + r.body.slice(0, 200));
    r = await request(port, { path: '/boot?token=' + TOKEN, headers: { Origin: GOOD_ORIGIN } });
    expect('bridge JSON still escapes "<" as \\u003c so a skin name cannot close the script tag',
      r.status === 200 && r.body.includes('\\u003c/script') && !r.body.includes('</script><img') &&
      !r.body.includes('<img src=x>'),
      'raw markup leaked into bridge payload');
    r = await postDelete(port, TOKEN, 'diy-xss-name-probe');
    expect('cleanup: the markup-name probe skin is deleted',
      r.status === 200 && r.body.includes('"type":"deleted"'),
      'status ' + r.status + ' body ' + r.body.slice(0, 160));

    console.log('\n== import field cap via sourceName ==');
    const longQueryName = 'n'.repeat(300) + '.qwskin.zip';
    r = await postImport(port, TOKEN, manifestFor('source-name-overflow', 'Source Name Overflow'), longQueryName);
    expect('overlong sourceName from the query string -> error bridge message',
      r.status === 200 && r.body.includes('"type":"error"') && r.body.includes('"action":"import"') &&
      r.body.includes('sourceName') && r.body.includes('255'),
      'status ' + r.status + ' body ' + r.body.slice(0, 260));
    expect('overlong sourceName error stays path-free and does not echo the long name',
      !r.body.includes(tmp) && !r.body.includes('n'.repeat(80)), 'error payload leaks data or a path');
    pong = await pingBody(port, TOKEN);
    expect('rejected overlong sourceName leaves the vault empty', pong.count === 0, 'count ' + pong.count);

    console.log('\n== normal ZIP pack with a PNG wallpaper still imports ==');
    const packApi = globalThis.__QWEN_SKIN_PACK__;
    const pngFixture = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64'
    );
    const zipManifest = manifestFor('zip-wallpaper-probe', 'Zip Wallpaper Probe', function (m) {
      m.assets = { wallpaper: './assets/wallpaper.png' };
    });
    const zipManifestBytes = new TextEncoder().encode(JSON.stringify(zipManifest, null, 2));
    const importZipBlob = await packApi.buildZipArchive([
      { name: 'skin.json', bytes: zipManifestBytes, compress: true },
      { name: 'assets/wallpaper.png', bytes: new Uint8Array(pngFixture), compress: false }
    ]);
    const importZipBase64 = Buffer.from(await importZipBlob.arrayBuffer()).toString('base64');
    r = await request(port, {
      method: 'POST',
      path: '/import?name=' + encodeURIComponent('zip-wallpaper-probe.qwskin.zip') + '&token=' + TOKEN +
        '&origin=' + encodeURIComponent(GOOD_ORIGIN),
      headers: { Origin: 'null', 'Content-Type': 'text/plain' },
      body: 'payload=' + importZipBase64
    });
    expect('normal .qwskin.zip with a bundled PNG wallpaper imports and stores a data URL',
      r.status === 200 && r.body.includes('"type":"imported"') && r.body.includes('"id":"diy-zip-wallpaper-probe"') &&
      r.body.includes('"wallpaperSrc":"data:image/png;base64,'),
      'status ' + r.status + ' body ' + r.body.slice(0, 240));
    pong = await pingBody(port, TOKEN);
    expect('ZIP wallpaper import is counted in /ping', pong.count === 1, 'count ' + pong.count);
    r = await postDelete(port, TOKEN, 'diy-zip-wallpaper-probe');
    expect('cleanup: ZIP wallpaper probe skin deleted',
      r.status === 200 && r.body.includes('"type":"deleted"'), 'status ' + r.status + ' body ' + r.body.slice(0, 160));
    pong = await pingBody(port, TOKEN);
    expect('cleanup: vault empty after ZIP wallpaper probe', pong.count === 0, 'count ' + pong.count);

    console.log('\n== rich normalized manifest still imports ==');
    const richManifest = manifestFor('rich-fields-probe', 'Rich Fields Probe', function (m) {
      m.baseGround = 'light';
      m.subtitle = 'Rich subtitle';
      m.badge = 'Probe';
      m.description = 'Rich description';
      m.intro = {
        style: 'breeze',
        kicker: 'KICKER',
        title: 'Title',
        line: 'Line',
        subtitle: 'Intro subtitle',
        kickerEn: 'EN KICKER',
        titleEn: 'EN TITLE',
        lineEn: 'EN LINE',
        focus: { x: 0.5, y: 0.4 },
        anchor: { x: 0.3, y: 0.6 },
        wallpaperFocus: { x: 0.7, y: 0.2 },
        bridge: 'curtain',
        curtainColor: '#112233',
        titleAlign: 'right',
        crops: [
          { x: 0.1, y: 0.1, z: 1.5 },
          { x: 0.2, y: 0.2, z: 1.8 },
          { x: 0.3, y: 0.3, z: 2.2 },
          { x: 0.5, y: 0.4, z: 2.8 }
        ]
      };
      m.particleTheme = { type: 'sakura', colors: ['#ffcc66', '#ffffff'], count: 20 };
      m.accentPresets = ['#ffcc66', '#66ccff'];
      m.mascotLines = ['Hello there', 'Second line'];
      m.defaults = {
        surfaceOpacity: 0.7,
        wpOpacity: 0.6,
        wpBlur: 4,
        scrimOpacity: 0.4,
        wpPosX: 70,
        radiusStyle: 'balanced',
        mascotMode: 'none',
        mascotOpacity: 0.8,
        particles: true,
        clickEffects: false,
        parallax: true
      };
    });
    r = await postImport(port, TOKEN, richManifest);
    expect('a pack using intro/crops/defaults/particle/accentPresets/mascotLines imports through the validator',
      r.status === 200 && r.body.includes('"type":"imported"') && r.body.includes('"id":"diy-rich-fields-probe"') &&
      r.body.includes('"kickerEn":"EN KICKER"') && r.body.includes('"lineEn":"EN LINE"') &&
      r.body.includes('"crops":[') && r.body.includes('"type":"sakura"') &&
      r.body.includes('"mascotLines":["Hello there","Second line"]') && r.body.includes('"radiusStyle":"balanced"'),
      'status ' + r.status + ' body ' + r.body.slice(0, 300));
    pong = await pingBody(port, TOKEN);
    expect('rich manifest import is counted in /ping', pong.count === 1, 'count ' + pong.count);
    r = await postDelete(port, TOKEN, 'diy-rich-fields-probe');
    expect('cleanup: rich manifest probe skin deleted',
      r.status === 200 && r.body.includes('"type":"deleted"'), 'status ' + r.status + ' body ' + r.body.slice(0, 160));
    pong = await pingBody(port, TOKEN);
    expect('cleanup: vault empty after rich manifest probe', pong.count === 0, 'count ' + pong.count);

    console.log('\n== error path redaction ==');
    const leakManifest = manifestFor('path-leak-probe', 'Path Leak Probe');
    leakManifest.tokens['C:\\Users\\Alice\\AppData\\Local\\secret.png'] = '#ffffff';
    r = await postImport(port, TOKEN, leakManifest);
    expect('importer error containing an absolute path is redacted to the generic fallback',
      r.status === 200 && r.body.includes('"type":"error"') && r.body.includes('"action":"import"') &&
      r.body.includes('皮肤包内容未通过校验') && !r.body.includes('Alice') &&
      !r.body.includes('secret.png') && !r.body.includes('path-leak-probe'),
      'status ' + r.status + ' body ' + r.body.slice(0, 260));
    const mainLog = fs.readFileSync(path.join(tmp, 'vault', 'vault.log'), 'utf8');
    expect('the full importer error (with the absolute path) is still written to vault.log',
      mainLog.includes('import error:') && mainLog.includes('Alice') && mainLog.includes('secret.png'),
      'log missing full details');
    pong = await pingBody(port, TOKEN);
    expect('redacted failed import leaves the vault empty', pong.count === 0, 'count ' + pong.count);

    console.log('\n== DIY import -> delete round trip ==');
    const manifest = JSON.stringify({
      schemaVersion: 1,
      id: 'vault-delete-probe',
      name: 'Vault Delete Probe',
      baseGround: 'dark',
      tokens: {
        '--ty-theme-primary': '#ffcc66',
        '--ty-background-base': '#101010',
        '--ty-background-card': '#181818',
        '--ty-text-primary': '#ffffff',
        '--ty-text-secondary': '#dddddd'
      },
      defaults: { surfaceOpacity: 0.8, wpOpacity: 0.9, radiusStyle: 'sharp', particles: false }
    });
    r = await request(port, {
      method: 'POST', path: '/import?name=vault-delete-probe.json&token=' + TOKEN + '&origin=' + encodeURIComponent(GOOD_ORIGIN),
      headers: { Origin: 'null', 'Content-Type': 'text/plain' },
      body: 'payload=' + Buffer.from(manifest, 'utf8').toString('base64')
    });
    expect('valid import -> imported bridge message', r.status === 200 && r.body.includes('"type":"imported"') && r.body.includes('"id":"diy-vault-delete-probe"'),
      'status ' + r.status + ' body ' + r.body.slice(0, 200));
    expect('first import reports replaced=false', r.body.includes('"replaced":false'), 'replaced flag missing or wrong');
    expect('imported theme carries defaults from the pack', r.body.includes('"defaults":{') && r.body.includes('"radiusStyle":"sharp"') && r.body.includes('"wpOpacity":0.9'),
      'defaults missing from vault theme');

    r = await request(port, { path: '/ping?token=' + TOKEN });
    pong = JSON.parse(r.body);
    expect('ping after import counts 1 skin', pong.count === 1, 'count ' + pong.count);

    r = await request(port, { method: 'POST', path: '/delete?id=diy-vault-delete-probe', headers: { Origin: GOOD_ORIGIN }, body: '' });
    expect('delete without token -> 403', r.status === 403, 'got ' + r.status);

    r = await request(port, {
      method: 'POST', path: '/delete?id=diy-vault-delete-probe&token=' + TOKEN,
      headers: { Origin: 'http://evil.example' }, body: ''
    });
    expect('delete with foreign Origin -> 403', r.status === 403, 'got ' + r.status);

    r = await request(port, {
      method: 'POST', path: '/delete?id=diy-vault-delete-probe&token=' + TOKEN + '&origin=' + encodeURIComponent(GOOD_ORIGIN),
      headers: { Origin: 'null', 'Content-Type': 'text/plain' }, body: ''
    });
    expect('authorized POST /delete -> deleted bridge message', r.status === 200 && r.body.includes('"type":"deleted"') && r.body.includes('"skins":[]'),
      'status ' + r.status + ' body ' + r.body.slice(0, 200));

    r = await request(port, { path: '/ping?token=' + TOKEN });
    pong = JSON.parse(r.body);
    expect('ping after delete counts 0 skins', pong.count === 0, 'count ' + pong.count);

    r = await request(port, {
      method: 'POST', path: '/delete?id=diy-vault-delete-probe&token=' + TOKEN + '&origin=' + encodeURIComponent(GOOD_ORIGIN),
      headers: { Origin: 'null', 'Content-Type': 'text/plain' }, body: ''
    });
    expect('deleting a missing id -> error bridge message', r.status === 200 && r.body.includes('"type":"error"') && r.body.includes('"action":"delete"'),
      'status ' + r.status + ' body ' + r.body.slice(0, 200));

    console.log('\n== desktop language scopes ==');
    const bootDeskLang = async function () {
      const res = await request(port, { path: '/boot?token=' + TOKEN, headers: { Origin: GOOD_ORIGIN } });
      const m = res.body.match(/"deskLang":"([^"]*)"/);
      return m ? m[1] : null;
    };
    let lang = await bootDeskLang();
    expect('workspace .qwen/settings.json wins over user settings', lang === 'en', 'got ' + lang);
    fs.writeFileSync(systemSettings, JSON.stringify({ general: { language: 'zh-CN' } }), 'utf8');
    lang = await bootDeskLang();
    expect('system settings win over workspace', lang === 'zh-CN', 'got ' + lang);
    try { fs.unlinkSync(systemSettings); } catch (e) { /* ignore */ }
    fs.writeFileSync(workspaceSettings, JSON.stringify({ general: { language: 'auto' } }), 'utf8');
    lang = await bootDeskLang();
    expect('workspace "auto" overrides user setting with empty deskLang', lang === '', 'got ' + lang);
    fs.writeFileSync(workspaceSettings, JSON.stringify({}), 'utf8');
    lang = await bootDeskLang();
    expect('workspace without language falls back to user setting', lang === 'zh-CN', 'got ' + lang);

    console.log('\n== malformed request targets ==');
    const malformed = [
      ['protocol-relative bracket target', '//['],
      ['protocol-relative IPv6-ish target', '//[::1'],
      ['absolute-form target', 'http://127.0.0.1:' + port + '/ping?token=' + TOKEN],
      ['backslash in target', '/\\evil']
    ];
    for (const item of malformed) {
      const raw = await rawRequest(port,
        'GET ' + item[1] + ' HTTP/1.1\r\nHost: 127.0.0.1:' + port + '\r\nConnection: close\r\n\r\n');
      const status = rawStatus(raw);
      expect(item[0] + ' -> 400', status === 400, 'status ' + status + ' raw ' + JSON.stringify(raw.slice(0, 120)));
    }
    r = await request(port, { path: '/ping?token=' + TOKEN });
    expect('vault survives malformed request targets', r.status === 200 && child.exitCode === null && child.signalCode === null,
      'status ' + r.status + ' exit ' + child.exitCode + ' stderr ' + stderr.slice(0, 160));
    expect('malformed request targets are rejected before auth and never leak the token', !stderr.includes(TOKEN), 'token appeared on stderr');

    console.log('\n== token file validation ==');
    const badTokenEnv = await makeVaultEnv(tmp, 'bad-token');
    fs.writeFileSync(badTokenEnv.tokenFile, 'not-a-valid-token\n', 'utf8');
    const badToken = startVault(badTokenEnv);
    handles.push(badToken);
    let tokenExit = await waitExit(badToken.child, 8000);
    expect('invalid token file exits with code 1', tokenExit === 1, 'exit ' + tokenExit + ' stderr ' + badToken.stderr.slice(0, 160));
    expect('invalid token file never creates a store or prints the token', !fs.existsSync(path.join(badTokenEnv.dir, 'themes.json')) && !badToken.stderr.includes(badToken.token),
      'store exists or token leaked');
    const missingTokenEnv = await makeVaultEnv(tmp, 'missing-token');
    fs.rmSync(missingTokenEnv.tokenFile, { force: true });
    const missingToken = startVault(missingTokenEnv);
    handles.push(missingToken);
    tokenExit = await waitExit(missingToken.child, 8000);
    expect('missing token file exits with code 1', tokenExit === 1, 'exit ' + tokenExit + ' stderr ' + missingToken.stderr.slice(0, 160));

    console.log('\n== port conflict (EADDRINUSE) ==');
    // (a) A non-vault process squats on the port: the vault must exit(1) and
    // must not send a single byte (in particular no token) to the occupant.
    const pcEnv = await makeVaultEnv(tmp, 'port-conflict');
    let squatterBytes = 0;
    let squatterConnections = 0;
    const squatter = net.createServer(function (sock) {
      squatterConnections++;
      sock.on('data', function (chunk) { squatterBytes += chunk.length; });
      sock.on('error', function () { /* ignore */ });
    });
    await new Promise(function (resolve, reject) {
      squatter.once('error', reject);
      squatter.listen(pcEnv.port, '127.0.0.1', resolve);
    });
    const busy = startVault(pcEnv);
    handles.push(busy);
    const busyExit = await waitExit(busy.child, 8000);
    await sleep(150);
    expect('vault on an occupied port exits with code 1', busyExit === 1, 'exit ' + busyExit + ' stderr ' + busy.stderr.slice(0, 200));
    expect('port occupant receives no probe bytes (no token leak)', squatterConnections === 0 && squatterBytes === 0,
      'connections ' + squatterConnections + ' bytes ' + squatterBytes);
    const pcLog = fs.readFileSync(path.join(pcEnv.dir, 'vault.log'), 'utf8');
    expect('port conflict is logged with the port and never with the token',
      pcLog.includes('port ' + pcEnv.port + ' is already in use') && busy.stderr.includes('already in use') &&
      !pcLog.includes(pcEnv.token) && !busy.stderr.includes(pcEnv.token),
      'log ' + pcLog.slice(-200) + ' stderr ' + busy.stderr.slice(0, 200));
    await new Promise(function (resolve) { squatter.close(resolve); });

    // (b) A real vault already holds the port: the second vault exits 1 while
    // the first one keeps serving, so a launcher cannot mistake refusal for success.
    const holderEnv = await makeVaultEnv(tmp, 'port-holder');
    const holder = startVault(holderEnv);
    handles.push(holder);
    await waitReady(holder);
    const secondEnv = await makeVaultEnv(tmp, 'port-second');
    secondEnv.port = holderEnv.port;  // same port, separate store and token
    const second = startVault(secondEnv);
    handles.push(second);
    const secondExit = await waitExit(second.child, 8000);
    expect('second vault against a live holder exits with code 1', secondExit === 1, 'exit ' + secondExit + ' stderr ' + second.stderr.slice(0, 200));
    r = await request(holderEnv.port, { path: '/ping?token=' + holderEnv.token });
    expect('first vault keeps serving after the refused second instance', r.status === 200 && holder.child.exitCode === null, 'status ' + r.status);
    expect('refused second instance does not write its store', !fs.existsSync(path.join(secondEnv.dir, 'themes.json')));

    console.log('\n== corrupt store quarantine ==');
    const corruptEnv = await makeVaultEnv(tmp, 'corrupt-store');
    const corruptBytes = '{"version":1,"skins":[{"id":"diy-keep-me","name":"truncated';
    fs.writeFileSync(path.join(corruptEnv.dir, 'themes.json'), corruptBytes, 'utf8');
    let extra = startVault(corruptEnv);
    handles.push(extra);
    let ping = await waitReady(extra);
    expect('corrupt store starts empty instead of crashing', ping.count === 0 && ping.ok === true, 'ping ' + JSON.stringify(ping));
    expect('successful quarantine does not lock writes', ping.locked !== true && !ping.storeError, 'ping ' + JSON.stringify(ping));
    let entries = fs.readdirSync(corruptEnv.dir);
    const quarantineNames = entries.filter(function (n) { return n.indexOf('themes.json.corrupt-') === 0; });
    expect('corrupt store is renamed to themes.json.corrupt-<timestamp>',
      quarantineNames.length === 1 && /^themes\.json\.corrupt-\d{4}-\d{2}-\d{2}T[0-9-]+Z$/.test(quarantineNames[0]),
      'entries ' + entries.join(', '));
    expect('quarantined copy preserves the original bytes',
      fs.readFileSync(path.join(corruptEnv.dir, quarantineNames[0]), 'utf8') === corruptBytes, 'quarantine content differs');
    expect('corrupt file is no longer waiting at the live store path', !fs.existsSync(path.join(corruptEnv.dir, 'themes.json')));
    let eventLog = fs.readFileSync(path.join(corruptEnv.dir, 'vault.log'), 'utf8');
    expect('quarantine event is visible in vault.log', eventLog.includes('corrupt store quarantined as ' + quarantineNames[0]),
      'log ' + eventLog.slice(-200));

    r = await importManifest(corruptEnv, 'vault-after-corrupt', 'After Corrupt');
    expect('import after quarantine succeeds into a fresh store',
      r.status === 200 && r.body.includes('"type":"imported"') && r.body.includes('"id":"diy-vault-after-corrupt"'),
      'status ' + r.status + ' body ' + r.body.slice(0, 200));
    ping = await pingBody(corruptEnv.port, corruptEnv.token);
    expect('ping after quarantine import counts 1 skin', ping.count === 1, 'count ' + ping.count);
    const newStore = JSON.parse(fs.readFileSync(path.join(corruptEnv.dir, 'themes.json'), 'utf8'));
    expect('new store contains only the new skin while the old bytes stay quarantined',
      Array.isArray(newStore.skins) && newStore.skins.length === 1 && newStore.skins[0].id === 'diy-vault-after-corrupt' &&
      fs.readFileSync(path.join(corruptEnv.dir, quarantineNames[0]), 'utf8') === corruptBytes,
      'store ' + JSON.stringify(newStore.skins && newStore.skins.map(function (t) { return t.id; })));

    await stopVault(extra);
    const restarted = startVault(corruptEnv);
    handles.push(restarted);
    ping = await waitReady(restarted);
    expect('atomically written store survives a restart', ping.count === 1, 'count ' + ping.count);
    r = await request(corruptEnv.port, { path: '/boot?token=' + corruptEnv.token, headers: { Origin: GOOD_ORIGIN } });
    expect('restarted vault still serves the imported skin', r.status === 200 && r.body.includes('diy-vault-after-corrupt'), 'status ' + r.status);

    const wrongShapeEnv = await makeVaultEnv(tmp, 'wrong-shape-store');
    fs.writeFileSync(path.join(wrongShapeEnv.dir, 'themes.json'), JSON.stringify({ version: 1, skins: 'not-an-array' }), 'utf8');
    const wrongShape = startVault(wrongShapeEnv);
    handles.push(wrongShape);
    ping = await waitReady(wrongShape);
    entries = fs.readdirSync(wrongShapeEnv.dir);
    expect('structurally invalid store is quarantined as well',
      ping.count === 0 && entries.some(function (n) { return n.indexOf('themes.json.corrupt-') === 0; }) &&
      !fs.existsSync(path.join(wrongShapeEnv.dir, 'themes.json')),
      'entries ' + entries.join(', '));

    console.log('\n== unreadable store locks writes ==');
    const lockedEnv = await makeVaultEnv(tmp, 'locked-store');
    const lockedStore = path.join(lockedEnv.dir, 'themes.json');
    fs.mkdirSync(lockedStore);
    fs.writeFileSync(path.join(lockedStore, 'keep.txt'), 'precious', 'utf8');
    const locked = startVault(lockedEnv);
    handles.push(locked);
    ping = await waitReady(locked);
    expect('unreadable store reports a locked vault with 0 skins',
      ping.ok === true && ping.count === 0 && ping.locked === true && typeof ping.storeError === 'string' && ping.storeError.length > 0,
      'ping ' + JSON.stringify(ping));
    expect('lock reason stays free of absolute paths', !JSON.stringify(ping).includes(lockedEnv.root), 'ping leaks a path');
    r = await importManifest(lockedEnv, 'vault-locked-probe', 'Locked Probe');
    expect('import against a locked store returns an error bridge message',
      r.status === 200 && r.body.includes('"type":"error"') && r.body.includes('"action":"import"') && r.body.includes('已停止写入'),
      'status ' + r.status + ' body ' + r.body.slice(0, 220));
    expect('locked vault never overwrites or quarantines the unreadable store',
      fs.statSync(lockedStore).isDirectory() && fs.readFileSync(path.join(lockedStore, 'keep.txt'), 'utf8') === 'precious' &&
      !fs.readdirSync(lockedEnv.dir).some(function (n) { return n.indexOf('themes.json.corrupt-') === 0; }),
      'entries ' + fs.readdirSync(lockedEnv.dir).join(', '));
    expect('locked vault leaves no temp files behind', tempFilesIn(lockedEnv.dir).length === 0, 'left ' + tempFilesIn(lockedEnv.dir).join(', '));
    ping = await pingBody(lockedEnv.port, lockedEnv.token);
    expect('lock stays visible in /ping until the store is repaired', ping.locked === true && ping.count === 0, 'ping ' + JSON.stringify(ping));

    console.log('\n== write failure leaves memory unchanged ==');
    const wfEnv = await makeVaultEnv(tmp, 'write-failure');
    const wf = startVault(wfEnv);
    handles.push(wf);
    await waitReady(wf);
    const wfStore = path.join(wfEnv.dir, 'themes.json');
    r = await importManifest(wfEnv, 'vault-write-a', 'Write Probe A');
    expect('setup: first import persists',
      r.status === 200 && r.body.includes('"type":"imported"') && r.body.includes('"id":"diy-vault-write-a"'),
      'status ' + r.status + ' body ' + r.body.slice(0, 200));
    ping = await pingBody(wfEnv.port, wfEnv.token);
    expect('setup: store holds one skin', ping.count === 1 && JSON.parse(fs.readFileSync(wfStore, 'utf8')).skins.length === 1, 'count ' + ping.count);
    expect('successful import leaves no temp files', tempFilesIn(wfEnv.dir).length === 0, 'left ' + tempFilesIn(wfEnv.dir).join(', '));

    // Replace themes.json with a directory: the next rename must fail on every
    // platform (EPERM on Windows, EISDIR/ENOTEMPTY elsewhere) while the loaded
    // in-memory state is still valid.  This simulates a disk that refuses the
    // final commit step.
    fs.rmSync(wfStore, { force: true });
    fs.mkdirSync(wfStore);

    r = await importManifest(wfEnv, 'vault-write-b', 'Write Probe B');
    expect('import whose write fails returns an error bridge message',
      r.status === 200 && r.body.includes('"type":"error"') && r.body.includes('"action":"import"') && r.body.includes('本次更改未保存'),
      'status ' + r.status + ' body ' + r.body.slice(0, 240));
    expect('write-failure error payload stays free of absolute paths', !r.body.includes(wfEnv.root) && !r.body.includes(wfEnv.dir), 'error payload leaks a path');
    expect('failed import id is not echoed into the page payload', !r.body.includes('diy-vault-write-b'), 'error payload mentions rejected skin');
    ping = await pingBody(wfEnv.port, wfEnv.token);
    expect('failed import leaves the in-memory count unchanged', ping.count === 1, 'count ' + ping.count);
    let boot = await bootBody(wfEnv.port, wfEnv.token);
    expect('failed import never reaches /boot', boot.includes('diy-vault-write-a') && !boot.includes('diy-vault-write-b'), 'boot payload mismatch');
    expect('failed import leaves its temp file cleaned up', tempFilesIn(wfEnv.dir).length === 0, 'left ' + tempFilesIn(wfEnv.dir).join(', '));
    expect('failed import leaves the blocked store path untouched', fs.statSync(wfStore).isDirectory(), 'store path changed');

    r = await request(wfEnv.port, {
      method: 'POST', path: '/delete?id=diy-vault-write-a&token=' + wfEnv.token + '&origin=' + encodeURIComponent(GOOD_ORIGIN),
      headers: { Origin: 'null', 'Content-Type': 'text/plain' }, body: ''
    });
    expect('delete whose write fails returns an error bridge message',
      r.status === 200 && r.body.includes('"type":"error"') && r.body.includes('"action":"delete"') && r.body.includes('本次更改未保存'),
      'status ' + r.status + ' body ' + r.body.slice(0, 240));
    ping = await pingBody(wfEnv.port, wfEnv.token);
    boot = await bootBody(wfEnv.port, wfEnv.token);
    expect('failed delete keeps the skin in memory and on /boot', ping.count === 1 && boot.includes('diy-vault-write-a'), 'count ' + ping.count);
    expect('failed delete leaves its temp file cleaned up', tempFilesIn(wfEnv.dir).length === 0, 'left ' + tempFilesIn(wfEnv.dir).join(', '));

    // Repair the disk: the next write must persist the still-consistent memory
    // state together with the new import, and survive a restart.
    fs.rmSync(wfStore, { recursive: true, force: true });
    r = await importManifest(wfEnv, 'vault-write-b', 'Write Probe B');
    expect('after the disk is repaired the next import succeeds',
      r.status === 200 && r.body.includes('"type":"imported"') && r.body.includes('"id":"diy-vault-write-b"'),
      'status ' + r.status + ' body ' + r.body.slice(0, 200));
    ping = await pingBody(wfEnv.port, wfEnv.token);
    const wfSaved = JSON.parse(fs.readFileSync(wfStore, 'utf8'));
    expect('recovered store contains both skins in order',
      ping.count === 2 && wfSaved.skins.length === 2 && wfSaved.skins[0].id === 'diy-vault-write-a' && wfSaved.skins[1].id === 'diy-vault-write-b',
      'count ' + ping.count + ' store ' + JSON.stringify(wfSaved.skins && wfSaved.skins.map(function (t) { return t.id; })));
    expect('recovered store write leaves no temp files', tempFilesIn(wfEnv.dir).length === 0, 'left ' + tempFilesIn(wfEnv.dir).join(', '));

    await stopVault(wf);
    const wfRestart = startVault(wfEnv);
    handles.push(wfRestart);
    ping = await waitReady(wfRestart);
    expect('recovered store survives a restart with both skins', ping.count === 2, 'count ' + ping.count);

    // Forcing *only* the quarantine rename to fail is portable only on POSIX
    // (a read-only directory).  Windows ignores the read-only attribute on
    // directories, so this branch runs on POSIX and is skipped on Windows.
    if (process.platform !== 'win32' && typeof process.getuid === 'function' && process.getuid() !== 0) {
      console.log('\n== quarantine rename failure locks writes (POSIX) ==');
      const roEnv = await makeVaultEnv(tmp, 'readonly-store');
      const roDir = roEnv.dir;
      const roStore = path.join(roDir, 'themes.json');
      const roBytes = '{"version":1,"skins":[';
      fs.writeFileSync(roStore, roBytes, 'utf8');
      fs.chmodSync(roDir, 0o555);
      let roHandle = null;
      try {
        roHandle = startVault(roEnv);
        handles.push(roHandle);
        ping = await waitReady(roHandle);
        expect('failed quarantine rename locks writes',
          ping.locked === true && ping.count === 0 && typeof ping.storeError === 'string' && ping.storeError.length > 0,
          'ping ' + JSON.stringify(ping));
        r = await importManifest(roEnv, 'vault-ro-probe', 'Read Only Probe');
        expect('import against a locked corrupt store returns an error bridge message',
          r.status === 200 && r.body.includes('"type":"error"') && r.body.includes('"action":"import"'),
          'status ' + r.status + ' body ' + r.body.slice(0, 200));
        expect('corrupt store bytes stay in place when quarantine fails', fs.readFileSync(roStore, 'utf8') === roBytes, 'store changed');
        expect('no corrupt-* copy exists when quarantine failed',
          !fs.readdirSync(roDir).some(function (n) { return n.indexOf('themes.json.corrupt-') === 0; }),
          'entries ' + fs.readdirSync(roDir).join(', '));
      } finally {
        try { fs.chmodSync(roDir, 0o755); } catch (e) { /* cleanup */ }
        if (roHandle) await stopVault(roHandle);
      }
    } else {
      console.log('\n== quarantine rename failure lock test skipped (needs POSIX non-root) ==');
    }

    console.log('\n== storage limits: skin count / replacement ==');
    const maxSkins = vault.limits.MAX_SKINS;
    const countEnv = await makeVaultEnv(tmp, 'count-limit');
    const countSeed = [];
    for (let i = 0; i < maxSkins; i++) countSeed.push({ id: 'diy-count-' + i, name: 'Seed ' + i, custom: true });
    fs.writeFileSync(path.join(countEnv.dir, 'themes.json'),
      JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), skins: countSeed }), 'utf8');
    const countVault = startVault(countEnv);
    handles.push(countVault);
    const countPingReady = await waitReady(countVault);
    expect('setup: a full ' + maxSkins + '-skin existing store loads without truncation',
      countPingReady.count === maxSkins, 'count ' + countPingReady.count);
    const countStorePath = path.join(countEnv.dir, 'themes.json');
    const countBefore = fs.readFileSync(countStorePath);
    r = await postImport(countEnv.port, countEnv.token, manifestFor('count-overflow', 'Count Overflow'));
    expect('import beyond MAX_SKINS returns a clear path-free error bridge message',
      r.status === 200 && r.body.includes('"type":"error"') && r.body.includes('"action":"import"') &&
      r.body.includes('数量已达上限') && r.body.includes(String(maxSkins)) && !r.body.includes(countEnv.root),
      'status ' + r.status + ' body ' + r.body.slice(0, 260));
    let countPing = await pingBody(countEnv.port, countEnv.token);
    expect('rejected over-count import leaves memory and disk unchanged',
      countPing.count === maxSkins && fs.readFileSync(countStorePath).equals(countBefore),
      'count ' + countPing.count);
    r = await postImport(countEnv.port, countEnv.token, manifestFor('count-0', 'Count Replaced'));
    expect('replacing an existing id at MAX_SKINS succeeds and reports replaced=true',
      r.status === 200 && r.body.includes('"type":"imported"') && r.body.includes('"replaced":true') &&
      r.body.includes('"id":"diy-count-0"'),
      'status ' + r.status + ' body ' + r.body.slice(0, 240));
    countPing = await pingBody(countEnv.port, countEnv.token);
    const countSaved = JSON.parse(fs.readFileSync(countStorePath, 'utf8'));
    expect('replacement at MAX_SKINS keeps the count and persists the new skin only',
      countPing.count === maxSkins && countSaved.skins.length === maxSkins &&
      countSaved.skins[0].id === 'diy-count-0' && countSaved.skins[0].name === 'Count Replaced' &&
      !JSON.stringify(countSaved).includes('count-overflow') && !JSON.stringify(countSaved).includes('Count Overflow'),
      'count ' + countPing.count + ' first ' + JSON.stringify(countSaved.skins[0]).slice(0, 120));

    console.log('\n== storage limits: total store size / oversized existing store ==');
    const sizeEnv = await makeVaultEnv(tmp, 'store-size-limit');
    const paddedManifest = function (id, name) {
      return manifestFor(id, name, function (m) {
        for (let i = 0; i < 24; i++) m.tokens['--ty-pad-' + i] = 'p'.repeat(200);
      });
    };
    const seedVault = startVault(sizeEnv);
    handles.push(seedVault);
    await waitReady(seedVault);
    let rr = await postImport(sizeEnv.port, sizeEnv.token, manifestFor('size-c', 'Size Skin C'));
    expect('setup: small future skin imports under the default cap',
      rr.status === 200 && rr.body.includes('"type":"imported"'),
      'status ' + rr.status + ' body ' + rr.body.slice(0, 200));
    rr = await postImport(sizeEnv.port, sizeEnv.token, paddedManifest('size-a', 'Size Skin A'));
    expect('setup: padded skin A imports', rr.status === 200 && rr.body.includes('"type":"imported"'),
      'status ' + rr.status + ' body ' + rr.body.slice(0, 200));
    rr = await postImport(sizeEnv.port, sizeEnv.token, paddedManifest('size-b', 'Size Skin B'));
    expect('setup: padded skin B imports', rr.status === 200 && rr.body.includes('"type":"imported"'),
      'status ' + rr.status + ' body ' + rr.body.slice(0, 200));
    await stopVault(seedVault);
    const sizeStorePath = path.join(sizeEnv.dir, 'themes.json');
    const sizeObj = JSON.parse(fs.readFileSync(sizeStorePath, 'utf8'));
    const skinC = sizeObj.skins.find(function (t) { return t.id === 'diy-size-c'; });
    const skinA = sizeObj.skins.find(function (t) { return t.id === 'diy-size-a'; });
    const skinB = sizeObj.skins.find(function (t) { return t.id === 'diy-size-b'; });
    const sizeEnvelope = function (list) {
      return JSON.stringify({ version: 1, updatedAt: '2026-01-01T00:00:00.000Z', skins: list });
    };
    const sizeC = Buffer.byteLength(sizeEnvelope([skinC]), 'utf8');
    const sizeA = Buffer.byteLength(sizeEnvelope([skinA]), 'utf8');
    const sizeB = Buffer.byteLength(sizeEnvelope([skinB]), 'utf8');
    const sizeCap = Math.floor((sizeC + Math.min(sizeA, sizeB)) / 2);
    expect('setup: test store cap sits between the small and padded single-skin stores',
      sizeC < sizeCap && sizeCap < Math.min(sizeA, sizeB) && sizeCap > 1024,
      'C ' + sizeC + ' A ' + sizeA + ' B ' + sizeB + ' cap ' + sizeCap);
    fs.writeFileSync(sizeStorePath, sizeEnvelope([skinA, skinB]), 'utf8');
    const cappedVault = startVault(sizeEnv, { QWEN_SKIN_VAULT_MAX_STORE_BYTES: String(sizeCap) });
    handles.push(cappedVault);
    const sizeReady = await waitReady(cappedVault);
    expect('an existing store above the configured cap still loads all skins (no truncation)',
      sizeReady.count === 2, 'count ' + sizeReady.count);
    const sizeBoot = await bootBody(sizeEnv.port, sizeEnv.token);
    expect('both over-cap existing skins remain intact in /boot',
      sizeBoot.includes('diy-size-a') && sizeBoot.includes('diy-size-b'), 'boot payload missing an existing skin');
    const sizeBefore = fs.readFileSync(sizeStorePath);
    rr = await postImport(sizeEnv.port, sizeEnv.token, manifestFor('size-c', 'Size Skin C'));
    expect('import that would exceed the total store cap returns a clear error bridge message',
      rr.status === 200 && rr.body.includes('"type":"error"') && rr.body.includes('"action":"import"') &&
      rr.body.includes('大小上限') && rr.body.includes('未保存'),
      'status ' + rr.status + ' body ' + rr.body.slice(0, 280));
    expect('store-size error payload stays free of absolute paths',
      !rr.body.includes(sizeEnv.root) && !rr.body.includes(sizeEnv.dir), 'error payload leaks a path');
    let sizePing = await pingBody(sizeEnv.port, sizeEnv.token);
    const sizeBootAfter = await bootBody(sizeEnv.port, sizeEnv.token);
    expect('rejected over-cap import leaves memory, /boot and store bytes unchanged',
      sizePing.count === 2 && sizeBootAfter.includes('diy-size-a') && sizeBootAfter.includes('diy-size-b') &&
      !sizeBootAfter.includes('diy-size-c') && fs.readFileSync(sizeStorePath).equals(sizeBefore),
      'count ' + sizePing.count);
    expect('rejected over-cap import leaves no temp files',
      tempFilesIn(sizeEnv.dir).length === 0, 'left ' + tempFilesIn(sizeEnv.dir).join(', '));
    rr = await postDelete(sizeEnv.port, sizeEnv.token, 'diy-size-a');
    expect('delete is allowed while the store is over the cap',
      rr.status === 200 && rr.body.includes('"type":"deleted"') && rr.body.includes('"id":"diy-size-a"'),
      'status ' + rr.status + ' body ' + rr.body.slice(0, 240));
    const sizeAfterDelete = fs.statSync(sizeStorePath).size;
    sizePing = await pingBody(sizeEnv.port, sizeEnv.token);
    expect('delete shrinks the over-cap store to one skin and the remaining store is still above the cap',
      sizePing.count === 1 && sizeAfterDelete > sizeCap,
      'count ' + sizePing.count + ' storeBytes ' + sizeAfterDelete + ' cap ' + sizeCap);
    rr = await postImport(sizeEnv.port, sizeEnv.token, manifestFor('size-c', 'Size Skin C'));
    expect('import stays refused while the remaining store is above the cap',
      rr.status === 200 && rr.body.includes('"type":"error"') && rr.body.includes('大小上限'),
      'status ' + rr.status + ' body ' + rr.body.slice(0, 240));
    rr = await postDelete(sizeEnv.port, sizeEnv.token, 'diy-size-b');
    expect('second delete of the over-cap store succeeds and empties it',
      rr.status === 200 && rr.body.includes('"type":"deleted"') && rr.body.includes('"skins":[]'),
      'status ' + rr.status + ' body ' + rr.body.slice(0, 240));
    rr = await postImport(sizeEnv.port, sizeEnv.token, manifestFor('size-c', 'Size Skin C'));
    expect('the small import succeeds once the store is back under the cap and reports replaced=false',
      rr.status === 200 && rr.body.includes('"type":"imported"') && rr.body.includes('"replaced":false') &&
      rr.body.includes('"id":"diy-size-c"'),
      'status ' + rr.status + ' body ' + rr.body.slice(0, 260));

    console.log('\n== legacy uppercase token key still readable and deletable ==');
    const legacyEnv = await makeVaultEnv(tmp, 'legacy-uppercase-token');
    const legacyStorePath = path.join(legacyEnv.dir, 'themes.json');
    fs.writeFileSync(legacyStorePath, JSON.stringify({
      version: 1,
      updatedAt: new Date().toISOString(),
      skins: [{
        id: 'diy-legacy-upper-token',
        custom: true,
        name: 'Legacy Upper Token',
        tokens: { '--ty-Legacy-Upper': '#ffffff' }
      }]
    }), 'utf8');
    const legacyVault = startVault(legacyEnv);
    handles.push(legacyVault);
    const legacyReady = await waitReady(legacyVault);
    expect('a legacy store with an uppercase token key still loads (no revalidation/truncation on read)',
      legacyReady.count === 1, 'count ' + legacyReady.count);
    const legacyBoot = await bootBody(legacyEnv.port, legacyEnv.token);
    expect('legacy uppercase token key is still served by /boot',
      legacyBoot.includes('diy-legacy-upper-token') && legacyBoot.includes('--ty-Legacy-Upper'),
      'legacy skin missing from /boot');
    r = await postDelete(legacyEnv.port, legacyEnv.token, 'diy-legacy-upper-token');
    expect('legacy skin with an uppercase token key can still be deleted',
      r.status === 200 && r.body.includes('"type":"deleted"') && r.body.includes('"skins":[]'),
      'status ' + r.status + ' body ' + r.body.slice(0, 200));
    const legacySaved = JSON.parse(fs.readFileSync(legacyStorePath, 'utf8'));
    expect('legacy delete persists an empty store',
      Array.isArray(legacySaved.skins) && legacySaved.skins.length === 0,
      'store ' + JSON.stringify(legacySaved.skins));

    console.log('\n== vault internals: MIME / magic / payload caps ==');
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const jpegBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);
    const webpBytes = Buffer.from('RIFF\x00\x00\x00\x00WEBP', 'latin1');
    const svgBytes = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'utf8');
    let unitAsset = await vault.dataUrl({ mime: 'image/png', blob: blobOf(pngBytes, 'image/png') }, 'wallpaper');
    expect('vault dataUrl accepts PNG with matching magic',
      typeof unitAsset === 'string' && unitAsset.indexOf('data:image/png;base64,') === 0 &&
      Buffer.from(unitAsset.split(',')[1], 'base64').equals(pngBytes),
      'got ' + String(unitAsset).slice(0, 60));
    unitAsset = await vault.dataUrl({ mime: 'image/jpeg', blob: blobOf(jpegBytes, 'image/jpeg') }, 'wallpaper');
    expect('vault dataUrl accepts JPEG with matching magic',
      typeof unitAsset === 'string' && unitAsset.indexOf('data:image/jpeg;base64,') === 0,
      'got ' + String(unitAsset).slice(0, 60));
    unitAsset = await vault.dataUrl({ mime: 'image/webp', blob: blobOf(webpBytes, 'image/webp') }, 'wallpaper');
    expect('vault dataUrl accepts WebP with matching magic',
      typeof unitAsset === 'string' && unitAsset.indexOf('data:image/webp;base64,') === 0,
      'got ' + String(unitAsset).slice(0, 60));
    expect('vault dataUrl skips a slot with no blob', (await vault.dataUrl(null, 'wallpaper')) === undefined,
      'missing blob not skipped');
    let unitErr = await expectReject('vault dataUrl rejects image/svg+xml even for valid SVG bytes', function () {
      return vault.dataUrl({ mime: 'image/svg+xml', blob: blobOf(svgBytes, 'image/svg+xml') }, 'wallpaper');
    }, '类型不受支持');
    expect('SVG rejection message stays path-free',
      !!unitErr && !unitErr.message.includes(tmp) && !unitErr.message.includes('http'),
      'message ' + (unitErr && unitErr.message));
    await expectReject('vault dataUrl rejects image/gif (the importer never produces GIF)', function () {
      return vault.dataUrl({ mime: 'image/gif', blob: blobOf(Buffer.from('GIF89a....', 'latin1'), 'image/gif') }, 'wallpaper');
    }, '类型不受支持');
    await expectReject('vault dataUrl rejects declared PNG whose bytes are SVG', function () {
      return vault.dataUrl({ mime: 'image/png', blob: blobOf(svgBytes, 'image/png') }, 'wallpaper');
    }, '不是有效的 PNG / JPEG / WebP 图片');
    await expectReject('vault dataUrl rejects declared PNG whose magic is JPEG', function () {
      return vault.dataUrl({ mime: 'image/png', blob: blobOf(jpegBytes, 'image/png') }, 'wallpaper');
    }, '魔数与声明的 MIME 不一致');
    await expectReject('vault dataUrl rejects non-canonical image/jpg MIME', function () {
      return vault.dataUrl({ mime: 'image/jpg', blob: blobOf(jpegBytes, 'image/jpg') }, 'wallpaper');
    }, '类型不受支持');
    const bigPng = Buffer.alloc(vault.limits.MAX_ASSET_BYTES + 1);
    pngBytes.copy(bigPng, 0);
    await expectReject('vault dataUrl rejects a blob above the 6 MB per-asset cap', function () {
      return vault.dataUrl({ mime: 'image/png', blob: blobOf(bigPng, 'image/png') }, 'wallpaper');
    }, '6 MB 单图上限');

    const fakeManifest = manifestFor('unit-theme', 'Unit Theme');
    unitErr = await expectReject('themeFromPack rejects an SVG bundled asset before anything is stored', function () {
      return vault.themeFromPack({
        manifest: fakeManifest,
        swatch: { accent: '#ffcc66' },
        bundledAssets: [{ slots: ['wallpaper'], mime: 'image/svg+xml', blob: blobOf(svgBytes, 'image/svg+xml') }]
      }, 'unit.zip');
    }, '类型不受支持');
    const builtTheme = await vault.themeFromPack({
      manifest: fakeManifest,
      swatch: { accent: '#ffcc66' },
      bundledAssets: [{ slots: ['wallpaper'], mime: 'image/png', blob: blobOf(pngBytes, 'image/png') }]
    }, 'unit.zip');
    expect('themeFromPack still builds a valid theme with a PNG wallpaper',
      builtTheme.id === 'diy-unit-theme' && builtTheme.wallpaperSrc.indexOf('data:image/png;base64,') === 0,
      'theme ' + JSON.stringify(builtTheme).slice(0, 160));
    expect('themeFromPack output passes the independent validator',
      vault.validateTheme(builtTheme) === builtTheme, 'validator did not accept the theme');

    const unitTheme = function (overrides) {
      const theme = {
        id: 'diy-unit-theme',
        custom: true,
        isCustom: true,
        name: 'Unit Theme',
        subtitle: 'Unit Subtitle',
        badge: 'DIY · Unit',
        ground: 'dark',
        description: 'Unit description',
        accent: '#e5b969',
        kicker: 'DIY · Unit Theme',
        tagline: 'Unit tagline',
        tokens: { '--ty-theme-primary': '#e5b969' },
        defaults: { surfaceOpacity: 0.82, wpOpacity: 0.9, radiusStyle: 'soft', particles: true },
        intro: { style: 'porcelain', kicker: 'K', title: 'T', line: 'L', focus: { x: 0.5, y: 0.5 } },
        particle: { type: 'stardust', colors: ['#e5b969', '#ffffff'], count: 28 },
        accentPresets: ['#e5b969'],
        mascotLines: ['hello'],
        sourceName: 'unit.json',
        importedAt: new Date().toISOString()
      };
      return Object.assign(theme, overrides || {});
    };
    expect('validateTheme accepts a fully valid theme', vault.validateTheme(unitTheme()) !== null,
      'validator rejected a valid theme');
    const textLimits = vault.limits.THEME_TEXT_LIMITS;
    for (const field of Object.keys(textLimits)) {
      const over = {};
      over[field] = 'x'.repeat(textLimits[field] + 1);
      expectThrow('validateTheme rejects overlong field "' + field + '"' + ' (limit ' + textLimits[field] + ')', function () {
        vault.validateTheme(unitTheme(over));
      }, '字段 "' + field + '" 超过 ' + textLimits[field]);
    }
    const introLimits = vault.limits.INTRO_TEXT_LIMITS;
    for (const field of Object.keys(introLimits)) {
      const overIntro = Object.assign({}, unitTheme().intro);
      overIntro[field] = 'x'.repeat(introLimits[field] + 1);
      expectThrow('validateTheme rejects overlong intro.' + field + ' (limit ' + introLimits[field] + ')', function () {
        const t = unitTheme();
        t.intro = overIntro;
        vault.validateTheme(t);
      }, '字段 "intro.' + field + '" 超过 ' + introLimits[field]);
    }
    const withEnglishIntro = unitTheme();
    withEnglishIntro.intro = Object.assign({}, withEnglishIntro.intro, {
      kickerEn: 'e'.repeat(introLimits.kickerEn),
      titleEn: 't'.repeat(introLimits.titleEn),
      lineEn: 'l'.repeat(introLimits.lineEn)
    });
    expect('validateTheme accepts the importer\'s optional English intro fields at their caps',
      vault.validateTheme(withEnglishIntro) === withEnglishIntro, 'English intro fields rejected');
    const badCrops = unitTheme();
    badCrops.intro = Object.assign({}, badCrops.intro, { crops: [{ x: 0.5, y: 0.5, z: 2 }] });
    expectThrow('validateTheme rejects malformed intro.crops', function () { vault.validateTheme(badCrops); }, 'intro.crops');
    const badDefault = unitTheme();
    badDefault.defaults = Object.assign({}, badDefault.defaults, { wpOpacity: 2 });
    expectThrow('validateTheme rejects out-of-range defaults', function () { vault.validateTheme(badDefault); }, 'defaults.wpOpacity');

    const tokenOverflow = {};
    for (let i = 0; i <= vault.limits.MAX_TOKENS; i++) tokenOverflow['--ty-extra-' + i] = '#ffffff';
    const tokensCountTheme = unitTheme();
    tokensCountTheme.tokens = tokenOverflow;
    expectThrow('validateTheme rejects more than MAX_TOKENS tokens', function () {
      vault.validateTheme(tokensCountTheme);
    }, 'Token 数量超过上限（最多 ' + vault.limits.MAX_TOKENS + ' 个）');
    const tokensKeyTheme = unitTheme();
    tokensKeyTheme.tokens = Object.assign({}, tokensKeyTheme.tokens);
    tokensKeyTheme.tokens['--ty-' + 'k'.repeat(vault.limits.MAX_TOKEN_KEY)] = '#ffffff';
    expectThrow('validateTheme rejects an overlong or invalid token key', function () {
      vault.validateTheme(tokensKeyTheme);
    }, 'Token 键名不合法');
    const lowercaseKeysTheme = unitTheme();
    lowercaseKeysTheme.tokens = Object.assign({}, lowercaseKeysTheme.tokens, {
      '--ty-custom-1': '#ffffff',
      '--qw-custom-2': '#ffffff'
    });
    expect('validateTheme accepts lowercase --ty-*/--qw-* token keys',
      vault.validateTheme(lowercaseKeysTheme) === lowercaseKeysTheme, 'lowercase token keys rejected');
    const uppercaseKeyTheme = unitTheme();
    uppercaseKeyTheme.tokens = Object.assign({}, uppercaseKeyTheme.tokens);
    uppercaseKeyTheme.tokens['--ty-Primary'] = '#ffffff';
    expectThrow('validateTheme rejects an uppercase token key ("--ty-Primary")', function () {
      vault.validateTheme(uppercaseKeyTheme);
    }, 'Token 键名不合法');
    const tokensValueTheme = unitTheme();
    tokensValueTheme.tokens = Object.assign({}, tokensValueTheme.tokens);
    tokensValueTheme.tokens['--ty-long'] = 'v'.repeat(vault.limits.MAX_TOKEN_VALUE + 1);
    expectThrow('validateTheme rejects an overlong token value', function () {
      vault.validateTheme(tokensValueTheme);
    }, '超过 ' + vault.limits.MAX_TOKEN_VALUE + ' 字符上限');
    const tokensCssTheme = unitTheme();
    tokensCssTheme.tokens = Object.assign({}, tokensCssTheme.tokens);
    tokensCssTheme.tokens['--ty-bad'] = 'red;background:url(https://example.test/a)';
    expectThrow('validateTheme rejects forbidden CSS / external URLs in a token value', function () {
      vault.validateTheme(tokensCssTheme);
    }, '含禁止的 CSS');

    const tooManyLines = [];
    for (let i = 0; i <= vault.limits.MAX_MASCOT_LINES; i++) tooManyLines.push('line ' + i);
    const linesCountTheme = unitTheme();
    linesCountTheme.mascotLines = tooManyLines;
    expectThrow('validateTheme rejects too many mascotLines', function () {
      vault.validateTheme(linesCountTheme);
    }, '挂件台词最多 ' + vault.limits.MAX_MASCOT_LINES + ' 条');
    const longLineTheme = unitTheme();
    longLineTheme.mascotLines = ['x'.repeat(vault.limits.MAX_MASCOT_LINE + 1)];
    expectThrow('validateTheme rejects an overlong mascot line', function () {
      vault.validateTheme(longLineTheme);
    }, '挂件台词格式无效或超过 ' + vault.limits.MAX_MASCOT_LINE + ' 字符上限');

    const tooManyPresets = [];
    for (let i = 0; i <= vault.limits.MAX_ACCENT_PRESETS; i++) tooManyPresets.push('#ffffff');
    const presetsTheme = unitTheme();
    presetsTheme.accentPresets = tooManyPresets;
    expectThrow('validateTheme rejects too many accentPresets', function () {
      vault.validateTheme(presetsTheme);
    }, '强调色预设最多 ' + vault.limits.MAX_ACCENT_PRESETS + ' 个');
    const badPresetTheme = unitTheme();
    badPresetTheme.accentPresets = ['red;background:url(https://example.test/a)'];
    expectThrow('validateTheme rejects a non-color accentPresets value', function () {
      vault.validateTheme(badPresetTheme);
    }, '强调色预设必须');

    const tooManyParticleColors = unitTheme();
    tooManyParticleColors.particle = { type: 'stardust', colors: new Array(vault.limits.MAX_PARTICLE_COLORS + 1).fill('#ffffff'), count: 10 };
    expectThrow('validateTheme rejects too many particle colors', function () {
      vault.validateTheme(tooManyParticleColors);
    }, '粒子颜色最多 ' + vault.limits.MAX_PARTICLE_COLORS + ' 个');
    const badParticleColor = unitTheme();
    badParticleColor.particle = { type: 'stardust', colors: ['url(https://example.test/a)'], count: 10 };
    expectThrow('validateTheme rejects a non-color particle color', function () {
      vault.validateTheme(badParticleColor);
    }, '粒子颜色必须');

    const svgTheme = unitTheme();
    svgTheme.wallpaperSrc = 'data:image/svg+xml;base64,' + svgBytes.toString('base64');
    expectThrow('validateTheme rejects an SVG data URL already present in a theme', function () {
      vault.validateTheme(svgTheme);
    }, 'Data URL');
    const gifTheme = unitTheme();
    gifTheme.wallpaperSrc = 'data:image/gif;base64,' + Buffer.from('GIF89a....', 'latin1').toString('base64');
    expectThrow('validateTheme rejects a GIF data URL', function () {
      vault.validateTheme(gifTheme);
    }, 'Data URL');
    const goodAssetTheme = unitTheme();
    goodAssetTheme.wallpaperSrc = 'data:image/png;base64,' + pngBytes.toString('base64');
    expect('validateTheme accepts a valid PNG data URL',
      vault.validateTheme(goodAssetTheme) === goodAssetTheme, 'valid PNG data URL rejected');
    const mismatchTheme = unitTheme();
    mismatchTheme.wallpaperSrc = 'data:image/png;base64,' + jpegBytes.toString('base64');
    expectThrow('validateTheme rejects a data URL whose magic does not match its MIME', function () {
      vault.validateTheme(mismatchTheme);
    }, '魔数与声明的 MIME 不一致');

    console.log('\n== page error sanitizer ==');
    const SANITIZE_FALLBACK = 'GENERIC';
    expect('sanitizer flags Windows drive paths',
      vault.sanitizePageError(new Error('rename C:\\Users\\Alice\\themes.json failed'), SANITIZE_FALLBACK) === SANITIZE_FALLBACK,
      'drive path not redacted');
    expect('sanitizer flags forward-slash drive paths',
      vault.sanitizePageError(new Error('rename C:/Users/Alice/themes.json failed'), SANITIZE_FALLBACK) === SANITIZE_FALLBACK,
      'forward drive path not redacted');
    expect('sanitizer flags POSIX absolute paths',
      vault.sanitizePageError(new Error("ENOENT: open '/home/alice/.qwen/vault/themes.json'"), SANITIZE_FALLBACK) === SANITIZE_FALLBACK,
      'POSIX path not redacted');
    expect('sanitizer flags UNC paths',
      vault.sanitizePageError(new Error('rename \\\\server\\share\\themes.json failed'), SANITIZE_FALLBACK) === SANITIZE_FALLBACK,
      'UNC path not redacted');
    expect('sanitizer flags root-relative Windows paths',
      vault.sanitizePageError(new Error('bad path \\Users\\Alice\\file.png'), SANITIZE_FALLBACK) === SANITIZE_FALLBACK,
      'root-relative Windows path not redacted');
    expect('sanitizer flags file URLs',
      vault.sanitizePageError(new Error('open file:///C:/Users/Alice/themes.json'), SANITIZE_FALLBACK) === SANITIZE_FALLBACK,
      'file URL not redacted');
    expect('sanitizer flags http/https URLs',
      vault.sanitizePageError(new Error('see https://example.test/a/b'), SANITIZE_FALLBACK) === SANITIZE_FALLBACK,
      'URL not redacted');
    expect('sanitizer flags ".." traversal paths',
      vault.sanitizePageError(new Error('bad path ../secret.png'), SANITIZE_FALLBACK) === SANITIZE_FALLBACK,
      'traversal path not redacted');
    expect('sanitizer flags home-directory paths',
      vault.sanitizePageError(new Error('open ~/vault/themes.json'), SANITIZE_FALLBACK) === SANITIZE_FALLBACK,
      'home path not redacted');
    expect('sanitizer preserves helpful package-relative validation messages',
      vault.sanitizePageError(new Error('图片素材 "assets/wallpaper.png" 超过 6 MB 单图上限'), SANITIZE_FALLBACK) ===
      '图片素材 "assets/wallpaper.png" 超过 6 MB 单图上限', 'helpful message was replaced');
    expect('sanitizer preserves the locked-store wording',
      vault.sanitizePageError(new Error('皮肤仓库文件无法读取（EISDIR），已停止写入以保护原文件'), SANITIZE_FALLBACK).includes('已停止写入'),
      'lock wording was replaced');
    expect('sanitizer turns empty errors into the fallback',
      vault.sanitizePageError(new Error(''), SANITIZE_FALLBACK) === SANITIZE_FALLBACK, 'empty error not replaced');
    expect('sanitizer caps overly long messages',
      vault.sanitizePageError(new Error('x'.repeat(1000)), SANITIZE_FALLBACK).length === vault.limits.MAX_PAGE_ERROR_CHARS,
      'long message not capped');

    console.log('\nVault auth checks passed.');
  } finally {
    for (const handle of handles) {
      try { await stopVault(handle); } catch (e) { /* cleanup best effort */ }
    }
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* temp cleanup best effort */ }
  }
}

main().catch(function (err) {
  console.error('FAIL ' + (err && err.message || err));
  process.exitCode = 1;
});
