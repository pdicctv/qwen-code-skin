#!/usr/bin/env node
'use strict';
/* Isolated UI regression harness for the qwen-code-skin frontend.
 * - Serves the repo's current qwen-skin.css/js/ambient.js to local fixtures.
 * - Drives headless Edge through CDP with real key events where focus matters.
 * - Never launches Qwen Code Desktop and never writes to the repo.
 *
 * Run:  node test-ui/run-ui-tests.cjs [filter]   (Node 22+, Edge or Chrome)
 * Filters: selectors a11y prefs vault drag layout dock fallback   (default: all)
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const REPO = process.env.QWEN_SKIN_REPO || path.resolve(__dirname, '..');
const FIX = __dirname;
const BROWSER_CANDIDATES = [
  process.env.QWEN_SKIN_EDGE,
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
].filter(Boolean);
const EDGE = BROWSER_CANDIDATES.find(p => fs.existsSync(p));
const PORT = Number(process.env.QWEN_SKIN_FIXTURE_PORT || 18765);
const DEBUG_PORT = Number(process.env.QWEN_SKIN_CDP_PORT || 9334);
const ORIGIN = 'http://127.0.0.1:' + PORT;
const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const ICON_SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#5b5ce6"/></svg>');

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.gif': 'image/gif' };

function startServer() {
  const server = http.createServer((req, res) => {
    try {
      const u = new URL(req.url, ORIGIN);
      const pn = decodeURIComponent(u.pathname);
      if (pn === '/boot' || pn === '/import') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end('<!doctype html><html><head><meta charset="utf-8"><title>vault stub</title></head><body>vault stub' +
          '<script>window.__vaultPost=function(m){parent.postMessage(m,location.origin);};</script></body></html>');
        return;
      }
      if (pn === '/favicon.ico') { res.writeHead(204); res.end(); return; }
      if (pn.startsWith('/assets/')) {
        const isSvg = /\.svg$/i.test(pn);
        res.writeHead(200, { 'Content-Type': isSvg ? 'image/svg+xml' : 'image/png', 'Cache-Control': 'no-store' });
        res.end(isSvg ? ICON_SVG : PNG_1X1);
        return;
      }
      let base, rel;
      if (pn.startsWith('/repo/')) { base = REPO; rel = pn.slice(6); }
      else if (pn.startsWith('/fixture/')) { base = FIX; rel = pn.slice(9); }
      else { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('not found'); return; }
      const file = path.resolve(base, rel);
      if (file !== base && !file.startsWith(base + path.sep)) { res.writeHead(403); res.end('forbidden'); return; }
      if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('not found: ' + rel); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      fs.createReadStream(file).pipe(res);
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end(String(e && e.stack || e));
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(PORT, '127.0.0.1', () => resolve(server));
  });
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

class CDP {
  constructor(wsUrl) { this.wsUrl = wsUrl; this.id = 0; this.pending = new Map(); this.events = []; this.ws = null; }
  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', ev => {
      let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m.id && this.pending.has(m.id)) {
        const p = this.pending.get(m.id); this.pending.delete(m.id);
        if (m.error) p.reject(new Error(m.error.message + ' ' + JSON.stringify(m.error.data || '')));
        else p.resolve(m.result);
      } else if (m.method) this.events.push(m);
    });
  }
  send(method, params) {
    return new Promise((resolve, reject) => {
      const id = ++this.id;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
  }
  close() { try { this.ws.close(); } catch (e) {} }
}

async function launchBrowser() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'qs-ui-fixture-edge-'));
  const proc = spawn(EDGE, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--disable-background-networking', '--disable-component-update', '--disable-sync',
    '--metrics-recording-only', '--mute-audio', '--disable-features=Translate,MediaRouter',
    '--remote-debugging-port=' + DEBUG_PORT, '--user-data-dir=' + profile, '--window-size=1280,960', 'about:blank'
  ], { stdio: 'ignore' });
  const versionUrl = 'http://127.0.0.1:' + DEBUG_PORT + '/json/version';
  let info = null;
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(versionUrl); if (r.ok) { info = await r.json(); break; } } catch (e) { /* retry */ }
    await sleep(100);
  }
  if (!info) throw new Error('Edge CDP endpoint did not start');
  return { proc, profile };
}

async function newPage(browser) {
  const r = await fetch('http://127.0.0.1:' + DEBUG_PORT + '/json/new?about:blank', { method: 'PUT' });
  const target = await r.json();
  const cdp = new CDP(target.webSocketDebuggerUrl);
  await cdp.connect();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Page.bringToFront');
  try { await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }); } catch (e) { /* older builds */ }
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 960, deviceScaleFactor: 1, mobile: false });
  /* GitHub's Windows runners have Windows animations disabled, which makes
   * the browser report prefers-reduced-motion: reduce and legitimately stops
   * ambient particles.  Pin the media feature so canvas-draw assertions test
   * the same motion-enabled path on CI and local machines. */
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  cdp.targetId = target.id;
  return cdp;
}

async function closePage(cdp) {
  const exc = (cdp.events || []).filter(e => e.method === 'Runtime.exceptionThrown');
  check('no uncaught page exceptions', exc.length === 0, exc.slice(0, 2).map(e => e.params && e.params.exceptionDetails && (e.params.exceptionDetails.exception && e.params.exceptionDetails.exception.description || e.params.exceptionDetails.text)));
  cdp.close();
  try { await fetch('http://127.0.0.1:' + DEBUG_PORT + '/json/close/' + cdp.targetId); } catch (e) { /* ignore */ }
}

async function evaluate(cdp, expression, awaitPromise = true) {
  const out = await cdp.send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true, userGesture: true });
  if (out.exceptionDetails) {
    const d = out.exceptionDetails;
    throw new Error('page exception: ' + (d.exception && d.exception.description || d.text) + '\n' + (d.stackTrace ? JSON.stringify(d.stackTrace) : ''));
  }
  return out.result && out.result.value;
}

async function waitFor(cdp, expr, timeout = 6000, label) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try { if (await evaluate(cdp, '!!(' + expr + ')')) return true; } catch (e) { /* page may be navigating */ }
    await sleep(40);
  }
  throw new Error('waitFor timeout: ' + (label || expr));
}

async function goto(cdp, url) {
  await cdp.send('Page.navigate', { url });
  await waitFor(cdp, "document.readyState === 'complete'", 8000, 'load ' + url);
}

async function waitApp(cdp) {
  await waitFor(cdp, "document.readyState === 'complete' && !!document.querySelector('#qwen-skin-dock') && !!document.querySelector('#qwen-skin-modal .qs-dialog')", 8000, 'skin UI');
  await sleep(140);
}

const KEY = {
  tab: { key: 'Tab', code: 'Tab', vk: 9, modifiers: 0 },
  shiftTab: { key: 'Tab', code: 'Tab', vk: 9, modifiers: 8 },
  escape: { key: 'Escape', code: 'Escape', vk: 27, modifiers: 0 },
  panel: { key: 'K', code: 'KeyK', vk: 75, modifiers: 10 },       // Ctrl+Shift+K
  hideUI: { key: 'H', code: 'KeyH', vk: 72, modifiers: 10 },      // Ctrl+Shift+H
  blossom: { key: '~', code: 'Backquote', vk: 192, modifiers: 10 }, // Ctrl+Shift+~
  dockReset: { key: 'R', code: 'KeyR', vk: 82, modifiers: 3 },     // Ctrl+Alt+R
  hotkeyJ: { key: 'J', code: 'KeyJ', vk: 74, modifiers: 10 }      // Ctrl+Shift+J
};
async function press(cdp, spec, wait = 40) {
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: spec.key, code: spec.code, windowsVirtualKeyCode: spec.vk, nativeVirtualKeyCode: spec.vk, modifiers: spec.modifiers });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: spec.key, code: spec.code, windowsVirtualKeyCode: spec.vk, nativeVirtualKeyCode: spec.vk, modifiers: spec.modifiers });
  await sleep(wait);
}

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
  console.log((ok ? '  PASS ' : '  FAIL ') + name + (detail !== undefined ? '  [' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) + ']' : ''));
  return !!ok;
}
const approxColor = (a, b) => a && b && a.length === b.length;

/* ====================================================================== */
/* A. stable welcome selectors                                            */
/* ====================================================================== */
async function testSelectors(server) {
  console.log('\n== A. stable welcome selectors ==');
  const cdp = await newPage();
  try {
    await goto(cdp, ORIGIN + '/fixture/fixture-selectors.html');
    const probe = `(() => {
      const norm = document.getElementById('welcome-normal');
      const brand = document.getElementById('welcome-brand');
      const decoy = document.getElementById('decoy');
      const cs = (el, p) => getComputedStyle(el, p || null);
      function info(header) {
        const row = header.firstElementChild;
        const lastSpan = row.querySelector('span:last-child');
        const firstSpan = row.querySelector('span:first-child');
        return {
          paddingTop: cs(header).paddingTop, gap: cs(header).gap,
          before: cs(header, '::before').content, after: cs(header, '::after').content,
          rowFont: cs(row).fontSize, rowLine: cs(row).lineHeight, rowFamily: cs(row).fontFamily,
          beforeWhiteSpace: cs(header, '::before').whiteSpace,
          lastSpanImage: cs(lastSpan).backgroundImage, lastSpanFill: cs(lastSpan).webkitTextFillColor,
          lastSpanClip: cs(lastSpan).backgroundClip,
          lastSpanAfter: cs(lastSpan, '::after').content,
          firstSpanImage: firstSpan ? cs(firstSpan).backgroundImage : null,
          firstSpanAfter: firstSpan ? cs(firstSpan, '::after').content : null
        };
      }
      const drow = decoy.firstElementChild, dtitle = drow.firstElementChild;
      return {
        normal: info(norm), brand: info(brand),
        decoy: { headerPad: cs(decoy).paddingTop, headerBefore: cs(decoy, '::before').content, rowFont: cs(drow).fontSize, titleAfter: cs(dtitle, '::after').content, titleImage: cs(dtitle).backgroundImage },
        lang: document.documentElement.getAttribute('data-qs-lang')
      };
    })()`;
    const desktop = await evaluate(cdp, probe);
    check('normal header gets padding-top 22px + gap 12px', desktop.normal.paddingTop === '22px' && desktop.normal.gap === '12px', desktop.normal.paddingTop + ' / ' + desktop.normal.gap);
    check('normal header ::before shows kicker', desktop.normal.before.includes('KICKER TEXT'), desktop.normal.before);
    check('normal header ::after shows tagline', desktop.normal.after.includes('TAGLINE TEXT'), desktop.normal.after);
    check('normal titleRow (first child div) is 40px/50px serif', desktop.normal.rowFont === '40px' && desktop.normal.rowLine === '50px' && /Palatino/.test(desktop.normal.rowFamily), desktop.normal.rowFont + ' / ' + desktop.normal.rowLine);
    check('normal title (last span) gets gradient text fill', desktop.normal.lastSpanImage.includes('linear-gradient') && /rgba\(0, 0, 0, 0\)|transparent/.test(desktop.normal.lastSpanFill) && desktop.normal.lastSpanClip.includes('text'), desktop.normal.lastSpanImage.slice(0, 60) + ' | fill=' + desktop.normal.lastSpanFill);
    check('zh title suffix on last span', desktop.normal.lastSpanAfter.includes('千问大小姐'), desktop.normal.lastSpanAfter);
    check('prefix span is NOT styled as title', desktop.normal.firstSpanImage === 'none' && !desktop.normal.firstSpanAfter.includes('千问大小姐'), desktop.normal.firstSpanImage + ' / ' + desktop.normal.firstSpanAfter);
    check('brandOnly header/row/title styled identically', desktop.brand.paddingTop === '22px' && desktop.brand.rowFont === '40px' && desktop.brand.rowLine === '50px' && desktop.brand.lastSpanImage.includes('linear-gradient') && desktop.brand.lastSpanAfter.includes('千问大小姐'), { rowFont: desktop.brand.rowFont, lastSpanAfter: desktop.brand.lastSpanAfter });
    check('old 13krd decoy is untouched', desktop.decoy.headerPad === '0px' && desktop.decoy.rowFont !== '40px' && desktop.decoy.titleAfter === 'none' && desktop.decoy.titleImage === 'none', desktop.decoy);

    const en = await evaluate(cdp, `(() => { const h = document.documentElement; h.setAttribute('data-qs-lang','en'); const t = document.querySelector('#welcome-normal .titleRow span:last-child'); const b = document.querySelector('#welcome-brand .titleRow span:last-child'); const r = { normal: getComputedStyle(t,'::after').content, brand: getComputedStyle(b,'::after').content }; h.setAttribute('data-qs-lang','zh'); return r; })()`);
    check('en title suffix = Lady Qwen (normal + brandOnly)', en.normal.includes('Lady Qwen') && en.brand.includes('Lady Qwen'), en);

    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 600, height: 900, deviceScaleFactor: 1, mobile: false });
    await sleep(80);
    const mobile = await evaluate(cdp, probe);
    check('mobile <=760px: titleRow 30px/38px, kicker wraps', mobile.normal.rowFont === '30px' && mobile.normal.rowLine === '38px' && mobile.normal.beforeWhiteSpace === 'normal', mobile.normal.rowFont + ' / ' + mobile.normal.rowLine + ' / ' + mobile.normal.beforeWhiteSpace);
    check('mobile <=760px: brandOnly + decoy still correct', mobile.brand.rowFont === '30px' && mobile.decoy.headerPad === '0px', { brand: mobile.brand.rowFont, decoy: mobile.decoy.headerPad });
  } finally { await closePage(cdp); }
}

/* ====================================================================== */
/* C. modal focus trap + restore focus                                    */
/* ====================================================================== */
const ACTIVE_INFO = `(() => {
  const a = document.activeElement;
  const m = document.getElementById('qwen-skin-modal');
  const d = m && m.querySelector('.qs-dialog');
  const cls = a && typeof a.className === 'string' ? a.className : '';
  const attr = n => (a && a.getAttribute ? a.getAttribute(n) : '') || '';
  const cs = a && a.nodeType === 1 ? getComputedStyle(a) : null;
  return {
    modalHidden: m ? m.hidden : null,
    inside: !!(d && a && d.contains(a)), isDialog: a === d,
    tag: a ? a.tagName : '', id: a ? (a.id || '') : '', cls, pref: attr('data-pref'), type: a ? (a.type || '') : '',
    hotkey: attr('data-hotkey-action'), choice: attr('data-pref-choice'), role: attr('role'),
    summary: !!(a && a.tagName === 'SUMMARY'),
    text: ((a && a.textContent) || '').trim().slice(0, 36),
    hidden: !!(cs && cs.display === 'none')
  };
})()`;

async function testA11y(server) {
  console.log('\n== C. modal accessibility (real CDP Tab/Shift+Tab/Escape/hotkeys) ==');
  const cdp = await newPage();
  const A = () => evaluate(cdp, ACTIVE_INFO);
  const q = expr => evaluate(cdp, expr);
  try {
    await goto(cdp, ORIGIN + '/fixture/fixture-a11y.html');
    await waitApp(cdp);
    /* Registered after the skin booted, so this window-capture listener runs
       after the skin's handler and can observe defaultPrevented. */
    await q(`(() => {
      window.__tabLog = [];
      window.addEventListener('keydown', function (e) {
        if (e.key !== 'Tab' && e.key !== 'Escape') return;
        var a = document.activeElement;
        window.__tabLog.push({ key: e.key, shift: e.shiftKey, prevented: e.defaultPrevented, repeat: e.repeat,
          active: a ? (a.id || (typeof a.className === 'string' ? a.className : '') || a.tagName) : null });
      }, true);
      return true;
    })()`);
    const initial = await q(`(() => { const m = document.getElementById('qwen-skin-modal'); const d = m.querySelector('.qs-dialog'); return { hidden: m.hidden, role: d.getAttribute('role'), modal: d.getAttribute('aria-modal'), tabindex: d.getAttribute('tabindex'), label: d.getAttribute('aria-labelledby'), hasLabel: !!document.getElementById(d.getAttribute('aria-labelledby')) }; })()`);
    check('dialog has role/aria-modal/tabindex/aria-labelledby', initial.hidden === true && initial.role === 'dialog' && initial.modal === 'true' && initial.tabindex === '-1' && initial.hasLabel === true, initial);

    // open with the global hotkey from a visible host control
    await q(`document.getElementById('host-input').focus(); document.activeElement.id`);
    await press(cdp, KEY.panel, 90);
    let s = await A();
    check('panel hotkey opens; focus lands on close button inside dialog', s.modalHidden === false && s.inside && /\bqs-close\b/.test(s.cls), s);

    // wrap from first -> last and last -> first with details collapsed
    await q(`document.querySelector('#qwen-skin-modal .qs-close').focus()`);
    await press(cdp, KEY.shiftTab, 30);
    s = await A();
    check('Shift+Tab at first focusable wraps to last (#qs-toggle-skin)', s.inside && s.id === 'qs-toggle-skin', s);
    await press(cdp, KEY.tab, 30);
    s = await A();
    check('Tab at last focusable wraps to first (close button)', s.inside && /\bqs-close\b/.test(s.cls), s);

    // full cycle with studio + hotkey drawers open
    await q(`(() => { document.getElementById('qs-studio').open = true; document.getElementById('qs-hotkeys').open = true; document.querySelector('#qwen-skin-modal .qs-close').focus(); window.__tabLog.length = 0; return true; })()`);
    const seq = [];
    for (let i = 0; i < 55; i++) { await press(cdp, KEY.tab, 12); seq.push(await A()); }
    const tabLog = await q(`window.__tabLog.map(x => ({ key: x.key, prevented: x.prevented, active: x.active }))`);
    check('55 Tab presses never leave the dialog', seq.every(x => x.inside && x.modalHidden === false), { outside: seq.filter(x => !x.inside || x.modalHidden).slice(0, 2) });
    check('every Tab keydown was defaultPrevented', tabLog.length >= 55 && tabLog.every(x => x.prevented === true), { count: tabLog.length, notPrevented: tabLog.filter(x => !x.prevented).slice(0, 3) });
    check('Tab reaches range sliders inside <details>', seq.some(x => x.pref === 'wpOpacity' && x.type === 'range'), seq.filter(x => x.pref === 'wpOpacity').length);
    check('Tab reaches hotkey buttons + summaries', seq.some(x => x.hotkey === 'hotkeyPanel') && seq.some(x => x.summary), { hotkeys: seq.filter(x => x.hotkey).length, summaries: seq.filter(x => x.summary).length });
    check('hidden file input and hidden paste textarea are skipped', !seq.some(x => x.id === 'qs-import-file' || x.id === 'qs-diy-paste-text'), seq.filter(x => x.id === 'qs-import-file' || x.id === 'qs-diy-paste-text').length);
    const closeKey = x => /\bqs-close\b/.test(x.cls);
    const wrapAt = seq.findIndex(closeKey);
    const keyOf = x => [x.tag, x.id, x.cls, x.pref, x.hotkey, x.choice, x.text].join('|');
    const cycleLen = wrapAt + 1;
    check('focus wraps around and continues the cycle from the first control',
      wrapAt > 5 && seq[wrapAt + 1] && keyOf(seq[wrapAt + 1]) === keyOf(seq[0]), { wrapAt, cycleLen, afterWrap: seq[wrapAt + 1] && keyOf(seq[wrapAt + 1]), first: keyOf(seq[0]) });

    await q(`document.querySelector('#qwen-skin-modal .qs-close').focus()`);
    await press(cdp, KEY.shiftTab, 30);
    s = await A();
    check('with drawers open, Shift+Tab still wraps first -> last (#qs-toggle-skin)', s.inside && s.id === 'qs-toggle-skin', s);

    // focus on dialog container itself
    await q(`document.querySelector('#qwen-skin-modal .qs-dialog').focus()`);
    await press(cdp, KEY.tab, 30);
    s = await A();
    check('Tab from dialog container goes to first control', s.inside && /\bqs-close\b/.test(s.cls), s);
    await q(`document.querySelector('#qwen-skin-modal .qs-dialog').focus()`);
    await press(cdp, KEY.shiftTab, 30);
    s = await A();
    check('Shift+Tab from dialog container goes to last control', s.inside && s.id === 'qs-toggle-skin', s);

    // capturing-hotkey mode must not be swallowed by the trap
    await q(`document.querySelector('[data-hotkey-action="hotkeyHideUI"]').click()`);
    await sleep(40);
    let cap = await q(`(() => { const a = document.activeElement; return { capturing: /qs-listening/.test(a.className), action: a.getAttribute('data-hotkey-action'), status: document.getElementById('qs-hotkey-status').textContent, modalHidden: document.getElementById('qwen-skin-modal').hidden }; })()`);
    check('hotkey capture mode starts', cap.capturing && cap.action === 'hotkeyHideUI' && cap.modalHidden === false, cap);
    await press(cdp, KEY.tab, 60);
    s = await A();
    let capAfterTab = await q(`(() => ({ status: document.getElementById('qs-hotkey-status').textContent, listening: document.querySelectorAll('.qs-listening').length, hideUIKey: document.querySelector('[data-hotkey-action="hotkeyHideUI"]').textContent, activeHotkey: document.activeElement.getAttribute('data-hotkey-action'), modalHidden: document.getElementById('qwen-skin-modal').hidden }))()`);
    check('Tab during capture is recorded as a hotkey, not trapped', s.modalHidden === false && s.hotkey === 'hotkeyHideUI' && capAfterTab.hideUIKey === 'Tab' && capAfterTab.listening === 0, capAfterTab);
    check('recording Tab does not escape or close the panel', s.inside && capAfterTab.modalHidden === false, s);
    // Escape cancels capture without closing the panel
    await q(`document.querySelector('[data-hotkey-action="hotkeyPanel"]').click()`);
    await sleep(30);
    await press(cdp, KEY.escape, 60);
    const capAfterEsc = await q(`(() => ({ modalHidden: document.getElementById('qwen-skin-modal').hidden, listening: document.querySelectorAll('.qs-listening').length, status: document.getElementById('qs-hotkey-status').textContent, panelKey: document.querySelector('[data-hotkey-action="hotkeyPanel"]').textContent, active: document.querySelector('.qs-dialog').contains(document.activeElement) }))()`);
    check('Escape cancels recording and leaves the panel open', capAfterEsc.modalHidden === false && capAfterEsc.listening === 0 && capAfterEsc.active, capAfterEsc);
    // restore default hotkeys (Tab-bound Hide UI would otherwise intercept the trap tests)
    await q(`document.querySelector('[data-hotkey-reset]').click()`);
    await sleep(40);
    const reset = await q(`(() => ({ hideUI: document.querySelector('[data-hotkey-action="hotkeyHideUI"]').textContent, panel: document.querySelector('[data-hotkey-action="hotkeyPanel"]').textContent, blossom: document.querySelector('[data-hotkey-action="hotkeyBlossom"]').textContent, dockReset: document.querySelector('[data-hotkey-action="hotkeyDockReset"]').textContent }))()`);
    check('reset shortcuts restores defaults', reset.panel === 'Ctrl + Shift + K' && reset.hideUI === 'Ctrl + Shift + H' && reset.blossom === 'Ctrl + Shift + ~' && reset.dockReset === 'Ctrl + Alt + R', reset);

    // Escape closes and restores focus to the visible opener (host textarea)
    await press(cdp, KEY.escape, 80);
    s = await A();
    check('Escape closes the panel and restores focus to the opener', s.modalHidden === true && s.id === 'host-input', s);

    // a) opener hidden while open -> fallback to visible dock
    await q(`document.getElementById('host-input').style.display = ''; document.getElementById('host-input').focus();`);
    await press(cdp, KEY.panel, 90);
    await q(`document.getElementById('host-input').style.display = 'none'`);
    await press(cdp, KEY.escape, 80);
    s = await A();
    check('hidden opener falls back to the visible dock', s.modalHidden === true && s.id === 'qwen-skin-dock', s);

    // b) hideDock -> fallback skips hidden dock and picks the blossom launcher
    await q(`document.getElementById('host-input').style.display = ''; document.getElementById('host-input').focus();`);
    await press(cdp, KEY.panel, 90);
    await q(`document.querySelector('[data-pref="hideDock"]').click()`);
    await sleep(50);
    const hideDockState = await q(`(() => ({ root: document.documentElement.className, dock: getComputedStyle(document.getElementById('qwen-skin-dock')).display, quick: getComputedStyle(document.getElementById('qwen-skin-quick')).display, modalHidden: document.getElementById('qwen-skin-modal').hidden }))()`);
    check('hideDock hides dock, shows quick launcher', /qs-hide-dock/.test(hideDockState.root) && hideDockState.dock === 'none' && hideDockState.quick === 'flex', hideDockState);
    await q(`document.getElementById('host-input').style.display = 'none'`);
    await press(cdp, KEY.escape, 80);
    s = await A();
    check('hidden opener + hidden dock falls back to visible quick/✿', s.modalHidden === true && s.id === 'qwen-skin-quick', s);

    // c) hideDock + hideBlossom + no mascot -> nothing focusable, never hidden dock
    await q(`document.getElementById('host-input').style.display = ''; document.getElementById('host-input').focus();`);
    await press(cdp, KEY.panel, 90);
    await press(cdp, KEY.blossom, 60);
    const allHidden = await q(`(() => ({ root: document.documentElement.className, dock: getComputedStyle(document.getElementById('qwen-skin-dock')).display, quick: getComputedStyle(document.getElementById('qwen-skin-quick')).display, mascotHidden: document.getElementById('qwen-skin-mascot').hidden }))()`);
    check('hide blossom hotkey hides quick when dock hidden; mascot stays hidden', /qs-hide-blossom/.test(allHidden.root) && allHidden.dock === 'none' && allHidden.quick === 'none' && allHidden.mascotHidden === true, allHidden);
    await q(`document.getElementById('host-input').style.display = 'none'`);
    await press(cdp, KEY.escape, 80);
    s = await A();
    check('with all triggers hidden no hidden trigger receives focus (lands on body)', s.modalHidden === true && s.tag === 'BODY' && s.id === '', s);

    // d) mascot fallback
    await q(`document.getElementById('host-input').style.display = ''; document.getElementById('host-input').focus();`);
    await press(cdp, KEY.panel, 90);
    await q(`document.querySelector('[data-qs-action="reset-prefs"]').click()`);
    await sleep(60);
    await q(`document.querySelector('[data-pref-choice="mascotMode"][data-value="chibi"]').click()`);
    await sleep(220);
    await q(`document.querySelector('[data-pref="hideDock"]').click()`);
    await sleep(50);
    await press(cdp, KEY.blossom, 60);
    const mascotState = await q(`(() => { const m = document.getElementById('qwen-skin-mascot'); const b = m.querySelector('.qs-mascot-btn'); const r = b.getBoundingClientRect(); return { root: document.documentElement.className, mascotHidden: m.hidden, dock: getComputedStyle(document.getElementById('qwen-skin-dock')).display, quick: getComputedStyle(document.getElementById('qwen-skin-quick')).display, btnW: Math.round(r.width), btnH: Math.round(r.height) }; })()`);
    check('mascot chibi visible while dock + quick are hidden', /qs-hide-dock/.test(mascotState.root) && /qs-hide-blossom/.test(mascotState.root) && mascotState.mascotHidden === false && mascotState.dock === 'none' && mascotState.quick === 'none' && mascotState.btnW > 0 && mascotState.btnH > 0, mascotState);
    await q(`document.getElementById('host-input').style.display = 'none'`);
    await press(cdp, KEY.escape, 80);
    s = await A();
    check('hidden opener falls back to visible mascot button', s.modalHidden === true && /\bqs-mascot-btn\b/.test(s.cls), s);

    // e) no opener (body focus) + visible triggers -> dock
    await q(`(() => { document.getElementById('host-input').style.display = ''; document.querySelector('[data-qs-action="reset-prefs"]').click(); return true; })()`);
    // open from body focus after resetting prefs while panel is hidden (click requires reopening; do it via API impossible)
    await q(`document.activeElement && document.activeElement.blur && document.activeElement.blur(); true`);
    await press(cdp, KEY.panel, 30);
    try { await waitFor(cdp, "document.querySelector('.qs-dialog').contains(document.activeElement)", 900); } catch (e) { /* asserted below */ }
    const openedFromBody = await A();
    check('body-focused hotkey open still focuses close button', openedFromBody.modalHidden === false && openedFromBody.inside && /\bqs-close\b/.test(openedFromBody.cls), openedFromBody);
    await press(cdp, KEY.escape, 80);
    s = await A();
    check('no opener falls back to the visible dock', s.modalHidden === true && s.id === 'qwen-skin-dock', s);
  } finally { await closePage(cdp); }
}

/* ====================================================================== */
/* F + H + D. slider fast path, wallpaper blur class, light contrast      */
/* ====================================================================== */
async function testPrefs(server) {
  console.log('\n== F. slider fast path / H. wallpaper blur / D. light-ground contrast ==');
  const cdp = await newPage();
  const q = expr => evaluate(cdp, expr);
  let widget;
  try {
    await goto(cdp, ORIGIN + '/fixture/fixture-prefs.html');
    await waitApp(cdp);
    const boot = await q(`(() => {
      const root = document.documentElement, wp = document.querySelector('#qwen-skin-layer .qs-wallpaper');
      return { rootClass: root.className, blurClass: root.classList.contains('qs-wp-blur'), wpFilter: getComputedStyle(wp).filter,
        wpBlurVar: root.style.getPropertyValue('--qs-wp-blur'), theme: root.getAttribute('data-qwen-skin'), ground: root.getAttribute('data-qs-ground'),
        layerCanvases: document.querySelectorAll('#qwen-skin-layer canvas').length };
    })()`);
    check('boot (wpBlur=0): no .qs-wp-blur class, computed filter is saturate(1.05) only', !boot.blurClass && boot.wpFilter === 'saturate(1.05)', boot);
    const amb = await q(`(() => { var c = document.querySelector('#qwen-skin-layer canvas.qs-ambient'); return { init: window.__ambientInitArgs, flags: window.__ambientFlags.slice(), api: ['init','configure','burst','setFlags','pause'].filter(function (k) { return typeof window.AmbientEngine[k] === 'function'; }), dataAmbient: document.getElementById('qwen-skin-layer').getAttribute('data-ambient'), canvas: c ? { w: c.width, h: c.height } : null }; })()`);
    check('ambient engine: initialized with root+under only (no detached over canvas), full API present', amb.init && amb.init.hasRoot === true && amb.init.hasUnder === true && amb.init.hasOver === false && amb.api.length === 5, amb);
    check('ambient engine: configured from the active theme (stardust canvas sized to the viewport)', amb.dataAmbient === 'stardust' && amb.canvas && amb.canvas.w > 0 && amb.canvas.h > 0 && amb.flags.some(f => f.particles === true && f.trail === false && f.bursts === false && f.parallax === undefined), amb);
    const apiCall = await q(`(() => { try { window.AmbientEngine.burst(10, 10, { power: 1 }); window.AmbientEngine.pause(true); window.AmbientEngine.pause(false); return 'ok'; } catch (e) { return String(e); } })()`);
    check('ambient engine: burst()/pause() remain callable without an over canvas', apiCall === 'ok', apiCall);
    const countPixels = `(() => { var c = document.querySelector('#qwen-skin-layer canvas.qs-ambient'); var d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; var n = 0; for (var i = 3; i < d.length; i += 4) if (d[i]) n++; return n; })()`;
    await sleep(650);
    const painted = await q(countPixels);
    check('ambient engine actually renders stardust pixels on the under canvas', painted > 0, painted);

    await q(`document.getElementById('qwen-skin-dock').click(); true`);
    await waitFor(cdp, `document.getElementById('qwen-skin-modal').hidden === false`, 1500);
    await sleep(80);
    await q(`document.getElementById('qs-studio').open = true; true`);
    await sleep(40);
    /* Read final computed values without waiting out the 0.45s filter/opacity
       transitions on the wallpaper. */
    await q(`document.querySelector('#qwen-skin-layer .qs-wallpaper').style.transition = 'none'; true`);

    // particle toggle still reaches the ambient engine (canvas effect kept)
    await q(`(() => { window.__ambientFlags.length = 0; document.querySelector('[data-pref="particlesEnabled"]').click(); return true; })()`);
    await sleep(80);
    const ambOff = await q(`(() => ({ checked: document.querySelector('[data-pref="particlesEnabled"]').checked, flags: window.__ambientFlags.slice(), rootClass: document.documentElement.className }))()`);
    const paintedOff = await q(countPixels);
    await q(`document.querySelector('[data-pref="particlesEnabled"]').click(); true`);
    await sleep(650);
    const ambOn = await q(`(() => ({ checked: document.querySelector('[data-pref="particlesEnabled"]').checked, flags: window.__ambientFlags.slice() }))()`);
    const paintedOn = await q(countPixels);
    check('particles toggle off -> AmbientEngine.setFlags particles:false (trail/bursts off, no parallax flag)', ambOff.checked === false && ambOff.flags.some(f => f.particles === false && f.trail === false && f.bursts === false && f.parallax === undefined), ambOff);
    check('particles toggle off clears the ambient canvas', paintedOff === 0, paintedOff);
    check('particles toggle back on -> AmbientEngine.setFlags particles:true', ambOn.checked === true && ambOn.flags.some(f => f.particles === true && f.trail === false && f.bursts === false), ambOn);
    check('particles toggle back on resumes drawing on the ambient canvas', paintedOn > 0, paintedOn);

    // ---------- H: wallpaper blur only when wpBlur > 0 ----------
    const h0 = await q(`(() => {
      const root = document.documentElement, wp = document.querySelector('#qwen-skin-layer .qs-wallpaper');
      return { filter: getComputedStyle(wp).filter, cls: root.classList.contains('qs-wp-blur'), readout: document.querySelector('[data-readout="wpBlur"]').textContent, val: document.querySelector('[data-pref="wpBlur"]').value };
    })()`);
    await q(`(() => { const el = document.querySelector('[data-pref="wpBlur"]'); el.value = '4'; el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await sleep(40);
    const h4 = await q(`(() => {
      const root = document.documentElement, wp = document.querySelector('#qwen-skin-layer .qs-wallpaper');
      return { filter: getComputedStyle(wp).filter, cls: root.classList.contains('qs-wp-blur'), readout: document.querySelector('[data-readout="wpBlur"]').textContent, val: document.querySelector('[data-pref="wpBlur"]').value, blurVar: root.style.getPropertyValue('--qs-wp-blur') };
    })()`);
    await q(`(() => { const el = document.querySelector('[data-pref="wpBlur"]'); el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await sleep(40);
    await q(`(() => { const el = document.querySelector('[data-pref="wpBlur"]'); el.value = '0'; el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await sleep(40);
    const hBack = await q(`(() => {
      const root = document.documentElement, wp = document.querySelector('#qwen-skin-layer .qs-wallpaper');
      return { filter: getComputedStyle(wp).filter, cls: root.classList.contains('qs-wp-blur'), readout: document.querySelector('[data-readout="wpBlur"]').textContent, val: document.querySelector('[data-pref="wpBlur"]').value, blurVar: root.style.getPropertyValue('--qs-wp-blur') };
    })()`);
    await q(`(() => { document.querySelector('[data-pref="wpBlur"]').dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await sleep(30);
    check('wpBlur 0: computed filter saturate(1.05), no blur class', !h0.cls && h0.filter === 'saturate(1.05)', h0);
    check('wpBlur 4: .qs-wp-blur added, filter saturate(1.05) blur(4px), readout synced on input', h4.cls && h4.filter.includes('saturate(1.05)') && h4.filter.includes('blur(4px)') && h4.readout === '4 px' && h4.blurVar === '4px', h4);
    check('wpBlur back to 0: blur removed, readout 0 px', !hBack.cls && hBack.filter === 'saturate(1.05)' && hBack.readout === '0 px' && hBack.blurVar === '0px', hBack);

    // ---------- F: instrument the panel, then drive sliders ----------
    await q(`(() => {
      window.__muts = []; window.__propLog = [];
      window.__mo = new MutationObserver(function (list) { for (var i = 0; i < list.length; i++) window.__muts.push(list[i]); });
      window.__mo.observe(document.getElementById('qwen-skin-modal'), { subtree: true, childList: true, characterData: true, attributes: true });
      window.__origSetProperty = CSSStyleDeclaration.prototype.setProperty;
      CSSStyleDeclaration.prototype.setProperty = function (n, v, p) { window.__propLog.push([n, v, p]); return window.__origSetProperty.call(this, n, v, p); };
      window.__snap = function () {
        var root = document.documentElement, modal = document.getElementById('qwen-skin-modal');
        var vars = {};
        ['--qs-wp-opacity','--qs-wp-blur','--qs-wp-min','--qs-wp-max','--qs-wp-breathe-dur','--qs-wp-x','--qs-scrim-opacity','--qs-mascot-opacity','--qs-mascot-scale','--qs-surf-side-1','--qs-surf-side-2','--qs-surf-side-3','--qs-surf-input-1','--qs-surf-input-2','--qs-message-opacity'].forEach(function (k) { vars[k] = root.style.getPropertyValue(k); });
        var quick = document.getElementById('qwen-skin-quick');
        return {
          readouts: Array.prototype.map.call(modal.querySelectorAll('[data-readout]'), function (x) { return [x.getAttribute('data-readout'), x.textContent]; }),
          checks: Array.prototype.map.call(modal.querySelectorAll('input[type="checkbox"][data-pref]'), function (x) { return [x.getAttribute('data-pref'), x.checked]; }),
          pressed: Array.prototype.map.call(modal.querySelectorAll('[data-pref-choice]'), function (x) { return [x.getAttribute('data-pref-choice'), x.getAttribute('data-value'), x.getAttribute('aria-pressed')]; }),
          hotkeys: Array.prototype.map.call(document.querySelectorAll('[data-hotkey-display],[data-hotkey-action]'), function (x) { return x.textContent; }),
          sliders: Array.prototype.map.call(modal.querySelectorAll('input[type="range"][data-pref]'), function (x) { return [x.getAttribute('data-pref'), x.value]; }),
          quickTitle: quick.title, quickAria: quick.getAttribute('aria-label'), rootClass: root.className, vars: vars,
          theme: root.getAttribute('data-qwen-skin'), ground: root.getAttribute('data-qs-ground'), radius: root.getAttribute('data-qs-radius')
        };
      };
      window.__mutsSummary = function () { return window.__muts.map(function (r) { var t = r.target; return { type: r.type, attr: r.attributeName || '', target: (t.id || (typeof t.className === 'string' ? t.className : '') || t.nodeName), parent: (t.parentElement && (t.parentElement.id || (typeof t.parentElement.className === 'string' ? t.parentElement.className : '') || t.parentElement.tagName)) || '', readout: (t.getAttribute && t.getAttribute('data-readout')) || (t.parentElement && t.parentElement.getAttribute && t.parentElement.getAttribute('data-readout')) || '' }; }); };
      return true;
    })()`);
    widget = await q(`window.__snap()`);
    await q(`(() => { window.__muts.length = 0; window.__propLog.length = 0; var el = document.getElementById('qwen-skin-modal').querySelector('[data-pref="wpOpacity"]'); el.value = '63'; el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await sleep(35);
    const fast = await q(`(() => { var root = document.documentElement; var modal = document.getElementById('qwen-skin-modal'); return { readout: modal.querySelector('[data-readout="wpOpacity"]').textContent, rootVar: root.style.getPropertyValue('--qs-wp-opacity'), wpOpacityComputed: getComputedStyle(document.querySelector('#qwen-skin-layer .qs-wallpaper')).opacity, muts: window.__mutsSummary(), props: window.__propLog.slice(), snap: window.__snap() }; })()`);
    const otherReadoutsUnchanged = fast.snap.readouts.filter(x => x[0] !== 'wpOpacity').every(x => widget.readouts.some(y => y[0] === x[0] && y[1] === x[1]));
    const otherSlidersUnchanged = fast.snap.sliders.filter(x => x[0] !== 'wpOpacity').every(x => widget.sliders.some(y => y[0] === x[0] && y[1] === x[1]));
    const otherVarsUnchanged = Object.keys(widget.vars).filter(k => k !== '--qs-wp-opacity').every(k => widget.vars[k] === fast.snap.vars[k]);
    check('input: readout + CSS var + computed opacity update', fast.readout === '63%' && fast.rootVar === '0.63' && fast.wpOpacityComputed === '0.63', { readout: fast.readout, rootVar: fast.rootVar, computed: fast.wpOpacityComputed });
    check('input: only --qs-wp-opacity is written (single setProperty call)', fast.props.length === 1 && fast.props[0][0] === '--qs-wp-opacity' && fast.props[0][1] === '0.63', fast.props);
    const onlyReadoutMut = fast.muts.length > 0 && fast.muts.every(m => (m.type === 'childList' || m.type === 'characterData') && m.readout === 'wpOpacity');
    check('input: panel DOM mutations are limited to the wpOpacity readout', onlyReadoutMut, fast.muts);
    check('input: unrelated vars, controls, readouts, hotkeys and quick tip are untouched', otherVarsUnchanged && otherReadoutsUnchanged && otherSlidersUnchanged && JSON.stringify(fast.snap.checks) === JSON.stringify(widget.checks) && JSON.stringify(fast.snap.pressed) === JSON.stringify(widget.pressed) && JSON.stringify(fast.snap.hotkeys) === JSON.stringify(widget.hotkeys) && fast.snap.quickTitle === widget.quickTitle && fast.snap.quickAria === widget.quickAria && fast.snap.rootClass === widget.rootClass, { otherVarsUnchanged, otherReadoutsUnchanged, otherSlidersUnchanged });
    check('input: full syncPrefsUI did not run (no aria-pressed/hotkey DOM churn)', !fast.muts.some(m => m.attr === 'aria-pressed' || /hotkey/.test(m.parent) || /hotkey/.test(m.target)), fast.muts);

    // drag sequence: several input events, no change yet
    await q(`(() => { window.__muts.length = 0; window.__propLog.length = 0; var el = document.querySelector('[data-pref="wpOpacity"]'); [60, 55, 50].forEach(function (v) { el.value = String(v); el.dispatchEvent(new Event('input', { bubbles: true })); }); return true; })()`);
    await sleep(35);
    const drag = await q(`(() => { var root = document.documentElement; var r = document.querySelector('[data-readout="wpOpacity"]').textContent; var v = root.style.getPropertyValue('--qs-wp-opacity'); var c = getComputedStyle(document.querySelector('#qwen-skin-layer .qs-wallpaper')).opacity; var muts = window.__mutsSummary(); var props = window.__propLog.map(function (x) { return x[0]; }); return { readout: r, rootVar: v, computed: c, muts: muts, props: props }; })()`);
    check('drag inputs 60/55/50: final readout 50%, root var 0.5, computed opacity 0.5', drag.readout === '50%' && drag.rootVar === '0.5' && drag.computed === '0.5', { readout: drag.readout, rootVar: drag.rootVar, computed: drag.computed });
    check('drag inputs only write the wpOpacity var and readout', drag.props.length === 3 && drag.props.every(p => p === '--qs-wp-opacity') && drag.muts.every(m => (m.type === 'childList' || m.type === 'characterData') && m.readout === 'wpOpacity'), { props: drag.props, muts: drag.muts });

    // change at the end of the drag: full applyPrefs/syncPrefsUI + persistence
    await q(`(() => { window.__muts.length = 0; window.__propLog.length = 0; var el = document.querySelector('[data-pref="wpOpacity"]'); el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await sleep(320);
    const endDrag = await q(`(() => {
      var root = document.documentElement;
      var prefsLocal = null, prefsCookie = null;
      try { prefsLocal = JSON.parse(localStorage.getItem('qwen-code-skin.prefs') || 'null'); } catch (e) {}
      document.cookie.split('; ').forEach(function (part) { var idx = part.indexOf('='); if (idx > 0 && part.slice(0, idx) === 'qwen-code-skin.prefs') { try { prefsCookie = JSON.parse(decodeURIComponent(part.slice(idx + 1))); } catch (e) {} } });
      return { props: window.__propLog.map(function (x) { return x[0]; }), mutCount: window.__muts.length, readout: document.querySelector('[data-readout="wpOpacity"]').textContent, val: document.querySelector('[data-pref="wpOpacity"]').value, rootVar: root.style.getPropertyValue('--qs-wp-opacity'), prefsLocal: prefsLocal && { wpOpacity: prefsLocal.wpOpacity, wpBlur: prefsLocal.wpBlur }, prefsCookie: prefsCookie && { wpOpacity: prefsCookie.wpOpacity } };
    })()`);
    check('change event runs the full style pass (many vars, not just wpOpacity)', endDrag.props.length > 10 && endDrag.props.includes('--qs-mascot-opacity') && endDrag.props.includes('--qs-message-opacity'), endDrag.props.slice(0, 16));
    check('slider final state + persistence (localStorage and cookie) = 50', endDrag.readout === '50%' && endDrag.val === '50' && endDrag.rootVar === '0.5' && endDrag.prefsLocal && endDrag.prefsLocal.wpOpacity === 50 && endDrag.prefsCookie && endDrag.prefsCookie.wpOpacity === 50, { readout: endDrag.readout, val: endDrag.val, local: endDrag.prefsLocal, cookie: endDrag.prefsCookie });

    // checkbox path still full sync
    await q(`(() => { window.__muts.length = 0; window.__propLog.length = 0; document.querySelector('[data-pref="parallaxEnabled"]').click(); return true; })()`);
    await sleep(260);
    const cb = await q(`(() => {
      var root = document.documentElement, prefs = null; try { prefs = JSON.parse(localStorage.getItem('qwen-code-skin.prefs') || 'null'); } catch (e) {}
      return { rootClass: root.className, checked: document.querySelector('[data-pref="parallaxEnabled"]').checked, propCount: window.__propLog.length, propNames: window.__propLog.map(function (x) { return x[0]; }), prefValue: prefs && prefs.parallaxEnabled };
    })()`);
    check('checkbox toggles class + persisted value and runs full applyPrefs', /qs-no-parallax/.test(cb.rootClass) && cb.checked === false && cb.prefValue === false && cb.propCount > 10 && cb.propNames.includes('--qs-mascot-scale'), { rootClass: cb.rootClass, checked: cb.checked, prefValue: cb.prefValue, propCount: cb.propCount });
    await q(`document.querySelector('[data-pref="parallaxEnabled"]').click(); true`);
    await sleep(60);

    // choice path still full sync
    await q(`document.querySelector('[data-pref-choice="radiusStyle"][data-value="balanced"]').click(); true`);
    await sleep(60);
    const choice = await q(`(() => { var root = document.documentElement; return { radius: root.getAttribute('data-qs-radius'), pressed: Array.prototype.map.call(document.querySelectorAll('[data-pref-choice="radiusStyle"]'), function (b) { return [b.getAttribute('data-value'), b.getAttribute('aria-pressed')]; }), other: Array.prototype.map.call(document.querySelectorAll('[data-pref-choice="mascotMode"]'), function (b) { return b.getAttribute('aria-pressed'); }) }; })()`);
    check('choice button updates data-qs-radius and all aria-pressed states', choice.radius === 'balanced' && choice.pressed.some(x => x[0] === 'balanced' && x[1] === 'true') && choice.pressed.filter(x => x[1] === 'true').length === 1 && choice.other.join(',') === 'true,false,false', choice);
    await q(`document.querySelector('[data-pref-choice="radiusStyle"][data-value="soft"]').click(); true`);
    await sleep(40);

    // hotkey capture path still full sync
    await q(`document.querySelector('[data-hotkey-action="hotkeyHideUI"]').click(); true`);
    await sleep(30);
    await q(`(() => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', code: 'KeyJ', keyCode: 74, which: 74, ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true })); return true; })()`);
    await sleep(260);
    const hk = await q(`(() => { var prefs = null; try { prefs = JSON.parse(localStorage.getItem('qwen-code-skin.prefs') || 'null'); } catch (e) {} var btn = document.querySelector('[data-hotkey-action="hotkeyHideUI"]'); return { binding: prefs && prefs.hotkeyHideUI, btn: btn.textContent, displays: Array.prototype.map.call(document.querySelectorAll('[data-hotkey-display="hotkeyHideUI"]'), function (x) { return x.textContent; }), listening: document.querySelectorAll('.qs-listening').length }; })()`);
    check('hotkey capture updates binding, button and all displays; saved', hk.binding === 'Ctrl+Shift+KeyJ' && hk.btn === 'Ctrl + Shift + J' && hk.displays.length > 0 && hk.displays.every(x => x === 'Ctrl + Shift + J') && hk.listening === 0, hk);
    await q(`document.querySelector('[data-hotkey-reset]').click(); true`);
    await sleep(60);
    const hkReset = await q(`(() => ({ btn: document.querySelector('[data-hotkey-action="hotkeyHideUI"]').textContent, displays: Array.prototype.map.call(document.querySelectorAll('[data-hotkey-display="hotkeyHideUI"]'), function (x) { return x.textContent; }) }))()`);
    check('hotkey reset restores default display', hkReset.btn === 'Ctrl + Shift + H' && hkReset.displays.every(x => x === 'Ctrl + Shift + H'), hkReset);

    // reset prefs path
    await q(`(() => { var el = document.querySelector('[data-pref="wpOpacity"]'); el.value = '44'; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); var b = document.querySelector('[data-pref="wpBlur"]'); b.value = '3'; b.dispatchEvent(new Event('input', { bubbles: true })); b.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await sleep(50);
    await q(`document.querySelector('[data-qs-action="reset-prefs"]').click(); true`);
    await sleep(80);
    const reset = await q(`(() => {
      var root = document.documentElement, prefs = null; try { prefs = JSON.parse(localStorage.getItem('qwen-code-skin.prefs') || 'null'); } catch (e) {}
      function rd(k) { return document.querySelector('[data-readout="' + k + '"]').textContent; }
      function sv(k) { return document.querySelector('[data-pref="' + k + '"]').value; }
      return { wpOpacityVal: sv('wpOpacity'), wpOpacityReadout: rd('wpOpacity'), wpOpacityVar: root.style.getPropertyValue('--qs-wp-opacity'), wpBlurVal: sv('wpBlur'), wpBlurReadout: rd('wpBlur'), blurClass: root.classList.contains('qs-wp-blur'), surfaceVal: sv('surfaceOpacity'), surfaceReadout: rd('surfaceOpacity'), scrimVal: sv('scrimOpacity'), scrimReadout: rd('scrimOpacity'), wpPosVal: sv('wpPosX'), wpPosReadout: rd('wpPosX'), prefsOpacity: prefs && prefs.wpOpacity, prefsBlur: prefs && prefs.wpBlur };
    })()`);
    check('reset restores velvet defaults and syncs every slider/readout (wpOpacity 92%, wpBlur 0, scrim 62%, pos 60%)', reset.wpOpacityVal === '92' && reset.wpOpacityReadout === '92%' && reset.wpOpacityVar === '0.92' && reset.wpBlurVal === '0' && reset.wpBlurReadout === '0 px' && reset.blurClass === false && reset.surfaceVal === '80' && reset.surfaceReadout === '80%' && reset.scrimVal === '62' && reset.scrimReadout === '62%' && reset.wpPosVal === '60' && reset.wpPosReadout === '60%' && reset.prefsOpacity === 92 && reset.prefsBlur === 0, reset);

    // dark baseline for error colors before switching to light themes
    const darkErr = await q(`(() => { var i = document.getElementById('qs-import-status'), h = document.getElementById('qs-hotkey-status'); i.classList.add('qs-import-error'); h.classList.add('qs-error'); var r = { importColor: getComputedStyle(i).color, hotkeyColor: getComputedStyle(h).color, btnBorder: getComputedStyle(document.querySelector('#qwen-skin-modal .qs-btn:not(.qs-btn-primary):not(.qs-btn-solid)')).borderTopColor, toggleBorder: getComputedStyle(document.querySelector('#qwen-skin-modal .qs-toggle')).borderTopColor }; i.classList.remove('qs-import-error'); h.classList.remove('qs-error'); return r; })()`);
    check('dark theme keeps original error colors (#ff9b9b/#ffb3b3) and faint control borders', darkErr.importColor === 'rgb(255, 155, 155)' && darkErr.hotkeyColor === 'rgb(255, 179, 179)' && darkErr.btnBorder !== darkErr.toggleBorder, darkErr);

    // external theme switch (card click) -> theme defaults + syncPrefsUI
    await q(`document.getElementById('qwen-skin-modal').querySelector('[data-qs-theme="cloud-milktea"]').click(); true`);
    await sleep(340);
    const light = await q(`(() => {
      var root = document.documentElement, modal = document.getElementById('qwen-skin-modal');
      /* Theme cards / hotkey keys / toggles animate border-color for 150-180ms.
         Reading computed style in headless while idle can catch that animation
         mid-flight, so freeze modal transitions for the measurement only. */
      var st = document.createElement('style'); st.id = '__testNoTrans';
      st.textContent = '#qwen-skin-modal *, #qwen-skin-modal *::before, #qwen-skin-modal *::after { transition: none !important; }';
      document.head.appendChild(st);
      function rd(k) { return modal.querySelector('[data-readout="' + k + '"]').textContent; }
      function sv(k) { return modal.querySelector('[data-pref="' + k + '"]').value; }
      var probe = document.createElement('div'); probe.style.cssText = 'position:absolute;left:-9999px;top:0'; probe.style.color = 'var(--qs-line-control)'; document.body.appendChild(probe); var lineColor = getComputedStyle(probe).color; probe.remove();
      var themeProbe = document.createElement('div'); themeProbe.style.cssText = 'position:absolute;left:-9999px;top:0'; themeProbe.style.color = 'var(--ty-text-theme)'; document.body.appendChild(themeProbe); var themeColor = getComputedStyle(themeProbe).color; themeProbe.remove();
      var i = document.getElementById('qs-import-status'), h = document.getElementById('qs-hotkey-status'); i.classList.add('qs-import-error'); h.classList.add('qs-error');
      var skip = document.querySelector('#qwen-skin-intro .qs-intro-skip'), quick = document.getElementById('qwen-skin-quick');
      var pressedCard = modal.querySelector('.qs-theme-card[aria-pressed="true"]');
      var out = {
        theme: root.getAttribute('data-qwen-skin'), ground: root.getAttribute('data-qs-ground'), lineColor: lineColor, themeColor: themeColor,
        colors: {}, pressedCardBorder: getComputedStyle(pressedCard).borderTopColor,
        importColor: getComputedStyle(i).color, hotkeyColor: getComputedStyle(h).color,
        skip: { opacity: getComputedStyle(skip).opacity, color: getComputedStyle(skip).color, bg: getComputedStyle(skip).backgroundColor },
        quickColor: getComputedStyle(quick).color, quickOpacity: getComputedStyle(quick).opacity,
        wpOpacityVal: sv('wpOpacity'), wpOpacityReadout: rd('wpOpacity'), wpOpacityVar: root.style.getPropertyValue('--qs-wp-opacity'),
        surfaceVal: sv('surfaceOpacity'), surfaceReadout: rd('surfaceOpacity'), surfaceVar: root.style.getPropertyValue('--qs-surf-side-1'),
        scrimVal: sv('scrimOpacity'), scrimReadout: rd('scrimOpacity'), wpPosVal: sv('wpPosX'), wpPosReadout: rd('wpPosX'),
        bgBase: getComputedStyle(root).getPropertyValue('--ty-background-base').trim(), primary: getComputedStyle(root).getPropertyValue('--ty-text-primary').trim(), secondary: getComputedStyle(root).getPropertyValue('--ty-text-secondary').trim(), themeToken: getComputedStyle(root).getPropertyValue('--ty-text-theme').trim()
      };
      ['.qs-close', '.qs-theme-card:not([aria-pressed="true"])', '.qs-btn:not(.qs-btn-diy):not(.qs-btn-primary):not(.qs-btn-solid)', '.qs-btn-diy.qs-btn-ghost', '.qs-toggle', '.qs-hotkey-key', '.qs-seg button[aria-pressed="false"]', '.qs-diy'].forEach(function (sel) {
        var el = modal.querySelector(sel); out.colors[sel] = el ? getComputedStyle(el).borderTopColor : 'missing';
      });
      i.classList.remove('qs-import-error'); h.classList.remove('qs-error');
      return out;
    })()`);
    check('theme card switch applies theme defaults and syncs slider/readouts/vars', light.theme === 'cloud-milktea' && light.ground === 'light' && light.wpOpacityVal === '90' && light.wpOpacityReadout === '90%' && light.wpOpacityVar === '0.9' && light.surfaceVal === '82' && light.surfaceReadout === '82%' && light.surfaceVar === '90%' && light.scrimVal === '56' && light.scrimReadout === '56%' && light.wpPosVal === '82' && light.wpPosReadout === '82%', { theme: light.theme, ground: light.ground, wpOpacityVal: light.wpOpacityVal, wpOpacityReadout: light.wpOpacityReadout, wpOpacityVar: light.wpOpacityVar, surfaceVal: light.surfaceVal, surfaceReadout: light.surfaceReadout, surfaceVar: light.surfaceVar, scrimVal: light.scrimVal, wpPosVal: light.wpPosVal });
    const allLightBorders = Object.keys(light.colors).filter(k => light.colors[k] !== 'missing');
    check('light ground: key control borders use the stronger --qs-line-control color', allLightBorders.length === 8 && allLightBorders.every(k => light.colors[k] === light.lineColor), { lineColor: light.lineColor, colors: light.colors });
    check('light ground: selected theme card keeps its full theme-color border', light.pressedCardBorder === light.themeColor && light.pressedCardBorder !== light.lineColor, { pressedCardBorder: light.pressedCardBorder, themeColor: light.themeColor });
    check('light ground: import/hotkey error text switches to dark --qs-error (#c0362c)', light.importColor === 'rgb(192, 54, 44)' && light.hotkeyColor === 'rgb(192, 54, 44)', { importColor: light.importColor, hotkeyColor: light.hotkeyColor });
    check('light ground: intro skip is full-opacity primary text on a porcelain pill', light.skip.opacity === '1' && light.skip.color === 'rgb(29, 31, 64)' && light.skip.bg !== 'rgba(0, 0, 0, 0)', light.skip);
    check('light ground: quick launcher uses full opacity + secondary color', light.quickOpacity === '1' && light.quickColor === 'rgb(71, 77, 120)', { quickColor: light.quickColor, quickOpacity: light.quickOpacity });
    try { const shot = await cdp.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(os.tmpdir(), 'qwen-skin-ui-light-cloud-milktea.png'), Buffer.from(shot.data, 'base64')); } catch (e) { /* screenshot is evidence only */ }

    // second light theme (ink-jade) uses its own tokens for the same overrides
    await q(`document.getElementById('qwen-skin-modal').querySelector('[data-qs-theme="ink-jade"]').click(); true`);
    await sleep(340);
    const jade = await q(`(() => { var root = document.documentElement, modal = document.getElementById('qwen-skin-modal'); var probe = document.createElement('div'); probe.style.cssText = 'position:absolute;left:-9999px'; probe.style.color = 'var(--qs-line-control)'; document.body.appendChild(probe); var line = getComputedStyle(probe).color; probe.remove(); var i = document.getElementById('qs-import-status'); i.classList.add('qs-import-error'); var err = getComputedStyle(i).color; i.classList.remove('qs-import-error'); return { theme: root.getAttribute('data-qwen-skin'), ground: root.getAttribute('data-qs-ground'), line: line, toggleBorder: getComputedStyle(modal.querySelector('.qs-toggle')).borderTopColor, err: err, wpOpacityReadout: modal.querySelector('[data-readout="wpOpacity"]').textContent, wpOpacityVal: modal.querySelector('[data-pref="wpOpacity"]').value }; })()`);
    check('ink-jade light ground: overrides follow its palette', jade.theme === 'ink-jade' && jade.ground === 'light' && jade.toggleBorder === jade.line && jade.err === 'rgb(192, 54, 44)' && jade.wpOpacityVal === '94' && jade.wpOpacityReadout === '94%', jade);

    // dark theme again -> original hardcoded error colors and untouched border fallback
    await q(`document.getElementById('qwen-skin-modal').querySelector('[data-qs-theme="velvet-veil"]').click(); true`);
    await sleep(340);
    const darkAgain = await q(`(() => { var root = document.documentElement, modal = document.getElementById('qwen-skin-modal'); var i = document.getElementById('qs-import-status'), h = document.getElementById('qs-hotkey-status'); i.classList.add('qs-import-error'); h.classList.add('qs-error'); var r = { ground: root.getAttribute('data-qs-ground'), importColor: getComputedStyle(i).color, hotkeyColor: getComputedStyle(h).color, btnBorder: getComputedStyle(modal.querySelector('.qs-btn:not(.qs-btn-diy):not(.qs-btn-primary):not(.qs-btn-solid)')).borderTopColor, toggleBorder: getComputedStyle(modal.querySelector('.qs-toggle')).borderTopColor, lineControl: getComputedStyle(root).getPropertyValue('--qs-line-control').trim() }; i.classList.remove('qs-import-error'); h.classList.remove('qs-error'); return r; })()`);
    check('dark theme not regressed: error colors + separate capsule/heavier borders, no --qs-line-control', darkAgain.ground === 'dark' && darkAgain.importColor === 'rgb(255, 155, 155)' && darkAgain.hotkeyColor === 'rgb(255, 179, 179)' && darkAgain.lineControl === '' && darkAgain.btnBorder !== darkAgain.toggleBorder, darkAgain);
    try { const shot = await cdp.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(os.tmpdir(), 'qwen-skin-ui-dark-velvet-veil.png'), Buffer.from(shot.data, 'base64')); } catch (e) { /* screenshot is evidence only */ }

    // persistence through a page reload
    await q(`(() => { var el = document.querySelector('[data-pref="wpOpacity"]'); el.value = '37'; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await sleep(340);
    const beforeReload = await q(`(() => { var p = null; try { p = JSON.parse(localStorage.getItem('qwen-code-skin.prefs') || 'null'); } catch (e) {} return { wpOpacity: p && p.wpOpacity, theme: document.documentElement.getAttribute('data-qwen-skin') }; })()`);
    check('setting wpOpacity=37 persisted before reload', beforeReload.wpOpacity === 37, beforeReload);
    await goto(cdp, ORIGIN + '/fixture/fixture-prefs.html?keep=1');
    await waitApp(cdp);
    await q(`document.getElementById('qwen-skin-dock').click(); true`);
    await waitFor(cdp, `document.getElementById('qwen-skin-modal').hidden === false`, 1500);
    await sleep(80);
    const reloaded = await q(`(() => { var root = document.documentElement, modal = document.getElementById('qwen-skin-modal'); return { slider: modal.querySelector('[data-pref="wpOpacity"]').value, readout: modal.querySelector('[data-readout="wpOpacity"]').textContent, rootVar: root.style.getPropertyValue('--qs-wp-opacity'), theme: root.getAttribute('data-qwen-skin') }; })()`);
    check('after reload: stored wpOpacity 37 loads into slider/readout/CSS var', reloaded.slider === '37' && reloaded.readout === '37%' && reloaded.rootVar === '0.37' && reloaded.theme === 'velvet-veil', reloaded);
  } finally { await closePage(cdp); }
}

/* ====================================================================== */
/* B + token-key hardening + language rebuild focus                       */
/* ====================================================================== */
async function waitVaultReady(cdp, label) {
  await sleep(180);
  await waitFor(cdp, `(() => { try { var f = document.getElementById('qs-vault-sink'); return !!(f && f.contentWindow && f.contentDocument && f.contentDocument.readyState === 'complete' && typeof f.contentWindow.__vaultPost === 'function' && /\\/boot/.test(f.src)); } catch (e) { return false; } })()`, 5000, label || 'vault iframe ready');
}
async function postVault(cdp, msg) {
  const sent = await evaluate(cdp, `(() => { var f = document.getElementById('qs-vault-sink'); if (!f || !f.contentWindow || typeof f.contentWindow.__vaultPost !== 'function') return false; f.contentWindow.__vaultPost(${JSON.stringify(msg)}); return true; })()`);
  await sleep(140);
  return sent;
}

async function testVault(server) {
  console.log('\n== B. vault import replaced status / token keys / language rebuild ==');
  const cdp = await newPage();
  const q = expr => evaluate(cdp, expr);
  const NS = 'qwen-code-skin-vault';
  const tokens = {
    '--ty-color-primary': '#3366cc', '--ty-text-theme': '#3366cc', '--ty-text-link': '#3366cc',
    '--ty-background-base': '#221133', '--ty-background-card': '#332244', '--ty-background-menu': '#2b1d3a',
    '--ty-background-capsule': '#3a2a4c', '--ty-background-input': '#2a1c3a',
    '--ty-text-primary': '#f5f0ff', '--ty-text-secondary': '#d8cce8', '--ty-text-caption': '#b3a4c7', '--ty-text-on-inverse': '#101020',
    '--ty-line-border': 'rgba(120,100,200,.24)', '--ty-line-capsule': 'rgba(120,100,200,.2)', '--ty-line-heavier': 'rgba(120,100,200,.46)',
    '--ty-test-lower': '#123456', '--qw-test-lower': '#654321', '--TY-Hack': '#ff0000', '--Qw-Upper': '#0000ff'
  };
  const diy = (name) => ({ id: 'diy-test', name: name, ground: 'dark', accent: '#3366cc', tokens: tokens, wallpaperSrc: '', particle: { type: 'stardust', colors: ['#aabbcc'], count: 28 },
    intro: { kicker: 'ZH-KICKER', title: 'ZH-TITLE', line: 'ZH-LINE', subtitle: 'ZH-SUBTITLE', kickerEn: 'EN-KICKER', titleEn: 'EN-TITLE', lineEn: 'EN-LINE' } });
  try {
    await goto(cdp, ORIGIN + '/fixture/fixture-vault.html');
    await waitApp(cdp);
    await waitVaultReady(cdp, 'initial vault');
    await postVault(cdp, { ns: NS, type: 'boot', deskLang: 'zh', skins: [] });
    await q(`document.getElementById('qwen-skin-dock').click(); true`);
    await waitFor(cdp, `document.getElementById('qwen-skin-modal').hidden === false`, 1500);
    await waitVaultReady(cdp, 'vault after openPanel');

    const bootState = await q(`(() => ({ lang: document.documentElement.getAttribute('data-qs-lang'), status: document.getElementById('qs-import-status').textContent, role: document.getElementById('qs-import-status').getAttribute('role') }))()`);
    check('zh boot status is ready-to-import and status has role=status', bootState.lang === 'zh' && bootState.status.includes('可导入兼容原版') && bootState.role === 'status', bootState);

    // first import (replaced: false) -> existing mImported message
    await postVault(cdp, { ns: NS, type: 'imported', id: 'diy-test', name: 'Test Skin', replaced: false, skins: [diy('Test Skin')] });
    const first = await q(`(() => { var root = document.documentElement; return { status: document.getElementById('qs-import-status').textContent, theme: root.getAttribute('data-qwen-skin'), cards: document.querySelectorAll('[data-qs-theme="diy-test"]').length, tyLower: root.style.getPropertyValue('--ty-test-lower'), qwLower: root.style.getPropertyValue('--qw-test-lower'), tyUpper: root.style.getPropertyValue('--TY-Hack'), qwUpper: root.style.getPropertyValue('--Qw-Upper') }; })()`);
    check('replaced=false keeps the original first-import message', first.status === '已导入并启用：Test Skin', first.status);
    check('imported theme applies lowercase tokens and rejects uppercase --TY/--Qw keys', first.theme === 'diy-test' && first.cards === 1 && first.tyLower === '#123456' && first.qwLower === '#654321' && first.tyUpper === '' && first.qwUpper === '', first);

    // replace existing id (replaced: true) -> distinct mReplaced message
    await postVault(cdp, { ns: NS, type: 'imported', id: 'diy-test', name: 'Test Skin 2', replaced: true, skins: [diy('Test Skin 2')] });
    const second = await q(`(() => { var card = document.querySelector('[data-qs-theme="diy-test"]'); return { status: document.getElementById('qs-import-status').textContent, cards: document.querySelectorAll('[data-qs-theme="diy-test"]').length, label: card && card.getAttribute('aria-label') }; })()`);
    check('replaced=true shows the distinct "replaced existing skin" message (zh)', second.status === '已替换同名皮肤并启用：Test Skin 2', second.status);
    check('replacement keeps a single card for the id and updates its name', second.cards === 1 && /Test Skin 2/.test(second.label || ''), second);

    // truthy non-boolean replaced must NOT trigger the replaced message
    await postVault(cdp, { ns: NS, type: 'imported', id: 'diy-test', name: 'Test Skin 3', replaced: 'true', skins: [diy('Test Skin 3')] });
    const truthy = await q(`document.getElementById('qs-import-status').textContent`);
    check('replaced:"true" (string) is not treated as replaced (strict boolean)', truthy === '已导入并启用：Test Skin 3', truthy);

    // language switch via vault boot -> hot rebuild -> English replaced message
    await postVault(cdp, { ns: NS, type: 'boot', deskLang: 'en', skins: [diy('Test Skin 3')] });
    const enBoot = await q(`(() => ({ lang: document.documentElement.getAttribute('data-qs-lang'), title: document.getElementById('qs-skin-title').textContent, status: document.getElementById('qs-import-status').textContent, readouts: document.querySelectorAll('[data-readout]').length, dialog: !!document.querySelector('.qs-dialog') }))()`);
    check('vault boot deskLang=en hot-rebuilds the panel in English', enBoot.lang === 'en' && /Desktop Skin Studio/.test(enBoot.title) && /Loaded 1 custom skin pack/.test(enBoot.status) && enBoot.readouts === 10 && enBoot.dialog, enBoot);
    await postVault(cdp, { ns: NS, type: 'imported', id: 'diy-test', name: 'Test Skin', replaced: true, skins: [diy('Test Skin')] });
    const enReplaced = await q(`document.getElementById('qs-import-status').textContent`);
    check('replaced=true shows the distinct English "Replaced existing skin and applied" message', enReplaced === 'Replaced existing skin and applied: Test Skin', enReplaced);

    // DIY English intro fields are consumed by playIntro via the preview button
    await q(`document.querySelector('[data-qs-action="preview-intro"]').click(); true`);
    await sleep(160);
    const intro = await q(`(() => { var i = document.getElementById('qwen-skin-intro'); return { hidden: i.hidden, playing: i.classList.contains('qs-intro-in'), kicker: i.querySelector('.qs-intro-kicker').textContent, title: i.querySelector('.qs-intro-title').textContent, line: i.querySelector('.qs-intro-line').textContent, modalHidden: document.getElementById('qwen-skin-modal').hidden }; })()`);
    check('DIY English intro: preview shows intro.kickerEn/titleEn/lineEn in English', intro.hidden === false && intro.playing === true && intro.modalHidden === true && intro.kicker === 'EN-KICKER' && intro.title === 'EN-TITLE' && intro.line === 'EN-LINE', intro);
    await q(`document.getElementById('qwen-skin-intro').click(); true`);
    await sleep(680);
    const introClosed = await q(`document.getElementById('qwen-skin-intro').hidden`);
    check('intro closes and hides again', introClosed === true, introClosed);
    await q(`document.getElementById('qwen-skin-dock').click(); true`);
    await waitFor(cdp, `document.getElementById('qwen-skin-modal').hidden === false`, 1500);
    await waitVaultReady(cdp, 'vault after reintro open');
    await sleep(60);

    // language rebuild while panel is open keeps focus inside the new dialog
    await q(`document.querySelector('#qwen-skin-modal .qs-close').focus(); true`);
    const focusBefore = await q(`document.activeElement.className`);
    await postVault(cdp, { ns: NS, type: 'boot', deskLang: 'zh', skins: [diy('Test Skin')] });
    const afterRebuild = await q(`(() => { var a = document.activeElement; var d = document.querySelector('#qwen-skin-modal .qs-dialog'); return { lang: document.documentElement.getAttribute('data-qs-lang'), modalHidden: document.getElementById('qwen-skin-modal').hidden, activeIsDialog: a === d, activeClass: a.className, hasReadout: !!document.querySelector('[data-readout="wpOpacity"]') }; })()`);
    check('language rebuild while open moves focus to the rebuilt dialog (not body/host)', focusBefore === 'qs-close' && afterRebuild.modalHidden === false && afterRebuild.lang === 'zh' && afterRebuild.activeIsDialog === true && afterRebuild.hasReadout === true, { focusBefore, afterRebuild });
    await press(cdp, KEY.tab, 40);
    const afterTab = await evaluate(cdp, ACTIVE_INFO);
    check('Tab after language rebuild resumes the trap at the close button', afterTab.inside && /\bqs-close\b/.test(afterTab.cls) && afterTab.modalHidden === false, afterTab);

    // switching to a built-in theme removes extra custom lowercase tokens, uppercase never applied
    await q(`document.querySelector('#qwen-skin-modal [data-qs-theme="velvet-veil"]').click(); true`);
    await sleep(100);
    const cleaned = await q(`(() => { var root = document.documentElement; return { theme: root.getAttribute('data-qwen-skin'), tyLower: root.style.getPropertyValue('--ty-test-lower'), qwLower: root.style.getPropertyValue('--qw-test-lower'), tyUpper: root.style.getPropertyValue('--TY-Hack'), qwUpper: root.style.getPropertyValue('--Qw-Upper') }; })()`);
    check('switching away removes custom lowercase tokens; uppercase keys never touched root style', cleaned.theme === 'velvet-veil' && cleaned.tyLower === '' && cleaned.qwLower === '' && cleaned.tyUpper === '' && cleaned.qwUpper === '', cleaned);
  } finally { await closePage(cdp); }
}

/* ====================================================================== */
/* E. window drag/drop interception scope                                 */
/* ====================================================================== */
async function testDrag(server) {
  console.log('\n== E. window drag/drop only inside the open DIY drop zone ==');
  const cdp = await newPage();
  const q = expr => evaluate(cdp, expr);
  const NS = 'qwen-code-skin-vault';
  function dragExpr(type, targetSel, opts) {
    opts = opts || {};
    const parts = [];
    parts.push("var dt = new DataTransfer();");
    if (opts.files) parts.push("dt.items.add(new File(['{}'], 'drag-test.qwskin.zip', { type: 'application/zip' }));");
    if (opts.text) parts.push("dt.setData('text/plain', 'hello');");
    if (opts.related) parts.push("var rel = document.querySelector(" + JSON.stringify(opts.related) + ");");
    const init = ["bubbles: true", "cancelable: true", "dataTransfer: dt"].concat(opts.related ? ["relatedTarget: rel"] : []).join(', ');
    return `(() => { var target = document.querySelector(${JSON.stringify(targetSel)}); if (!target) return { missing: true }; ${parts.join(' ')} var ev = new DragEvent(${JSON.stringify(type)}, { ${init} }); target.dispatchEvent(ev); return { prevented: ev.defaultPrevented, dragover: document.getElementById('qs-diy').classList.contains('qs-dragover'), related: ev.relatedTarget ? (ev.relatedTarget.className || ev.relatedTarget.tagName) : null }; })()`;
  }
  const fire = async (type, targetSel, opts) => evaluate(cdp, dragExpr(type, targetSel, opts));
  try {
    await goto(cdp, ORIGIN + '/fixture/fixture-drag.html');
    await waitApp(cdp);
    await waitVaultReady(cdp, 'initial vault');
    await postVault(cdp, { ns: NS, type: 'boot', deskLang: 'zh', skins: [] });

    // panel closed -> nothing intercepted, not even synthetic events on the hidden drop zone
    let r = await fire('dragover', '#host-drop', { files: true });
    check('panel closed: file dragover on host is not prevented', r.prevented === false && r.dragover === false, r);
    r = await fire('dragover', '#qs-diy', { files: true });
    check('panel closed: file dragover on (hidden) DIY zone is not intercepted', r.prevented === false && r.dragover === false, r);
    r = await fire('drop', '#host-drop', { files: true });
    await sleep(200);
    const noForm = await q(`!document.getElementById('qs-vault-upload-form')`);
    check('panel closed: host file drop passes through and triggers no import', r.prevented === false && noForm === true, { r, noForm });

    await q(`document.getElementById('qwen-skin-dock').click(); true`);
    await waitFor(cdp, `document.getElementById('qwen-skin-modal').hidden === false`, 1500);
    await waitVaultReady(cdp, 'vault after openPanel');

    // panel open, file drag outside DIY -> pass through to host
    r = await fire('dragover', '#host-drop', { files: true });
    check('panel open: file dragover on host target is not prevented', r.prevented === false && r.dragover === false, r);
    r = await fire('dragover', '#qwen-skin-modal .qs-dialog', { files: true });
    check('panel open: file dragover on modal outside DIY is not prevented', r.prevented === false && r.dragover === false, r);
    r = await fire('dragover', '#qwen-skin-modal .qs-theme-card', { files: true });
    check('panel open: file dragover on theme card is not prevented', r.prevented === false && r.dragover === false, r);
    r = await fire('drop', '#host-drop', { files: true });
    await sleep(220);
    const stillNoForm = await q(`!document.getElementById('qs-vault-upload-form')`);
    check('panel open: file drop on host target passes through and triggers no import', r.prevented === false && stillNoForm === true, { r, stillNoForm });

    // panel open, inside DIY -> intercept + visual feedback + import
    r = await fire('dragover', '.qs-diy-help', { files: true });
    check('panel open: file dragover inside DIY is prevented and adds .qs-dragover', r.prevented === true && r.dragover === true, r);
    r = await fire('dragleave', '.qs-diy-help', { files: true, related: '#qwen-skin-modal .qs-theme-card' });
    check('dragleave to outside DIY removes .qs-dragover', r.dragover === false, r);
    r = await fire('dragover', '.qs-diy-help', { files: true });
    r = await fire('dragleave', '.qs-diy-help', { files: true, related: '.qs-diy-copy' });
    check('dragleave into another child of DIY keeps .qs-dragover', r.related !== null && r.dragover === true, r);
    r = await fire('dragend', '.qs-diy-help', { files: true });
    check('dragend clears .qs-dragover', r.dragover === false, r);

    r = await fire('dragenter', '.qs-diy-actions', { files: true });
    check('file dragenter inside DIY is prevented and shows feedback', r.prevented === true && r.dragover === true, r);
    r = await fire('drop', '.qs-diy-actions', { files: true });
    await sleep(420);
    const imported = await q(`(() => { var f = document.getElementById('qs-vault-upload-form'); return { dragover: document.getElementById('qs-diy').classList.contains('qs-dragover'), form: !!f, action: f ? f.getAttribute('action') : '', payload: f && f._payload ? f._payload.value : '', status: document.getElementById('qs-import-status').textContent }; })()`);
    check('drop inside DIY is prevented, clears feedback and starts the vault import', r.prevented === true && r.dragover === false && imported.dragover === false && imported.form === true && /\/import\?name=drag-test\.qwskin\.zip/.test(imported.action) && imported.payload === 'e30=' && imported.status === '正在导入 drag-test.qwskin.zip …', { r, imported });
    const hasImportForm = await q(`!!document.getElementById('qs-vault-upload-form')`);
    check('import form exists only after the DIY drop', hasImportForm === true, hasImportForm);

    // non-file drag inside DIY passes through
    r = await fire('dragover', '.qs-diy-help', { text: true });
    check('non-file (text) dragover inside DIY is not intercepted', r.prevented === false && r.dragover === false, r);
    r = await fire('dragover', '.qs-diy-help', {});
    check('dragover without dataTransfer inside DIY is not intercepted', r.prevented === false && r.dragover === false, r);

    // closing the panel clears a stale dragover highlight
    r = await fire('dragenter', '.qs-diy-help', { files: true });
    const beforeClose = await q(`document.getElementById('qs-diy').classList.contains('qs-dragover')`);
    await q(`document.querySelector('#qwen-skin-modal .qs-close').click(); true`);
    await sleep(80);
    const afterClose = await q(`({ hidden: document.getElementById('qwen-skin-modal').hidden, dragover: document.getElementById('qs-diy').classList.contains('qs-dragover') })`);
    check('closing the panel clears .qs-dragover', beforeClose === true && afterClose.hidden === true && afterClose.dragover === false, { beforeClose, afterClose });
  } finally { await closePage(cdp); }
}

/* ====================================================================== */
/* F. Qwen 0.35.0 compact-sidebar dock layout (no host control overlap)    */
/* ====================================================================== */
async function testLayout(server) {
  console.log('\n== F. Qwen 0.35.0 compact-sidebar dock layout ==');
  const cdp = await newPage();
  const q = expr => evaluate(cdp, expr);
  const collect = () => evaluate(cdp, `(() => {
    const q = s => document.querySelector(s);
    const r = el => { if (!el) return null; const b = el.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), right: Math.round(b.right), bottom: Math.round(b.bottom) }; };
    const dock = q('#qwen-skin-dock'), label = dock && dock.querySelector('.qs-dock-label');
    const ws = q('._workspaceSelectTrigger_104o3_2924'), comp = q('[data-web-shell-composer-content]'), root = q('[data-web-shell-root]');
    const intr = (a, b) => !!(a && b && !(a.right <= b.x || a.x >= b.right || a.bottom <= b.y || a.y >= b.bottom));
    const dr = r(dock), wr = r(ws), cr = r(comp);
    var choice = q('[data-pref-choice="dockCompact"][aria-pressed="true"]');
    return { vw: innerWidth, vh: innerHeight, compactAttr: !!(root && root.hasAttribute('data-compact-sidebar')), compactSetting: document.documentElement.getAttribute('data-qs-dock-compact'), compactChoice: choice ? choice.getAttribute('data-value') : null, dock: dr, labelDisplay: label ? getComputedStyle(label).display : null, workspace: wr, composer: cr, overlapWorkspace: intr(dr, wr), overlapComposer: intr(dr, cr) };
  })()`);
  try {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 720, height: 480, deviceScaleFactor: 1, mobile: false });
    await goto(cdp, ORIGIN + '/fixture/fixture-layout.html');
    await waitApp(cdp);
    await sleep(180);
    const narrow = await collect();
    check('compact-sidebar (720px): narrow layout is active and the dock collapses to an icon-only circle', narrow.vw === 720 && narrow.compactAttr === true && narrow.labelDisplay === 'none' && narrow.dock.w <= 60 && narrow.dock.x === 8 && narrow.vh - narrow.dock.bottom === 10, narrow);
    check('compact-sidebar (720px): dock does not overlap the Workspace selector or composer content', narrow.overlapWorkspace === false && narrow.overlapComposer === false, narrow);
    await q(`document.getElementById('qwen-skin-dock').click(); true`);
    await waitFor(cdp, `document.getElementById('qwen-skin-modal').hidden === false`, 1500);
    await q(`document.getElementById('qs-studio').open = true; true`);
    await sleep(50);
    await q(`document.querySelector('[data-pref-choice="dockCompact"][data-value="off"]').click(); true`);
    await sleep(160);
    const forcedStandard = await collect();
    check('compact-sidebar (720px): panel "Always standard" restores the labelled pill at the v2.0.0 bottom-left spot', forcedStandard.compactSetting === 'off' && forcedStandard.compactChoice === 'off' && forcedStandard.labelDisplay !== 'none' && forcedStandard.dock.w >= 90 && forcedStandard.dock.x === 66 && forcedStandard.vh - forcedStandard.dock.bottom === 22, forcedStandard);
    await q(`document.querySelector('[data-pref-choice="dockCompact"][data-value="on"]').click(); true`);
    await sleep(160);
    const forcedCompact = await collect();
    check('compact-sidebar (720px): panel "Always compact" forces the round icon button', forcedCompact.compactSetting === 'on' && forcedCompact.compactChoice === 'on' && forcedCompact.labelDisplay === 'none' && forcedCompact.dock.w <= 60 && forcedCompact.dock.x === 8 && forcedCompact.vh - forcedCompact.dock.bottom === 10, forcedCompact);
    await q(`document.querySelector('[data-pref-choice="dockCompact"][data-value="auto"]').click(); true`);
    await sleep(100);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 960, deviceScaleFactor: 1, mobile: false });
    await evaluate(cdp, "document.querySelector('[data-web-shell-root]').removeAttribute('data-compact-sidebar'); true");
    await sleep(180);
    const wide = await collect();
    check('full sidebar (1280px): dock keeps the labelled pill at the v2.0.0 bottom-left spot', wide.compactAttr === false && wide.labelDisplay !== 'none' && wide.dock.w >= 90 && wide.dock.x === 66 && wide.vh - wide.dock.bottom === 22, wide);
    check('full sidebar (1280px): dock does not overlap composer content', wide.overlapComposer === false, wide);
    await q(`document.querySelector('[data-pref-choice="dockCompact"][data-value="on"]').click(); true`);
    await sleep(160);
    const wideCompact = await collect();
    check('full sidebar (1280px): panel "Always compact" also works without host compact mode', wideCompact.compactSetting === 'on' && wideCompact.compactChoice === 'on' && wideCompact.labelDisplay === 'none' && wideCompact.dock.w <= 60 && wideCompact.dock.x === 66 && wideCompact.vh - wideCompact.dock.bottom === 22, wideCompact);
    await q(`document.querySelector('[data-pref-choice="dockCompact"][data-value="off"]').click(); true`);
    await sleep(160);
    const wideStandard = await collect();
    check('full sidebar (1280px): panel "Always standard" keeps the labelled pill', wideStandard.compactSetting === 'off' && wideStandard.compactChoice === 'off' && wideStandard.labelDisplay !== 'none' && wideStandard.dock.w >= 90 && wideStandard.dock.x === 66 && wideStandard.vh - wideStandard.dock.bottom === 22, wideStandard);
  } finally { await closePage(cdp); }
}

/* ====================================================================== */
/* G. draggable / lockable skin dock                                      */
/* ====================================================================== */
async function testDock(server) {
  console.log('\n== G. skin dock drag / lock / reset ==');
  const cdp = await newPage();
  const q = expr => evaluate(cdp, expr);
  const mouseMove = async (x, y, down) => {
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: down ? 'left' : 'none', buttons: down ? 1 : 0 });
    await sleep(12);
  };
  const mouseClick = async (x, y) => {
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
    await sleep(25);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
    await sleep(90);
  };
  const mouseDrag = async (x1, y1, x2, y2) => {
    await mouseMove(x1, y1, false);
    await sleep(280);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x1, y: y1, button: 'left', buttons: 1, clickCount: 1 });
    await sleep(30);
    for (let i = 1; i <= 6; i++) await mouseMove(x1 + (x2 - x1) * i / 6, y1 + (y2 - y1) * i / 6, true);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x2, y: y2, button: 'left', buttons: 0, clickCount: 1 });
    await sleep(120);
  };
  const dockInfo = () => q(`(() => {
    var d = document.getElementById('qwen-skin-dock'), r = d.getBoundingClientRect();
    return {
      x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height),
      right: Math.round(r.right), bottom: Math.round(r.bottom), vw: innerWidth, vh: innerHeight,
      rightGap: Math.round(innerWidth - r.right), bottomGap: Math.round(innerHeight - r.bottom), locked: d.getAttribute('data-dock-locked'),
      cursor: getComputedStyle(d).cursor, inlineLeft: d.style.left, inlineTop: d.style.top,
      inlineBottom: d.style.bottom, inlineRight: d.style.right, modalHidden: document.getElementById('qwen-skin-modal').hidden,
      lockOpacity: getComputedStyle(d.querySelector('.qs-dock-lock')).opacity
    };
  })()`);
  const readPrefs = () => q(`(() => {
    var local = null, cookie = null;
    try { local = JSON.parse(localStorage.getItem('qwen-code-skin.prefs') || 'null'); } catch (e) {}
    document.cookie.split('; ').forEach(function (part) {
      var idx = part.indexOf('=');
      if (idx > 0 && part.slice(0, idx) === 'qwen-code-skin.prefs') {
        try { cookie = JSON.parse(decodeURIComponent(part.slice(idx + 1))); } catch (e) {}
      }
    });
    return { local: local, cookie: cookie };
  })()`);
  try {
    await goto(cdp, ORIGIN + '/fixture/fixture-prefs.html');
    await waitApp(cdp);
    await sleep(200);
    await mouseMove(5, 5, false);
    await sleep(120);
    const initial = await dockInfo();
    const controls = await q(`(() => ({
      title: (document.querySelector('.qs-dock-settings-title') || {}).textContent,
      compactButtons: document.querySelectorAll('[data-pref-choice="dockCompact"]').length,
      lockInput: !!document.querySelector('[data-pref="dockLocked"]'),
      resetButton: !!document.querySelector('[data-qs-action="reset-dock-position"]')
    }))()`);
    check('dock starts unlocked, draggable and at the v2.0.0 bottom-left spot', initial.locked === 'false' && initial.cursor === 'grab' && initial.x === 66 && initial.bottomGap === 22 && initial.inlineLeft === '' && initial.inlineTop === '' && initial.modalHidden === true && initial.lockOpacity === '0', initial);
    check('studio exposes compact / lock / reset dock controls', controls.title === '皮肤按钮' && controls.compactButtons === 3 && controls.lockInput === true && controls.resetButton === true, controls);
    const lockBadge = await q(`(() => { var d = document.getElementById('qwen-skin-dock'), l = d.querySelector('.qs-dock-lock'); if (!l) return { present: false }; var dr = d.getBoundingClientRect(), lr = l.getBoundingClientRect(); return { present: true, w: Math.round(lr.width), h: Math.round(lr.height), rightOverflow: Math.round(lr.right - dr.right), topOverflow: Math.round(dr.top - lr.top), cx: lr.left + lr.width / 2, cy: lr.top + lr.height / 2 }; })()`);
    check('dock has a small lock badge at its top-right corner', lockBadge.present === true && lockBadge.w >= 18 && lockBadge.w <= 24 && lockBadge.h >= 18 && lockBadge.h <= 24 && lockBadge.rightOverflow > 0 && lockBadge.topOverflow > 0, lockBadge);
    await mouseMove(initial.x + initial.w / 2, initial.y + initial.h / 2, false);
    await sleep(220);
    const lockHover = await q(`(() => { var l = document.querySelector('#qwen-skin-dock .qs-dock-lock'), cs = getComputedStyle(l); return { opacity: cs.opacity, pointerEvents: cs.pointerEvents, transform: cs.transform }; })()`);
    check('lock badge is hidden until the dock is hovered, then appears', Number(lockHover.opacity) >= 0.85 && lockHover.pointerEvents === 'auto' && lockHover.transform !== 'none', lockHover);
    const lockHoverPos = await q(`(() => { var l = document.querySelector('#qwen-skin-dock .qs-dock-lock'), r = l.getBoundingClientRect(); return { cx: r.left + r.width / 2, cy: r.top + r.height / 2 }; })()`);
    await mouseMove(lockHoverPos.cx, lockHoverPos.cy, false);
    await sleep(120);
    await mouseClick(lockHoverPos.cx, lockHoverPos.cy);
    await sleep(120);
    const iconLocked = await q(`(() => { var d = document.getElementById('qwen-skin-dock'), l = d.querySelector('.qs-dock-lock'); return { locked: d.getAttribute('data-dock-locked'), checked: document.querySelector('[data-pref="dockLocked"]').checked, cursor: getComputedStyle(d).cursor, modalHidden: document.getElementById('qwen-skin-modal').hidden, tip: l.title, closedShackle: getComputedStyle(l.querySelector('.qs-dock-lock-closed')).display }; })()`);
    check('clicking the lock badge locks the dock without opening the panel', iconLocked.locked === 'true' && iconLocked.checked === true && iconLocked.cursor === 'default' && iconLocked.modalHidden === true && iconLocked.tip === '解锁皮肤按钮位置' && iconLocked.closedShackle !== 'none', iconLocked);
    const lockNow = await q(`(() => { var l = document.querySelector('#qwen-skin-dock .qs-dock-lock'), r = l.getBoundingClientRect(); return { cx: r.left + r.width / 2, cy: r.top + r.height / 2 }; })()`);
    await mouseMove(lockNow.cx, lockNow.cy, false);
    await sleep(180);
    await mouseClick(lockNow.cx, lockNow.cy);
    await sleep(120);
    const iconUnlocked = await q(`(() => { var d = document.getElementById('qwen-skin-dock'), l = d.querySelector('.qs-dock-lock'); return { locked: d.getAttribute('data-dock-locked'), checked: document.querySelector('[data-pref="dockLocked"]').checked, cursor: getComputedStyle(d).cursor, modalHidden: document.getElementById('qwen-skin-modal').hidden, tip: l.title, closedShackle: getComputedStyle(l.querySelector('.qs-dock-lock-closed')).display }; })()`);
    check('clicking the lock badge again unlocks the dock', iconUnlocked.locked === 'false' && iconUnlocked.checked === false && iconUnlocked.cursor === 'grab' && iconUnlocked.modalHidden === true && iconUnlocked.tip === '锁定皮肤按钮位置' && iconUnlocked.closedShackle === 'none', iconUnlocked);

    const cx = initial.x + initial.w / 2, cy = initial.y + initial.h / 2;
    await mouseDrag(cx, cy, 1200, 850);
    await mouseMove(5, 5, false);
    await sleep(280);
    const moved = await dockInfo();
    const savedX = parseInt(moved.inlineLeft, 10), savedY = parseInt(moved.inlineTop, 10);
    check('dragging moves the dock and does not open the panel', moved.modalHidden === true && moved.x - initial.x > 200 && initial.y - moved.y > 20 && moved.inlineLeft !== '' && moved.inlineTop !== '' && moved.inlineBottom === 'auto' && moved.inlineRight === 'auto' && moved.lockOpacity === '0', { initial, moved });
    check('after release the dock sits at its saved CSS coordinates', Number.isFinite(savedX) && Number.isFinite(savedY) && Math.abs(moved.x - savedX) <= 1 && Math.abs(moved.y - savedY) <= 1, { moved, savedX, savedY });
    await sleep(260);
    const saved = await readPrefs();
    const savedPos = saved.local && saved.local.dockPos;
    check('drag position persists to localStorage and cookie', !!(savedPos && savedPos.left === savedX && savedPos.top === savedY && saved.cookie && saved.cookie.dockPos && saved.cookie.dockPos.left === savedX && saved.cookie.dockPos.top === savedY), saved);

    await goto(cdp, ORIGIN + '/fixture/fixture-prefs.html?keep=1');
    await waitApp(cdp);
    await sleep(220);
    await mouseMove(5, 5, false);
    await sleep(260);
    const restored = await dockInfo();
    check('dock position survives a reload', Math.abs(restored.x - savedX) <= 1 && Math.abs(restored.y - savedY) <= 1 && restored.inlineLeft !== '', restored);

    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 500, height: 400, deviceScaleFactor: 1, mobile: false });
    await sleep(220);
    const clamped = await dockInfo();
    check('dock stays inside the viewport when the window shrinks', clamped.x >= 4 && clamped.y >= 4 && clamped.right <= clamped.vw - 4 && clamped.bottom <= clamped.vh - 4, clamped);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 960, deviceScaleFactor: 1, mobile: false });
    await sleep(220);
    const regrown = await dockInfo();
    check('dock returns to its saved position when the window grows again', Math.abs(regrown.x - savedX) <= 1 && Math.abs(regrown.y - savedY) <= 1, regrown);

    await mouseMove(savedX + moved.w / 2, savedY + moved.h / 2, false);
    await sleep(280);
    await mouseClick(savedX + moved.w / 2, savedY + moved.h / 2);
    await waitFor(cdp, `document.getElementById('qwen-skin-modal').hidden === false`, 1500);
    const opened = await q(`document.getElementById('qwen-skin-modal').hidden === false`);
    check('a normal click still opens the panel', opened === true, opened);

    await q(`document.getElementById('qs-studio').open = true; document.querySelector('[data-pref="dockLocked"]').click(); true`);
    await sleep(110);
    const locked = await q(`(() => { var d = document.getElementById('qwen-skin-dock'); return { locked: d.getAttribute('data-dock-locked'), checked: document.querySelector('[data-pref="dockLocked"]').checked, cursor: getComputedStyle(d).cursor }; })()`);
    check('lock toggle locks the dock and updates its cursor', locked.locked === 'true' && locked.checked === true && locked.cursor === 'default', locked);
    await q(`document.querySelector('#qwen-skin-modal .qs-close').click(); true`);
    await sleep(100);
    await mouseMove(5, 5, false);
    await sleep(240);
    const beforeLockedDrag = await dockInfo();
    await mouseDrag(savedX + moved.w / 2, savedY + moved.h / 2, savedX - 180, savedY - 120);
    await mouseMove(5, 5, false);
    await sleep(240);
    const afterLockedDrag = await dockInfo();
    check('locked dock ignores drag attempts', afterLockedDrag.x === beforeLockedDrag.x && afterLockedDrag.y === beforeLockedDrag.y && afterLockedDrag.modalHidden === true, { beforeLockedDrag, afterLockedDrag });

    await q(`document.getElementById('qwen-skin-dock').click(); true`);
    await waitFor(cdp, `document.getElementById('qwen-skin-modal').hidden === false`, 1500);
    await sleep(60);
    await q(`document.querySelector('[data-qs-action="reset-dock-position"]').click(); true`);
    await sleep(260);
    const reset = await readPrefs();
    const resetStyle = await q(`(() => { var d = document.getElementById('qwen-skin-dock'); return { left: d.style.left, top: d.style.top, bottom: d.style.bottom }; })()`);
    check('Reset position clears stored coordinates and inline styles', resetStyle.left === '' && resetStyle.top === '' && resetStyle.bottom === '' && !!reset.local && reset.local.dockPos === null && !!reset.cookie && reset.cookie.dockPos === null, { reset, resetStyle });
    await q(`document.querySelector('#qwen-skin-modal .qs-close').click(); true`);
    await sleep(80);
    await mouseMove(5, 5, false);
    await sleep(260);
    const defaulted = await dockInfo();
    check('after reset the dock returns to the v2.0.0 bottom-left spot', defaulted.x === 66 && defaulted.bottomGap === 22, defaulted);

    await mouseMove(defaulted.x + defaulted.w / 2, defaulted.y + defaulted.h / 2, false);
    await sleep(220);
    const unlockBadge = await q(`(() => { var l = document.querySelector('#qwen-skin-dock .qs-dock-lock'), r = l.getBoundingClientRect(); return { cx: r.left + r.width / 2, cy: r.top + r.height / 2 }; })()`);
    await mouseMove(unlockBadge.cx, unlockBadge.cy, false);
    await sleep(180);
    await mouseClick(unlockBadge.cx, unlockBadge.cy);
    await sleep(120);
    const unlockedForHotkey = await q(`document.getElementById('qwen-skin-dock').getAttribute('data-dock-locked')`);
    await mouseDrag(defaulted.x + defaulted.w / 2, defaulted.y + defaulted.h / 2, 300, 700);
    await mouseMove(5, 5, false);
    await sleep(280);
    const beforeHotkey = await dockInfo();
    await press(cdp, KEY.dockReset, 140);
    await mouseMove(5, 5, false);
    await sleep(180);
    const afterHotkey = await dockInfo();
    const prefsHotkey = await readPrefs();
    check('Ctrl+Alt+R resets the dock position to the v2.0.0 bottom-left spot', unlockedForHotkey === 'false' && beforeHotkey.x !== defaulted.x && afterHotkey.x === defaulted.x && afterHotkey.bottomGap === 22 && !!prefsHotkey.local && prefsHotkey.local.dockPos === null && prefsHotkey.local.hotkeyDockReset === 'Ctrl+Alt+KeyR', { unlockedForHotkey, beforeHotkey, afterHotkey, prefsHotkey });

    await q(`document.getElementById('qwen-skin-dock').click(); true`);
    await waitFor(cdp, `document.getElementById('qwen-skin-modal').hidden === false`, 1500);
    await q(`document.querySelector('[data-pref-choice="dockCompact"][data-value="on"]').click(); true`);
    await sleep(80);
    await q(`document.querySelector('[data-qs-action="reset-prefs"]').click(); true`);
    await sleep(140);
    const resetAll = await q(`(() => { var root = document.documentElement; var d = document.getElementById('qwen-skin-dock'); var choice = document.querySelector('[data-pref-choice="dockCompact"][aria-pressed="true"]'); return { compact: root.getAttribute('data-qs-dock-compact'), lockChecked: document.querySelector('[data-pref="dockLocked"]').checked, locked: d.getAttribute('data-dock-locked'), choice: choice && choice.getAttribute('data-value') }; })()`);
    check('Reset to defaults restores dock compact / lock / position settings', resetAll.compact === 'auto' && resetAll.lockChecked === false && resetAll.locked === 'false' && resetAll.choice === 'auto', resetAll);
    await q(`document.querySelector('#qs-toggle-skin').click(); true`);
    await sleep(120);
    await q(`document.querySelector('[data-pref-choice="dockCompact"][data-value="on"]').click(); true`);
    await sleep(160);
    await q(`document.querySelector('#qwen-skin-modal .qs-close').click(); true`);
    await sleep(100);
    await mouseMove(5, 5, false);
    await sleep(160);
    const noSkinCompact = await q(`(() => { var root = document.documentElement, d = document.getElementById('qwen-skin-dock'), label = d.querySelector('.qs-dock-label'), r = d.getBoundingClientRect(); return { skin: root.classList.contains('qwen-skinned'), compact: root.getAttribute('data-qs-dock-compact'), labelDisplay: getComputedStyle(label).display, width: Math.round(r.width), x: Math.round(r.x) }; })()`);
    check('compact mode still works while the skin look is switched off', noSkinCompact.skin === false && noSkinCompact.compact === 'on' && noSkinCompact.labelDisplay === 'none' && noSkinCompact.width <= 60 && noSkinCompact.x === 66, noSkinCompact);
  } finally { await closePage(cdp); }
}

/* ====================================================================== */
/* H. broken DIY images fall back to generic artwork                      */
/* ====================================================================== */
async function testFallback(server) {
  console.log('\n== H. broken DIY images fall back to generic artwork ==');
  const cdp = await newPage();
  const q = expr => evaluate(cdp, expr);
  const NS = 'qwen-code-skin-vault';
  const tokens = {
    '--ty-color-primary': '#3366cc', '--ty-text-theme': '#3366cc', '--ty-text-link': '#3366cc',
    '--ty-background-base': '#221133', '--ty-background-card': '#332244', '--ty-background-menu': '#2b1d3a',
    '--ty-background-capsule': '#3a2a4c', '--ty-background-input': '#2a1c3a',
    '--ty-text-primary': '#f5f0ff', '--ty-text-secondary': '#d8cce8', '--ty-text-caption': '#b3a4c7', '--ty-text-on-inverse': '#101020',
    '--ty-line-border': 'rgba(120,100,200,.24)', '--ty-line-capsule': 'rgba(120,100,200,.2)', '--ty-line-heavier': 'rgba(120,100,200,.46)'
  };
  const bad = 'data:image/png;base64,AAAA';
  const broken = {
    id: 'diy-broken', name: 'Broken Pack', ground: 'dark', accent: '#3366cc', tokens: tokens,
    wallpaperSrc: bad, introSrc: bad, mascotSrc: bad, mascotFullSrc: bad,
    particle: { type: 'stardust', colors: ['#aabbcc'], count: 20 },
    intro: { style: 'veil', kicker: 'BROKEN', title: 'Broken Pack', line: 'Fallback test' }
  };
  const genericWall = '/assets/qwen-skin/themes/velvet-veil/wallpaper.jpg';
  try {
    await goto(cdp, ORIGIN + '/fixture/fixture-vault.html');
    await waitApp(cdp);
    await waitVaultReady(cdp, 'initial vault');
    await postVault(cdp, { ns: NS, type: 'boot', deskLang: 'zh', skins: [] });
    await postVault(cdp, { ns: NS, type: 'imported', id: 'diy-broken', name: 'Broken Pack', replaced: false, skins: [broken] });
    await waitFor(cdp, `(() => { var i = document.querySelector('#qwen-skin-dock .qs-dock-avatar img'); return !!(i && /shared\\/mascot-chibi\\.png$/.test(i.getAttribute('src') || '') && i.complete && i.naturalWidth > 0); })()`, 5000, 'dock fallback image');
    const fallback = await q(`(() => {
      var root = document.documentElement;
      var card = document.querySelector('[data-qs-theme="diy-broken"] .qs-theme-thumb');
      var wp = document.querySelector('#qwen-skin-layer .qs-wallpaper');
      var dock = document.querySelector('#qwen-skin-dock .qs-dock-avatar img');
      return { theme: root.getAttribute('data-qwen-skin'), cardStyle: card ? card.getAttribute('style') : '', wpBg: getComputedStyle(wp).backgroundImage, dockSrc: dock.getAttribute('src'), dockNatural: dock.naturalWidth };
    })()`);
    check('broken DIY wallpaper card + layer use the generic fallback', fallback.theme === 'diy-broken' && fallback.cardStyle.indexOf(bad) !== -1 && fallback.cardStyle.indexOf(genericWall) !== -1 && fallback.wpBg.indexOf(bad) !== -1 && fallback.wpBg.indexOf(genericWall) !== -1, fallback);
    check('broken DIY dock avatar falls back to the generic chibi image', /shared\/mascot-chibi\.png$/.test(fallback.dockSrc) && fallback.dockNatural > 0, fallback);

    await q(`document.getElementById('qwen-skin-dock').click(); true`);
    await waitFor(cdp, `document.getElementById('qwen-skin-modal').hidden === false`, 1500);
    await waitVaultReady(cdp, 'vault after openPanel');
    await q(`document.getElementById('qs-studio').open = true; document.querySelector('[data-pref-choice="mascotMode"][data-value="chibi"]').click(); true`);
    await waitFor(cdp, `(() => { var i = document.querySelector('#qwen-skin-mascot .qs-mascot-btn img'); return !!(i && /shared\\/mascot-chibi\\.png$/.test(i.getAttribute('src') || '') && i.complete && i.naturalWidth > 0); })()`, 4000, 'chibi mascot fallback');
    const chibi = await q(`(() => { var m = document.getElementById('qwen-skin-mascot'), i = m.querySelector('.qs-mascot-btn img'); return { hidden: m.hidden, src: i.getAttribute('src'), natural: i.naturalWidth }; })()`);
    check('failed DIY chibi mascot falls back to the generic chibi image', chibi.hidden === false && /shared\/mascot-chibi\.png$/.test(chibi.src) && chibi.natural > 0, chibi);

    await q(`document.querySelector('[data-pref-choice="mascotMode"][data-value="fullbody"]').click(); true`);
    await waitFor(cdp, `(() => { var i = document.querySelector('#qwen-skin-mascot .qs-mascot-btn img'); return !!(i && /shared\\/mascot-fullbody\\.png$/.test(i.getAttribute('src') || '') && i.complete && i.naturalWidth > 0); })()`, 4000, 'fullbody mascot fallback');
    const fullbody = await q(`(() => { var m = document.getElementById('qwen-skin-mascot'), i = m.querySelector('.qs-mascot-btn img'); return { hidden: m.hidden, src: i.getAttribute('src'), natural: i.naturalWidth }; })()`);
    check('failed DIY full-body mascot falls back to the generic full-body image', fullbody.hidden === false && /shared\/mascot-fullbody\.png$/.test(fullbody.src) && fullbody.natural > 0, fullbody);

    await q(`document.querySelector('[data-qs-action="preview-intro"]').click(); true`);
    await sleep(180);
    await waitFor(cdp, `(() => { var i = document.querySelector('#qwen-skin-intro .qs-intro-art'); return !!(i && /shared\\/intro-velvet\\.jpg$/.test(i.getAttribute('src') || '') && i.complete && i.naturalWidth > 0); })()`, 4000, 'intro art fallback');
    const intro = await q(`(() => { var i = document.querySelector('#qwen-skin-intro .qs-intro-art'), bg = document.querySelector('#qwen-skin-intro .qs-intro-bg'); return { hidden: document.getElementById('qwen-skin-intro').hidden, src: i.getAttribute('src'), natural: i.naturalWidth, bg: bg.style.backgroundImage }; })()`);
    check('failed DIY intro art and backdrop use generic images', intro.hidden === false && /shared\/intro-velvet\.jpg$/.test(intro.src) && intro.natural > 0 && intro.bg.indexOf(bad) !== -1 && intro.bg.indexOf(genericWall) !== -1, intro);
    await q(`document.getElementById('qwen-skin-intro').click(); true`);
    await sleep(680);

    const blank = Object.assign({}, broken, { id: 'diy-blank', name: 'Blank Pack', wallpaperSrc: '', introSrc: '', mascotSrc: '', mascotFullSrc: '' });
    await postVault(cdp, { ns: NS, type: 'imported', id: 'diy-blank', name: 'Blank Pack', replaced: false, skins: [broken, blank] });
    await sleep(220);
    const blankProbe = await q(`(() => { var card = document.querySelector('[data-qs-theme="diy-blank"] .qs-theme-thumb'), wp = document.querySelector('#qwen-skin-layer .qs-wallpaper'); return { theme: document.documentElement.getAttribute('data-qwen-skin'), cardStyle: card ? card.getAttribute('style') : '', wpBg: getComputedStyle(wp).backgroundImage }; })()`);
    check('DIY pack with no images also shows the generic wallpaper', blankProbe.theme === 'diy-blank' && blankProbe.cardStyle.indexOf(genericWall) !== -1 && blankProbe.wpBg.indexOf(genericWall) !== -1, blankProbe);
    const brokenImgs = await q(`Array.from(document.querySelectorAll('#qwen-skin-dock img, #qwen-skin-mascot img, #qwen-skin-intro img.qs-intro-art')).filter(function (img) { return img.getAttribute('src') && img.complete && img.naturalWidth === 0; }).length`);
    check('no dock / mascot / intro image remains broken after fallback', brokenImgs === 0, brokenImgs);
  } finally { await closePage(cdp); }
}

const TESTS = { selectors: testSelectors, a11y: testA11y, prefs: testPrefs, vault: testVault, drag: testDrag, layout: testLayout, dock: testDock, fallback: testFallback };

(async () => {
  if (!EDGE) {
    console.log('UI tests skipped: no Edge/Chrome executable found (set QWEN_SKIN_EDGE to run them).');
    return;
  }
  const filters = process.argv.slice(2).filter(a => !a.startsWith('-'));
  let server, browser;
  try {
    server = await startServer();
    console.log('fixture server: ' + ORIGIN + '  repo: ' + REPO);
    browser = await launchBrowser();
    for (const name of Object.keys(TESTS)) {
      if (filters.length && !filters.includes(name)) continue;
      await TESTS[name](server);
    }
  } catch (e) {
    console.error('\nHARNESS ERROR:', e && e.stack || e);
    results.push({ name: 'harness', ok: false, detail: String(e && e.message || e) });
  } finally {
    try { if (browser && browser.proc) browser.proc.kill(); } catch (e) {}
    if (browser && browser.profile) { for (let i = 0; i < 5; i++) { try { fs.rmSync(browser.profile, { recursive: true, force: true }); break; } catch (e) { await sleep(200); } } }
    try { if (server) server.close(); } catch (e) {}
  }
  const failed = results.filter(r => !r.ok);
  console.log('\n== summary: ' + (results.length - failed.length) + ' passed, ' + failed.length + ' failed ==');
  if (failed.length) { for (const f of failed) console.log('FAILED: ' + f.name + (f.detail !== undefined ? '  [' + JSON.stringify(f.detail) + ']' : '')); process.exitCode = 1; }
})();
