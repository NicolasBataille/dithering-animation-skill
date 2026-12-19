// Glyph output (engine/glyphs.js), additive light with a soft shoulder and the braking
// curves (engine/dither.js): ramps, cell sampling, masks for zones and transitions,
// determinism, palette-exact ink, and the frame time of the glyph examples.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { loadEngine, SKILL_DIR } from '../scripts/lib/engine.mjs';
import { prepare } from '../scripts/lib/frames.mjs';

const D = loadEngine();
const G = D.glyphs;

/** Number of lit font pixels of a character, as the glyph output draws it. */
const inkOf = (ch) => G.ramp(ch).ink[0];
/** Count of pixels of a raster equal to a colour (exact, sRGB 0..1). */
function countColour(g, rgb) {
  let n = 0;
  for (let i = 0; i < g.buf.length; i += 3) if (Math.abs(g.buf[i] - rgb[0]) < 1e-6 && Math.abs(g.buf[i + 1] - rgb[1]) < 1e-6 && Math.abs(g.buf[i + 2] - rgb[2]) < 1e-6) n++;
  return n;
}

test('glyphs: the module is loaded with the engine', () => {
  assert.equal(typeof G, 'object');
  for (const f of ['ramp', 'layer', 'cellThreshold']) assert.equal(typeof G[f], 'function', f);
  assert.ok(G.RAMPS && Object.keys(G.RAMPS).length >= 4);
});

test('glyphs: every preset ramp starts empty and gains ink from one step to the next', () => {
  for (const [name, chars] of Object.entries(G.RAMPS)) {
    const r = G.ramp(name);
    assert.equal(r.chars, chars);
    assert.equal(r.ink[0], 0, `${name}: the first step is empty`);
    for (let i = 1; i < r.ink.length; i++) assert.ok(r.ink[i] >= r.ink[i - 1], `${name}: "${r.chars[i]}" has less ink than "${r.chars[i - 1]}"`);
    assert.ok(r.ink[r.ink.length - 1] >= 15, `${name}: the last step is dense`);
  }
});

test('glyphs: custom ramps are accepted, unknown characters are refused', () => {
  assert.equal(G.ramp(' .*#').n, 4);
  assert.throws(() => G.ramp(' .¤'), /no glyph/);
  assert.throws(() => G.ramp(''), /at least two/);
  assert.throws(() => G.ramp('nope-preset-name-that-is-long'), /no glyph|Unknown/);
});

test('glyphs: the shared font is unchanged (lower-case x still maps to the capital)', () => {
  assert.equal(D.font.glyphs.x, undefined);
  assert.deepEqual(G.ramp('x').rows[0], G.glyphRows('x'));
  assert.notDeepEqual(G.glyphRows('x'), D.font.glyphs.X);
});

test('glyphs: a layer fits the raster in whole cells, centred', () => {
  const g = new D.Raster(100, 50);
  const L = G.layer({ ramp: 'classic', scale: 1 }).fit(g);
  assert.equal(L.cols, 16); assert.equal(L.rows, 6);
  assert.equal(L.x0, 2); assert.equal(L.y0, 1);
  assert.equal(L.field.w, 16); assert.equal(L.field.h, 6);
  assert.equal(L.mask.length, 96);
  const L2 = G.layer({ ramp: 'classic', scale: 2 }).fit(g);
  assert.equal(L2.cols, 8); assert.equal(L2.rows, 3);
  const f = L.field;
  assert.equal(L.fit(g).field, f, 'same size: nothing reallocated');
});

test('glyphs: brightness picks the step of the ramp, black cells stay empty', () => {
  const g = new D.Raster(60, 8);
  const L = G.layer({ ramp: ' .:+#', scale: 1 }).fit(g);
  [0, 0.2, 0.45, 0.7, 1].forEach((v, i) => L.field.px(i, 0, [v, v, v]));
  assert.deepEqual([0, 1, 2, 3, 4].map((i) => L.charAt(i, 0)), [' ', '.', ':', '+', '#']);
  assert.equal(L.charAt(5, 0), ' ');
});

test('glyphs: ink is an exact palette colour, so it stays flat once dithered', () => {
  const P = D.palette('phosphor');
  const g = new D.Raster(48, 16).clear(P.hex[0]);
  const L = G.layer({ ramp: 'classic', palette: P, mode: 'over', bg: P.hex[0] }).fit(g);
  L.field.clear([0.35, 0.8, 0.4]);
  L.stamp(g);
  const out = D.ditherBuffer(g.buf, g.w, g.h, P, 'bayer8');
  const colours = new Set();
  for (let i = 0; i < out.length; i += 4) colours.add((out[i] << 16) | (out[i + 1] << 8) | out[i + 2]);
  assert.equal(colours.size, 2, 'background and one ink colour, no stipple');
  for (let i = 0; i < g.buf.length; i += 3) {
    const k = P.rgb.findIndex((c) => Math.abs(c[0] - g.buf[i]) < 1e-6 && Math.abs(c[1] - g.buf[i + 1]) < 1e-6 && Math.abs(c[2] - g.buf[i + 2]) < 1e-6);
    assert.ok(k >= 0, 'every stamped pixel is a palette colour');
  }
});

test('glyphs: a fixed ink colour gives a monochrome output', () => {
  const g = new D.Raster(60, 16);
  const L = G.layer({ ramp: 'classic', color: '#2bf5ff', mode: 'ink' }).fit(g);
  L.field.clear([0.6, 0.6, 0.6]);
  L.stamp(g);
  const lit = countColour(g, D.parseColor('#2bf5ff'));
  assert.ok(lit > 0);
  assert.equal(lit + countColour(g, [0, 0, 0]), g.w * g.h);
});

test('glyphs: sample averages the source over each cell', () => {
  const src = new D.Raster(12, 8).clear('#000000').rect(0, 0, 6, 8, '#ffffff');
  const L = G.layer({ ramp: 'classic' }).fit(src);
  L.sample(src);
  assert.deepEqual(L.field.get(0, 0).map((v) => +v.toFixed(5)), [1, 1, 1]);
  assert.deepEqual(L.field.get(1, 0), [0, 0, 0]);
  const half = new D.Raster(6, 8).clear('#000000').rect(0, 0, 3, 8, '#ffffff');
  const H = G.layer({ ramp: 'classic' }).fit(half).sample(half);
  assert.ok(Math.abs(H.field.get(0, 0)[0] - 0.5) < 1e-6);
});

test('glyphs: the mask decides cell by cell (zone mixing)', () => {
  const P = D.palette('phosphor');
  const g = new D.Raster(60, 8).clear(P.hex[2]);
  const before = Float32Array.from(g.buf);
  const L = G.layer({ ramp: 'classic', palette: P, mode: 'over', bg: P.hex[0] }).fit(g);
  L.field.clear('#ffffff');
  L.fillMask((cx) => (cx < 5 ? 1 : 0));
  const drawn = L.stamp(g);
  assert.equal(drawn, 5);
  // right half untouched, left half rewritten
  for (let y = 0; y < 8; y++) for (let x = 30; x < 60; x++) assert.equal(g.buf[(y * 60 + x) * 3], before[(y * 60 + x) * 3]);
  assert.notDeepEqual(g.get(0, 0), Array.from(before.subarray(0, 3)));
});

test('glyphs: a mask between 0 and 1 dissolves cell by cell, and grows with the value', () => {
  const g = new D.Raster(24 * 6, 24 * 8);
  const L = G.layer({ ramp: 'classic', mode: 'over', bg: '#000000' }).fit(g);
  L.field.clear('#ffffff');
  let last = -1;
  for (const m of [0, 0.25, 0.5, 0.75, 1]) {
    L.fillMask(() => m);
    const n = L.stamp(new D.Raster(g.w, g.h));
    assert.ok(n > last, `mask ${m}: ${n} cells`);
    assert.ok(Math.abs(n / (L.cols * L.rows) - m) <= 1 / 16 + 1e-9, `mask ${m}: ${n} cells out of ${L.cols * L.rows}`);
    last = n;
  }
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { const v = G.cellThreshold(x, y); assert.ok(v > 0 && v < 1); }
});

test('glyphs: put places a given character whatever the brightness, clear removes it', () => {
  const g = new D.Raster(36, 8);
  const L = G.layer({ ramp: 'classic', mode: 'ink', palette: 'champagne' }).fit(g);
  L.put(1, 0, '/', '#e8c070').put(2, 0, '!', '#e8c070');
  assert.equal(L.charAt(1, 0), '/'); assert.equal(L.charAt(2, 0), '!'); assert.equal(L.charAt(0, 0), ' ');
  L.put(99, 0, '/', '#ffffff');   // outside the grid: ignored
  assert.throws(() => L.put(3, 0, '¤', '#ffffff'), /no glyph/);
  L.stamp(g);
  const P = D.palette('champagne'), gold = P.rgb[P.hex.indexOf('#e8c070')];
  assert.ok(countColour(g, gold) >= D.glyphs.ramp('/').ink[0] + D.glyphs.ramp('!').ink[0]);
  L.clear();
  assert.equal(L.charAt(1, 0), ' ');
});

test('glyphs: measure max lets a saturated colour reach the densest character', () => {
  const g = new D.Raster(12, 8);
  const a = G.layer({ ramp: 'classic' }).fit(g), b = G.layer({ ramp: 'classic', measure: 'max' }).fit(g);
  a.field.px(0, 0, '#00ffff'); b.field.px(0, 0, '#00ffff');
  assert.equal(b.charAt(0, 0), '#');
  assert.notEqual(a.charAt(0, 0), '#');
});

test('glyphs: add mode adds light and never darkens', () => {
  const g = new D.Raster(30, 8).clear('#203040');
  const before = Float32Array.from(g.buf);
  const L = G.layer({ ramp: 'classic', mode: 'add', gain: 1 }).fit(g);
  L.field.clear('#806020');
  L.stamp(g);
  let up = 0;
  for (let i = 0; i < g.buf.length; i++) { assert.ok(g.buf[i] >= before[i] - 1e-7); if (g.buf[i] > before[i]) up++; }
  assert.ok(up > 0);
});

test('glyphs: stamping is deterministic', () => {
  const run = () => {
    const g = new D.Raster(90, 40).clear('#000000');
    const L = G.layer({ ramp: 'waves', palette: 'tide', mode: 'over', bg: '#000000', dither: true }).fit(g);
    for (let y = 0; y < L.rows; y++) for (let x = 0; x < L.cols; x++) L.field.px(x, y, [x / L.cols, y / L.rows, 0.8]);
    L.fillMask((cx, cy, u) => u);
    L.stamp(g);
    return Array.from(g.buf);
  };
  assert.deepEqual(run(), run());
});

test('light: overlapping splats add up, in any order, and burn towards white', () => {
  const one = new D.Raster(41, 41).clear('#000000').blend('add').halo(20, 20, 3, 14, '#ffb040', 1).blend('normal');
  const a = new D.Raster(41, 41).clear('#000000').blend('add').halo(20, 20, 3, 14, '#ffb040', 1).halo(22, 20, 3, 14, '#40a0ff', 1).blend('normal');
  const b = new D.Raster(41, 41).clear('#000000').blend('add').halo(22, 20, 3, 14, '#40a0ff', 1).halo(20, 20, 3, 14, '#ffb040', 1).blend('normal');
  for (let i = 0; i < a.buf.length; i++) assert.ok(Math.abs(a.buf[i] - b.buf[i]) < 1e-6, 'order independent');
  const sum = (r, x, y) => r.get(x, y).reduce((s, v) => s + v, 0);
  assert.ok(sum(a, 21, 20) > sum(one, 21, 20), 'two lights are brighter than one');
  a.expose();
  const c = a.get(21, 20);
  assert.ok(c.every((v) => v <= 1 && v >= 0), 'exposed values stay in 0..1');
  assert.ok(Math.min(...c) > 0.75, 'the overlap of warm and cold light goes towards white: ' + c.map((v) => v.toFixed(2)));
  const edge = one.expose().get(20, 28);
  assert.ok(edge[0] > edge[2], 'the halo keeps its hue away from the core');
});

test('light: expose leaves values under the knee alone and stays monotone', () => {
  const r = new D.Raster(64, 1);
  for (let x = 0; x < 64; x++) r.buf.set([x / 20, x / 40, x / 80], x * 3);   // HDR values: px() would read them as 0..255
  const before = Float32Array.from(r.buf);
  r.expose({ knee: 0.7 });
  for (let x = 0; x < 64; x++) {
    const i = x * 3;
    if (Math.max(before[i], before[i + 1], before[i + 2]) <= 0.7) assert.deepEqual(Array.from(r.buf.subarray(i, i + 3)), Array.from(before.subarray(i, i + 3)));
    if (x) assert.ok(r.buf[i] >= r.buf[i - 3] - 1e-7 && r.buf[i + 1] >= r.buf[i - 2] - 1e-7, 'monotone');
  }
});

test('curves: the ease-out curves start at 0, end at 1, rise and slow down', () => {
  const names = ['outQuad', 'outQuart', 'outQuint', 'outExpo', 'outCirc'];
  const fns = names.map((n) => [n, D.ease[n]]).concat([['brake(4)', D.ease.brake(4)], ['brake(9)', D.ease.brake(9)]]);
  for (const [n, f] of fns) {
    assert.equal(typeof f, 'function', n);
    assert.ok(Math.abs(f(0)) < 1e-9 && Math.abs(f(1) - 1) < 1e-9, `${n}: f(0)=0, f(1)=1`);
    let prev = 0, prevStep = Infinity;
    for (let i = 1; i <= 50; i++) {
      const v = f(i / 50), step = v - prev;
      assert.ok(step >= -1e-12, `${n}: rises`);
      assert.ok(step <= prevStep + 1e-9, `${n}: slows down`);
      prev = v; prevStep = step;
    }
  }
  assert.ok(D.ease.outCubic(0.5) === 0.875, 'existing curves unchanged');
});

test('curves: motion is in the k context of both scene kinds', () => {
  assert.equal(D.headless.pixels({ size: [8, 8] }).k.motion, D.motion);
  assert.equal(D.headless.world({ build() {} }).k.motion, D.motion);
});

test('curves: flight under drag and gravity', () => {
  const { flight, drag } = D.motion;
  assert.deepEqual(flight(0, 10, -20, 2, 9.8), [0, 0]);
  assert.ok(Math.abs(drag(1e6, 2) - 0.5) < 1e-9, 'unit speed stops at 1/k');
  assert.ok(Math.abs(drag(1e-6, 2) - 1e-6) < 1e-9, 'starts at unit speed');
  const [x1] = flight(1, 10, 0, 2, 0), [x2] = flight(2, 10, 0, 2, 0), [x3] = flight(3, 10, 0, 2, 0);
  assert.ok(x2 - x1 < x1 && x3 - x2 < x2 - x1, 'braking: each second covers less ground');
  const ys = [0.5, 1, 2, 4, 8].map((t) => flight(t, 0, -30, 1.5, 12)[1]);
  assert.ok(ys[0] < 0, 'goes up first (y down is positive)');
  assert.ok(ys[4] > ys[3], 'then falls');
  const v = (t) => (flight(t + 1e-4, 0, 0, 1.5, 12)[1] - flight(t, 0, 0, 1.5, 12)[1]) / 1e-4;
  assert.ok(Math.abs(v(40) - 12 / 1.5) < 1e-2, 'terminal fall speed g/k');
  assert.deepEqual(flight(1, 3, 4, 0, 0).map((x) => +x.toFixed(9)), [3, 4], 'no drag, no gravity: straight line');
});

// Frame time of the glyph examples (draw + dithering, the CPU work of one frame),
// at the size of a laptop window. A browser adds the upload, so the budget is half of 16.7 ms.
const PERF = [['68-feu-artifice-ville', 8.3], ['69-vagues-ascii', 8.3], ['70-tramage-ascii', 8.3]];
for (const [id, budget] of PERF) {
  test(`frame time: ${id} draws and dithers a frame within ${budget} ms (60 fps)`, (t) => {
    const ex = prepare(path.join(SKILL_DIR, 'examples', id + '.html'), { view: { w: 1440, h: 810 } });
    const P = ex.period;
    for (let i = 0; i < 8; i++) ex.render((P * i) / 8);
    // best of three batches: a busy machine slows a batch down, never speeds one up
    const n = 24, batch = () => {
      const t0 = process.hrtime.bigint();
      for (let i = 0; i < n; i++) ex.render((P * i) / n);
      return Number(process.hrtime.bigint() - t0) / 1e6 / n;
    };
    const ms = Math.min(batch(), batch(), batch());
    t.diagnostic(`${id}: ${ms.toFixed(2)} ms per frame at ${ex.w}×${ex.h}`);
    assert.ok(ms < budget, `${ms.toFixed(2)} ms per frame`);
  });
}
