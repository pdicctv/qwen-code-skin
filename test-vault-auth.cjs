#!/usr/bin/env node
/* Starts skin-vault.cjs on a random loopback port with isolated temp storage
 * and verifies token / Host / Origin / Referer checks, the authenticated
 * POST /delete round trip, and that the old state-changing GET /delete stays
 * 404.  No network access beyond 127.0.0.1. */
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

    console.log('\nVault auth checks passed.');
  } finally {
    if (child.exitCode === null) {
      child.kill();
      await Promise.race([new Promise(function (resolve) { child.once('exit', resolve); }), sleep(2000)]);
    }
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* temp cleanup best effort */ }
  }
}

main().catch(function (err) {
  console.error('FAIL ' + (err && err.message || err));
  process.exitCode = 1;
});
