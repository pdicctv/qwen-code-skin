'use strict';

require('./skinPack.js');

const api = globalThis.__QWEN_SKIN_PACK__;
if (!api || typeof api.slugifyId !== 'function') {
  console.error('FAIL skinPack API is missing slugifyId');
  process.exit(1);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

try {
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
} catch (error) {
  console.error('FAIL ' + (error && error.message ? error.message : String(error)));
  process.exit(1);
}
