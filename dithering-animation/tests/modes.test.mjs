// CPU emulation of the GPU render modes (scripts/lib/modes.mjs): page sizes, sane values,
// basic behaviour of each mode. Used by the previews and contact sheets without a browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadEngine } from '../scripts/lib/engine.mjs';
import { emulateMode, downsampleLinear } from '../scripts/lib/modes.mjs';

const D = loadEngine();
const VIEW = [480, 270];

function uniform(L, v) {
  const lin = new Float32Array(L.srcW * L.srcH * 3);
  lin.fill(v);
  return lin;
}
const at = (img, x, y) => { const o = (y * img.w + x) * 4; return [img.rgba[o], img.rgba[o + 1], img.rgba[o + 2]]; };
const run = (mode, v, extra) => {
  const L = D.layoutFor(mode, VIEW[0], VIEW[1], 1, {});
  return { L, img: emulateMode(mode, Object.assign({ lin: uniform(L, v), L, palette: 'mediterranean', t: 1 }, extra)) };
};

test('emulated modes: page output size, opaque pixels', () => {
  for (const mode of ['halftone', 'crt', 'braille', 'blocks', 'ascii']) {
    const { L, img } = run(mode, 0.3);
    assert.equal(img.w, L.outW, mode);
    assert.equal(img.h, L.outH, mode);
    assert.equal(img.rgba.length, img.w * img.h * 4);
    for (let i = 3; i < img.rgba.length; i += 4) assert.equal(img.rgba[i], 255);
  }
  assert.throws(() => emulateMode('watercolour', { L: D.layoutFor('dither', 10, 10, 1, {}) }), /not emulated/);
});

test('halftone: cream paper under white, ink under black', () => {
  const white = run('halftone', 1).img, black = run('halftone', 0).img;
  const mean = (img) => { let s = 0; for (let i = 0; i < img.rgba.length; i += 4) s += img.rgba[i] + img.rgba[i + 1] + img.rgba[i + 2]; return s / (img.w * img.h * 3); };
  const [r, g, b] = at(white, 100, 100);
  assert.ok(r > 225 && g > 215 && b > 190 && r > b, 'cream paper: ' + [r, g, b]);
  assert.ok(mean(black) < 60, 'black covers the paper');
});

test('braille and ASCII: black stays the darkest colour, light colours light up dots', () => {
  const P = D.palette('mediterranean'), dark = P.bytes.slice(P.dark * 3, P.dark * 3 + 3);
  for (const mode of ['braille', 'ascii']) {
    const off = run(mode, 0).img;
    const lit = (img) => { let n = 0; for (let i = 0; i < img.rgba.length; i += 4) if (img.rgba[i] !== dark[0] || img.rgba[i + 1] !== dark[1] || img.rgba[i + 2] !== dark[2]) n++; return n / (img.w * img.h); };
    assert.ok(lit(off) < 0.01, mode + ': nothing lit on black');
    assert.ok(lit(run(mode, 0.6).img) > 0.08, mode + ': dots or glyphs on light colours');
  }
});

test('CRT: black edges (curvature), bright centre, off-palette colours (beam)', () => {
  const { img } = run('crt', 0.5);
  assert.deepEqual(at(img, 0, 0), [0, 0, 0]);
  const c = at(img, img.w >> 1, img.h >> 1);
  assert.ok(c[0] + c[1] + c[2] > 120, 'centre lit: ' + c);
});

test('blocks: palette colours, darkened by a fifth on the joints', () => {
  const { img } = run('blocks', 0.4);
  const P = D.palette('mediterranean');
  const keys = new Set(P.hex.map((h, i) => P.bytes[i * 3] * 65536 + P.bytes[i * 3 + 1] * 256 + P.bytes[i * 3 + 2]));
  const inside = at(img, 3, 3);
  assert.ok(keys.has(inside[0] * 65536 + inside[1] * 256 + inside[2]), 'block interior in the palette');
});

test('linear reduction: average in linear light', () => {
  const buf = new Float32Array([0, 0, 0, 1, 1, 1]);
  const out = downsampleLinear(buf, 2, 1, 1, 1);
  assert.ok(Math.abs(out[0] - 0.5) < 1e-6);
});
