const test = require('node:test');
const assert = require('node:assert/strict');
const { generateProductBarcode, buildCode39Svg } = require('../src/utils/productBarcode.js');

test('generated product barcode is unique-looking and valid Code 39 data', () => {
  const first = generateProductBarcode();
  const second = generateProductBarcode();
  assert.match(first, /^SBP[A-Z0-9]+$/);
  assert.notEqual(first, second);
});

test('Code 39 SVG includes start/stop bars and rejects unsupported input', () => {
  const svg = buildCode39Svg('SBP123-ABC');
  assert.match(svg, /^<svg /);
  assert.match(svg, /<rect /);
  assert.match(svg, /viewBox=/);
  assert.throws(() => buildCode39Svg('bad value'), /A-Z, 0-9 and hyphen/);
});
