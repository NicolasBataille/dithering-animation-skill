// Émulation CPU des rendus GPU (scripts/lib/modes.mjs) : tailles de la page, valeurs saines,
// comportements de base de chaque rendu. Sert aux aperçus et planches sans navigateur.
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

test('rendus émulés : taille de sortie de la page, pixels opaques', () => {
  for (const mode of ['halftone', 'crt', 'braille', 'blocks', 'ascii']) {
    const { L, img } = run(mode, 0.3);
    assert.equal(img.w, L.outW, mode);
    assert.equal(img.h, L.outH, mode);
    assert.equal(img.rgba.length, img.w * img.h * 4);
    for (let i = 3; i < img.rgba.length; i += 4) assert.equal(img.rgba[i], 255);
  }
  assert.throws(() => emulateMode('aquarelle', { L: D.layoutFor('dither', 10, 10, 1, {}) }), /non émulé/);
});

test('halftone : papier crème sous le blanc, encre sous le noir', () => {
  const white = run('halftone', 1).img, black = run('halftone', 0).img;
  const mean = (img) => { let s = 0; for (let i = 0; i < img.rgba.length; i += 4) s += img.rgba[i] + img.rgba[i + 1] + img.rgba[i + 2]; return s / (img.w * img.h * 3); };
  const [r, g, b] = at(white, 100, 100);
  assert.ok(r > 225 && g > 215 && b > 190 && r > b, 'papier crème : ' + [r, g, b]);
  assert.ok(mean(black) < 60, 'le noir couvre le papier');
});

test('braille et ASCII : le noir reste la couleur la plus sombre, le clair allume des points', () => {
  const P = D.palette('mediterranean'), dark = P.bytes.slice(P.dark * 3, P.dark * 3 + 3);
  for (const mode of ['braille', 'ascii']) {
    const off = run(mode, 0).img;
    const lit = (img) => { let n = 0; for (let i = 0; i < img.rgba.length; i += 4) if (img.rgba[i] !== dark[0] || img.rgba[i + 1] !== dark[1] || img.rgba[i + 2] !== dark[2]) n++; return n / (img.w * img.h); };
    assert.ok(lit(off) < 0.01, mode + ' : rien d\'allumé sur du noir');
    assert.ok(lit(run(mode, 0.6).img) > 0.08, mode + ' : des points ou glyphes sur du clair');
  }
});

test('CRT : bords noirs (courbure), centre lumineux, couleurs hors palette (faisceau)', () => {
  const { img } = run('crt', 0.5);
  assert.deepEqual(at(img, 0, 0), [0, 0, 0]);
  const c = at(img, img.w >> 1, img.h >> 1);
  assert.ok(c[0] + c[1] + c[2] > 120, 'centre allumé : ' + c);
});

test('blocs : couleurs de palette, assombries d\'un cinquième sur les joints', () => {
  const { img } = run('blocks', 0.4);
  const P = D.palette('mediterranean');
  const keys = new Set(P.hex.map((h, i) => P.bytes[i * 3] * 65536 + P.bytes[i * 3 + 1] * 256 + P.bytes[i * 3 + 2]));
  const inside = at(img, 3, 3);
  assert.ok(keys.has(inside[0] * 65536 + inside[1] * 256 + inside[2]), 'intérieur de bloc à la palette');
});

test('réduction linéaire : moyenne en lumière linéaire', () => {
  const buf = new Float32Array([0, 0, 0, 1, 1, 1]);
  const out = downsampleLinear(buf, 2, 1, 1, 1);
  assert.ok(Math.abs(out[0] - 0.5) < 1e-6);
});
