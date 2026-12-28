#!/usr/bin/env node
/* Starts skin-vault.cjs on a random loopback port with isolated temp storage
 * and verifies token / Host / Origin / Referer checks, the authenticated
 * POST /delete round trip, and that the old state-changing GET /delete stays
 * 404.  Additional isolated instances cover malformed request targets (must be
 * 400 without killing the service), token-file validation, EADDRINUSE exiting
 * nonzero without probing the port occupant, corrupt-store quarantine, a
 * locked store that refuses writes, and write-failure memory consistency.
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

function startVault(env) {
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
    }),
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

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qwen-skin-vault-test-'));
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
