#!/usr/bin/env node
/* Static sanity checks for the Qwen Code skin project.
 * Run: node validate.cjs   (or via build.ps1)
 * No browser and no network access required.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const root = __dirname;
let failed = 0;
const problems = [];
function ok(msg) { console.log('  OK  ' + msg); }
function bad(msg) { failed++; problems.push(msg); console.error('  FAIL ' + msg); }

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}
function rel(p) { return path.relative(root, p).replace(/\\/g, '/'); }
function sha(p) { return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'); }

console.log('== syntax ==');
const jsFiles = ['qwen-skin.js', 'themes.js', 'qwen-skin-ambient.js', 'skinPack.js', 'skin-vault.cjs', 'test-vault-auth.cjs', 'test-ui/run-ui-tests.cjs'];
for (const f of jsFiles) {
  try { new vm.Script(fs.readFileSync(path.join(root, f), 'utf8'), { filename: f }); ok(f); }
  catch (e) { bad(f + ': ' + e.message); }
}
for (const f of ['install.ps1', 'uninstall.ps1', 'build.ps1', 'html-patch.ps1', 'test-roundtrip.ps1', 'test-install-recovery.ps1']) {
  if (!fs.existsSync(path.join(root, f))) continue;
  const buf = fs.readFileSync(path.join(root, f));
  if (!(buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF)) bad(f + ': missing UTF-8 BOM (PowerShell 5.1)');
}
const css = fs.readFileSync(path.join(root, 'qwen-skin.css'), 'utf8');
const opens = (css.match(/\{/g) || []).length, closes = (css.match(/\}/g) || []).length;
if (opens === closes && opens > 100) ok('qwen-skin.css braces ' + opens + '/' + closes);
else bad('qwen-skin.css unbalanced braces ' + opens + '/' + closes);

console.log('== themes / assets ==');
const ctx = { window: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(root, 'themes.js'), 'utf8'), ctx, { filename: 'themes.js' });
const themes = ctx.window.QWEN_SKIN_THEMES;
if (!Array.isArray(themes) || themes.length !== 7) bad('expected 7 themes, got ' + (themes && themes.length));
const ids = new Set();
const referenced = new Set();
for (const t of themes) {
  if (ids.has(t.id)) bad('duplicate theme id ' + t.id);
  ids.add(t.id);
  for (const field of ['wallpaperImage', 'introImage', 'mascotImage', 'mascotFull']) {
    const value = t[field];
    if (!value) { bad(t.id + ': missing ' + field); continue; }
    if (path.isAbsolute(value) || /^[a-z]+:/i.test(value) || value.includes('..')) { bad(t.id + ': bad ' + field + ' ' + value); continue; }
    const f = path.join(root, 'assets', value);
    if (!fs.existsSync(f)) { bad(t.id + ': missing asset ' + value); continue; }
    referenced.add(rel(f));
  }
}
const assetsDir = path.join(root, 'assets');
const assetFiles = walk(assetsDir);
const byHash = new Map();
let assetBytes = 0;
for (const f of assetFiles) {
  assetBytes += fs.statSync(f).size;
  const h = sha(f);
  if (!byHash.has(h)) byHash.set(h, []);
  byHash.get(h).push(rel(f));
  if (!referenced.has(rel(f))) bad('orphan asset: ' + rel(f));
}
for (const [h, files] of byHash) if (files.length > 1) bad('duplicate asset content: ' + files.join(', '));
ok('asset files ' + assetFiles.length + ', unique contents ' + byHash.size + ', ' + (assetBytes / 1048576).toFixed(2) + ' MiB');
ok('themes ' + themes.length + ': ' + [...ids].join(', '));

console.log('== token engine ==');
try {
  require(path.join(root, 'skinPack.js'));
  const engine = globalThis.__QWEN_SKIN_TOKEN_ENGINE__;
  if (!engine || !engine.colorUtils || typeof engine.computeContrast !== 'function') {
    bad('skinPack.js did not define __QWEN_SKIN_TOKEN_ENGINE__');
  } else {
    const cu = engine.colorUtils;
    const c = engine.computeContrast({
      tokens: {
        '--ty-theme-primary': '#ffffff',
        '--ty-color-primary': '#ffffff',
        '--ty-background-base': '#000000',
        '--ty-background-card': '#000000',
        '--ty-text-primary': '#ffffff',
        '--ty-text-secondary': '#ffffff'
      },
      defaults: { surfaceOpacity: 0.82 }
    }, { surfaceOpacity: 0.82 });
    const close = (a, b, tol) => Math.abs(a - b) < tol;
    if (!close(c.primary, 21, 0.01) || !close(c.secondary, 21, 0.01) || !(c.button > 18 && c.button < 18.5)) {
      bad('contrast engine returned unexpected scores: ' + JSON.stringify(c));
    } else {
      ok('contrast engine white-on-black -> ' + JSON.stringify(c));
    }
    if (cu.mix('#ffffff', '#000000', 0.5) !== '#808080') {
      bad('colorUtils.mix weight semantics broken: ' + cu.mix('#ffffff', '#000000', 0.5));
    } else {
      ok('colorUtils.mix weight semantics');
    }
    if (cu.pickInverseText('#ffffff') !== '#101426' || cu.pickInverseText('#000000') !== '#ffffff') {
      bad('colorUtils.pickInverseText broken');
    } else {
      ok('colorUtils.pickInverseText');
    }
  }
} catch (e) {
  bad('token engine check threw: ' + e.message);
}

console.log('== distribution ==');
const extra = ['README.md', 'install.ps1', 'uninstall.ps1', 'locate.ps1', 'build.ps1', 'validate.cjs', 'html-patch.ps1', 'test-roundtrip.ps1', 'test-vault-auth.cjs', 'app-backup/index.html', 'skin-vault.cjs'];
for (const f of extra) if (!fs.existsSync(path.join(root, f))) bad('missing ' + f);
if (failed) {
  console.error('\n' + failed + ' check(s) failed.');
  process.exit(1);
}
console.log('\nAll static checks passed.');
