'use strict';

require('./skinPack.js');

const api = globalThis.__QWEN_SKIN_PACK__;
if (!api || typeof api.slugifyId !== 'function') {
  console.error('FAIL skinPack API is missing slugifyId');
  process.exit(1);
}
if (typeof api.inspectSkinPack !== 'function' || typeof api.buildZipArchive !== 'function') {
  console.error('FAIL skinPack API is missing inspectSkinPack / buildZipArchive');
  process.exit(1);
}

let assertionCount = 0;

function assert(condition, message) {
  assertionCount += 1;
  if (!condition) throw new Error(message);
}

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

// English intro caps documented in the authoring prompts (section 4.3) and enforced by normalizeManifest().
const ENGLISH_FIELD_LIMITS = [
  ['kickerEn', 80],
  ['titleEn', 60],
  ['lineEn', 160]
];

// Minimal valid manifest: normalizeManifest() derives the remaining tokens, defaults and particle theme.
function makeManifest(overrides) {
  return Object.assign({
    schemaVersion: 1,
    id: 'intro-en-fixture',
    name: 'Intro EN Fixture',
    baseGround: 'dark',
    tokens: {
      '--ty-theme-primary': '#efb862',
      '--ty-background-base': '#120d1c',
      '--ty-background-card': '#1d162d',
      '--ty-text-primary': '#f7f1ff',
      '--ty-text-secondary': '#d5cae8',
      '--ty-text-caption': '#a597bd'
    }
  }, overrides || {});
}

function inspectManifest(manifest, filename) {
  return api.inspectSkinPack(JSON.stringify(manifest), filename || 'skin.json');
}

async function inspectRejects(manifest, label) {
  let error = null;
  try {
    await inspectManifest(manifest);
  } catch (caught) {
    error = caught;
  }
  assert(error, label + ' should be rejected by inspectSkinPack');
  return error && error.message ? error.message : String(error);
}

function assertNoEnglishFields(intro, context) {
  ENGLISH_FIELD_LIMITS.forEach(function (pair) {
    assert(!hasOwn(intro, pair[0]), context + ' must not store ' + pair[0]);
  });
}

function testSlugIds() {
  const names = ['帘影流光', '墨韵宣纸', '暖金夜读'];
  const ids = names.map(function (name) {
    return api.slugifyId(name, 'custom-skin', name);
  });
  assert(new Set(ids).size === ids.length, 'different Chinese names collapsed to the same id: ' + ids.join(', '));
  ids.forEach(function (id) {
    assert(/^[a-z0-9-]+$/.test(id) && id.length <= 64, 'invalid id shape: ' + id);
    assert(id.indexOf('custom-skin-') === 0, 'expected a hashed fallback id: ' + id);
  });
  assert(ids[0] === api.slugifyId('帘影流光', 'custom-skin', '帘影流光'), 'fallback id is not stable');

  assert(api.slugifyId('My Skin', 'custom-skin', 'My Skin') === 'my-skin', 'ordinary ASCII slugs changed');
  const reservedA = api.slugifyId('native', 'custom-skin', 'Red Skin');
  const reservedB = api.slugifyId('native', 'custom-skin', 'Blue Skin');
  assert(reservedA !== reservedB, 'reserved ids still collide when the skin names differ');
  assert(reservedA.indexOf('custom-skin-') === 0 && reservedB.indexOf('custom-skin-') === 0, 'reserved ids should use a hashed fallback');

  console.log('OK skinPack slug ids are unique and stable for non-ASCII names');
}

async function testEnglishIntroFields() {
  // 1) All three English fields survive inspectSkinPack() unchanged next to the default copy.
  const bilingualIntro = {
    style: 'veil',
    kicker: '中文引导',
    title: '中文标题 · 副标题',
    line: '中文台词',
    kickerEn: 'LADY QWEN · EN FIXTURE',
    titleEn: 'Fixture · Curtain Up',
    lineEn: 'The lamps are lit — what shall we get done today?'
  };
  const preserved = await inspectManifest(makeManifest({ intro: bilingualIntro }));
  const preservedIntro = preserved.manifest.intro;
  assert(preservedIntro && typeof preservedIntro === 'object', 'intro should survive normalization');
  assert(preservedIntro.kickerEn === bilingualIntro.kickerEn, 'kickerEn was dropped: ' + preservedIntro.kickerEn);
  assert(preservedIntro.titleEn === bilingualIntro.titleEn, 'titleEn was dropped: ' + preservedIntro.titleEn);
  assert(preservedIntro.lineEn === bilingualIntro.lineEn, 'lineEn was dropped: ' + preservedIntro.lineEn);
  assert(
    preservedIntro.kicker === bilingualIntro.kicker &&
      preservedIntro.title === bilingualIntro.title &&
      preservedIntro.line === bilingualIntro.line,
    'default intro copy changed while preserving English fields'
  );
  console.log('OK skinPack English intro fields are preserved through inspectSkinPack');

  // 2) Absent English fields are not invented; blank strings and unlisted keys are not stored either.
  const baseOnly = await inspectManifest(makeManifest({
    intro: { style: 'porcelain', kicker: '中文引导', title: '中文标题', line: '中文台词' }
  }));
  assertNoEnglishFields(baseOnly.manifest.intro, 'manifest without English fields');
  assert(
    baseOnly.manifest.intro.kicker === '中文引导' &&
      baseOnly.manifest.intro.title === '中文标题' &&
      baseOnly.manifest.intro.line === '中文台词',
    'base intro copy changed when English fields were absent'
  );

  const blankEnglish = await inspectManifest(makeManifest({
    unlistedTopLevel: { kickerEn: 'not allowed' },
    intro: { kickerEn: '   ', titleEn: '', lineEn: '\t\n  ', unlistedIntroKey: 'not allowed' }
  }));
  assert(blankEnglish.manifest.intro && typeof blankEnglish.manifest.intro === 'object', 'blank English fields should not remove the intro');
  assertNoEnglishFields(blankEnglish.manifest.intro, 'manifest with blank English fields');
  assert(!hasOwn(blankEnglish.manifest.intro, 'unlistedIntroKey'), 'an unlisted intro key was stored');
  assert(!hasOwn(blankEnglish.manifest, 'unlistedTopLevel'), 'an unlisted top-level manifest key was stored');
  console.log('OK skinPack does not invent English fields and ignores blank / unlisted keys');

  // 3) Values are trimmed before storage.
  const trimmed = await inspectManifest(makeManifest({
    intro: {
      kickerEn: '  \t LADY QWEN · TRIMMED  \n',
      titleEn: '\n Fixture · Trimmed \t',
      lineEn: '  A trimmed English line.  '
    }
  }));
  const trimmedIntro = trimmed.manifest.intro;
  assert(trimmedIntro.kickerEn === 'LADY QWEN · TRIMMED', 'kickerEn was not trimmed: ' + JSON.stringify(trimmedIntro.kickerEn));
  assert(trimmedIntro.titleEn === 'Fixture · Trimmed', 'titleEn was not trimmed: ' + JSON.stringify(trimmedIntro.titleEn));
  assert(trimmedIntro.lineEn === 'A trimmed English line.', 'lineEn was not trimmed: ' + JSON.stringify(trimmedIntro.lineEn));
  console.log('OK skinPack trims English intro fields');

  // 4) Overlong values are cut to the documented caps (80 / 60 / 160); values at the cap survive intact.
  const overlongSeed = { kickerEn: 'K', titleEn: 'T', lineEn: 'L' };
  const overlongIntro = {};
  const exactCapIntro = {};
  ENGLISH_FIELD_LIMITS.forEach(function (pair) {
    overlongIntro[pair[0]] = '  ' + overlongSeed[pair[0]].repeat(pair[1] + 120);
    exactCapIntro[pair[0]] = overlongSeed[pair[0]].repeat(pair[1]);
  });
  const overlong = await inspectManifest(makeManifest({ intro: overlongIntro }));
  const exactCap = await inspectManifest(makeManifest({ intro: exactCapIntro }));
  ENGLISH_FIELD_LIMITS.forEach(function (pair) {
    const key = pair[0];
    const cap = pair[1];
    const expected = overlongSeed[key].repeat(cap);
    assert(overlong.manifest.intro[key] === expected, key + ' was not cut to ' + cap + ' chars (got ' + (overlong.manifest.intro[key] || '').length + ')');
    assert(exactCap.manifest.intro[key] === expected, key + ' at exactly ' + cap + ' chars should be kept intact');
  });

  // A cut must never leave a dangling high surrogate (e.g. an emoji straddling the cap).
  const surrogate = await inspectManifest(makeManifest({
    intro: { kickerEn: 'K'.repeat(79) + '😀' + 'tail' }
  }));
  assert(surrogate.manifest.intro.kickerEn === 'K'.repeat(79), 'kickerEn cut left a partial surrogate pair');
  console.log('OK skinPack cuts English intro fields to 80 / 60 / 160 chars');

  // 5) Non-string values are ignored (never coerced): number / array / object / null / boolean / zero.
  const wrongTypes = await inspectManifest(makeManifest({
    intro: { kicker: '中文引导', kickerEn: 42, titleEn: ['Fixture'], lineEn: { en: 'Fixture' } }
  }));
  assertNoEnglishFields(wrongTypes.manifest.intro, 'manifest with wrong English field types');
  assert(wrongTypes.manifest.intro.kicker === '中文引导', 'base kicker changed when English values had wrong types');

  const moreWrongTypes = await inspectManifest(makeManifest({
    intro: { kickerEn: null, titleEn: false, lineEn: 0 }
  }));
  assertNoEnglishFields(moreWrongTypes.manifest.intro, 'manifest with null / boolean / zero English fields');
  console.log('OK skinPack ignores non-string English intro values');

  // 6) An ordinary palette-only pack without intro still imports.
  const ordinary = await inspectManifest(makeManifest({}), 'ordinary.json');
  assert(ordinary.format === 'json', 'ordinary JSON pack format changed: ' + ordinary.format);
  assert(ordinary.manifest.name === 'Intro EN Fixture', 'ordinary pack name changed: ' + ordinary.manifest.name);
  assert(ordinary.manifest.id === 'intro-en-fixture', 'ordinary pack id changed: ' + ordinary.manifest.id);
  assert(ordinary.manifest.intro === null, 'ordinary pack without intro should keep intro null');
  assert(ordinary.manifest.tokens['--ty-theme-primary'] === '#efb862', 'ordinary pack token changed');
  assert(ordinary.contrast && typeof ordinary.contrast.primary === 'number', 'ordinary pack contrast audit is missing');
  assert(Array.isArray(ordinary.bundledAssets) && ordinary.bundledAssets.length === 0, 'ordinary pack should have no bundled assets');
  console.log('OK ordinary packs without intro still import');
}

async function testTokenValidation() {
  // Token names are lowercase-only: CSS custom properties are case-sensitive and qwen-skin.css reads lowercase names.
  const upperPrefix = makeManifest({});
  upperPrefix.tokens['--TY-theme-primary'] = '#efb862';
  const upperPrefixMessage = await inspectRejects(upperPrefix, 'uppercase prefix token key --TY-theme-primary');
  assert(/--TY-theme-primary/.test(upperPrefixMessage), 'rejection of --TY-theme-primary did not name the key: ' + upperPrefixMessage);

  const upperSuffix = makeManifest({});
  upperSuffix.tokens['--ty-background-Hover'] = '#101010';
  const upperSuffixMessage = await inspectRejects(upperSuffix, 'uppercase suffix token key --ty-background-Hover');
  assert(/--ty-background-Hover/.test(upperSuffixMessage), 'rejection of --ty-background-Hover did not name the key: ' + upperSuffixMessage);

  const mixedQw = makeManifest({});
  mixedQw.tokens['--Qw-text-primary'] = '#f7f1ff';
  await inspectRejects(mixedQw, 'mixed-case token key --Qw-text-primary');
  console.log('OK skinPack rejects uppercase token keys');

  // Quotes / backticks in token values are rejected as defense in depth.
  const quotePayloads = [
    ['--ty-quote-double', 'red" onmouseover="alert(1)'],
    ['--ty-quote-single', "'Segoe UI', sans-serif"],
    ['--ty-quote-backtick', 'red` onmouseover=`alert(1)']
  ];
  for (const [key, value] of quotePayloads) {
    const manifest = makeManifest({});
    manifest.tokens[key] = value;
    const message = await inspectRejects(manifest, 'quote-bearing token value for ' + key);
    assert(message.indexOf(key) !== -1, 'rejection for ' + key + ' did not name the key: ' + message);
  }
  console.log('OK skinPack rejects quotes and backticks in token values');

  // Ordinary values that use CSS functions, commas and percent signs must keep working.
  const richTokens = {
    '--ty-line-border': 'rgba(239, 184, 98, 0.22)',
    '--ty-line-capsule': 'rgba(191, 174, 255, 0.20)',
    '--ty-extra-gradient': 'linear-gradient(135deg, #120d1c, #1d162d)',
    '--qw-extra-mix': 'color-mix(in srgb, #efb862 35%, transparent)'
  };
  const rich = makeManifest({});
  Object.assign(rich.tokens, richTokens);
  const richResult = await inspectManifest(rich);
  Object.keys(richTokens).forEach(function (key) {
    assert(richResult.manifest.tokens[key] === richTokens[key], 'legitimate token value changed or was rejected: ' + key);
  });
  console.log('OK skinPack keeps legitimate CSS function token values');
}

async function testZipFixture() {
  // In-memory .qwskin.zip fixture: only skin.json, no external files or network.
  const zipIntro = {
    style: 'veil',
    kicker: '中文引导',
    title: '中文标题',
    line: '中文台词',
    kickerEn: 'LADY QWEN · ZIP FIXTURE',
    titleEn: 'Zip Fixture · Curtain Up',
    lineEn: 'A zipped English line.'
  };
  const zipManifest = makeManifest({ intro: zipIntro });
  const manifestBytes = new TextEncoder().encode(JSON.stringify(zipManifest, null, 2));
  const zipBlob = await api.buildZipArchive([{ name: 'skin.json', bytes: manifestBytes, compress: true }]);
  const zipResult = await api.inspectSkinPack(zipBlob, 'zip-fixture.qwskin.zip');
  assert(zipResult.format === 'zip', 'zip fixture was not detected as zip: ' + zipResult.format);
  assert(zipResult.manifest.intro && zipResult.manifest.intro.kickerEn === zipIntro.kickerEn, 'kickerEn was dropped from the zip fixture');
  assert(zipResult.manifest.intro.titleEn === zipIntro.titleEn, 'titleEn was dropped from the zip fixture');
  assert(zipResult.manifest.intro.lineEn === zipIntro.lineEn, 'lineEn was dropped from the zip fixture');
  console.log('OK in-memory zip fixture keeps English intro fields');
}

function testAuthoringPrompts() {
  const zh = api.buildExternalSkinAuthoringPrompt('zh');
  const en = api.buildExternalSkinAuthoringPrompt('en');
  assert(typeof zh === 'string' && zh.length > 10000, 'Chinese authoring prompt is missing or truncated');
  assert(typeof en === 'string' && en.length > 10000, 'English authoring prompt is missing or truncated');
  const pythonBlocks = prompt => Array.from(prompt.matchAll(/```python\r?\n([\s\S]*?)```/g));
  const zhBlocks = pythonBlocks(zh);
  const enBlocks = pythonBlocks(en);
  assert(zhBlocks.length === 1 && enBlocks.length === 1, 'each prompt must include exactly one Python self-check block');
  assert(zh.includes('执行契约（开始生成前先读）') && en.includes('Execution contract (read before generating)'), 'execution contract is missing');
  assert(zh.includes('回复前逐项确认') && en.includes('Before you reply, verify every item below'), 'final preflight checklist is missing');
  assert(zh.includes('一律使用不透明') && en.includes('must be an opaque'), 'opaque #RRGGBB rule is missing');
  assert(zh.includes('核心色缺失或不是 #RRGGBB') && en.includes('missing core color or not #RRGGBB'), 'self-check hex enforcement is missing');
  assert(zh.includes('缺少 assets.wallpaper') && en.includes('assets.wallpaper is required'), 'self-check wallpaper requirement is missing');
  assert(zhBlocks[0][1].includes('utf-8-sig') && enBlocks[0][1].includes('utf-8-sig'), 'self-check should tolerate a UTF-8 BOM');
  assert(zhBlocks[0][1].includes('except (TypeError, ValueError)') && enBlocks[0][1].includes('except (TypeError, ValueError)'), 'self-check numeric guard is missing');
  assert(zh.includes('通用占位图') && en.includes('generic fallback image'), 'DIY fallback behavior note is missing');
  const cjk = value => (value.match(/[\u4e00-\u9fff]/g) || []).length;
  assert(cjk(en) === 0, 'English authoring prompt contains CJK characters');
  assert(!zh.includes('Execution contract'), 'Chinese authoring prompt contains the English execution-contract heading');
  console.log('OK skinPack authoring prompts include execution contract, stricter self-check and preflight');
}

(async function main() {
  testSlugIds();
  await testEnglishIntroFields();
  await testTokenValidation();
  await testZipFixture();
  testAuthoringPrompts();
  console.log('OK skinPack tests passed (' + assertionCount + ' assertions)');
})().catch(function (error) {
  console.error('FAIL ' + (error && error.message ? error.message : String(error)));
  process.exit(1);
});
