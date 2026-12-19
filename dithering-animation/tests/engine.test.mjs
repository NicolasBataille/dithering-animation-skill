// Propriétés du moteur : seuils, palettes, appariement des couleurs (garde de teinte, fondu),
// aplats exacts, boucles, police, formats PNG/GIF, déterminisme, shaders.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadEngine, SKILL_DIR, loadExample } from '../scripts/lib/engine.mjs';
import { encodePNG, decodePNG, upscale } from '../scripts/lib/png.mjs';
import { encodeGIF, decodeGIF } from '../scripts/lib/gif.mjs';
import { extractShaders, findCompiler, compileShaders } from '../scripts/lib/glsl.mjs';

const D = loadEngine();
const ALGOS = ['bayer8', 'bayer4', 'bayer2', 'blue', 'none', 'floyd', 'atkinson'];

/** Image w×h d'une seule couleur sRGB 0..1. */
function flat(rgb, w = 8, h = 8) {
  const src = new Float32Array(w * h * 3);
  for (let i = 0; i < w * h; i++) src.set(rgb, i * 3);
  return src;
}
/** Index de palette de chaque pixel d'une sortie RGBA. */
function indices(out, P) {
  const key = (r, g, b) => (r << 16) | (g << 8) | b;
  const map = new Map(P.hex.map((h, i) => [key(P.bytes[i * 3], P.bytes[i * 3 + 1], P.bytes[i * 3 + 2]), i]));
  const res = [];
  for (let i = 0; i < out.length; i += 4) {
    const k = map.get(key(out[i], out[i + 1], out[i + 2]));
    assert.notEqual(k, undefined, 'pixel hors palette');
    res.push(k);
  }
  return res;
}
const mixRgb = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

test('seuils Bayer : 2×2, 4×4, 8×8 couvrent chaque niveau une fois', () => {
  for (const [kind, n] of [['bayer2', 2], ['bayer4', 4], ['bayer8', 8]]) {
    const m = D.thresholdMap(kind);
    assert.equal(m.size, n);
    const sorted = [...m.data].sort((a, b) => a - b);
    sorted.forEach((v, k) => assert.ok(Math.abs(v - (k + 0.5) / (n * n)) < 1e-6, `${kind} niveau ${k}`));
  }
});

test('bruit bleu : 64×64 niveaux distincts, répartis, déterministe, sans amas', () => {
  const m = D.thresholdMap('blue');
  assert.equal(m.size, 64);
  assert.equal(new Set(m.data).size, 4096, 'chaque seuil une fois');
  const bins = new Array(16).fill(0);
  for (const v of m.data) { assert.ok(v > 0 && v < 1); bins[Math.min(15, Math.floor(v * 16))]++; }
  for (const b of bins) assert.ok(Math.abs(b - 256) <= 1, 'histogramme plat');
  // Voisins éloignés en valeur : l'écart moyen dépasse celui d'un bruit blanc (1/3).
  let d = 0;
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) d += Math.abs(m.data[y * 64 + x] - m.data[y * 64 + ((x + 1) % 64)]);
  assert.ok(d / 4096 > 0.36, 'écart moyen entre voisins ' + (d / 4096).toFixed(3));
  assert.deepEqual([...D.blueNoise(16)], [...D.blueNoise(16)]);
});

test('palettes : toutes valides, couleurs uniques, extrêmes justes', () => {
  const names = Object.keys(D.PALETTES);
  assert.ok(names.length >= 30);
  for (const name of names) {
    const P = D.palette(name);
    assert.ok(P.n >= 2 && P.n <= 32, name + ' : ' + P.n + ' couleurs');
    assert.ok(P.label && P.label.length > 1, name + ' : libellé');
    assert.equal(new Set(P.hex).size, P.n, name + ' : couleurs en double');
    P.lab.forEach((l) => { assert.ok(l[0] >= P.lab[P.dark][0]); assert.ok(l[0] <= P.lab[P.light][0]); });
  }
  assert.throws(() => D.palette('inexistante'), /inconnue/);
  assert.throws(() => D.addPalette('x', ['#000']), /invalide/);
});

test('une couleur exacte de palette reste un aplat, quel que soit l\'algorithme', () => {
  const bad = [];
  for (const name of Object.keys(D.PALETTES)) {
    const P = D.palette(name);
    for (let i = 0; i < P.n; i++) for (const algo of ALGOS) {
      const ks = indices(D.ditherBuffer(flat(P.rgb[i]), 8, 8, P, algo), P);
      if (ks.some((k) => k !== i)) bad.push(`${name}[${i}] ${P.hex[i]} ${algo}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('garde de teinte : jamais de paire de teintes opposées (> 110°) dans la table', () => {
  const W = 1.6, CHROMA = 0.064, COS = -0.34;
  const bad = [];
  for (const name of Object.keys(D.PALETTES)) {
    const P = D.palette(name), lut = D.paletteLUT(P);
    const L = P.lab.map((l) => [l[0], l[1] * W, l[2] * W]);
    const pairs = new Set();
    for (let i = 0; i < lut.I.length; i++) if (lut.T[i] > 0 && lut.J[i] !== lut.I[i]) pairs.add(lut.I[i] * 64 + lut.J[i]);
    for (const p of pairs) {
      const a = L[Math.floor(p / 64)], b = L[p % 64];
      const ca = Math.hypot(a[1], a[2]), cb = Math.hypot(b[1], b[2]);
      if (ca > CHROMA && cb > CHROMA && a[1] * b[1] + a[2] * b[2] < COS * ca * cb) bad.push(`${name} : ${P.hex[Math.floor(p / 64)]} + ${P.hex[p % 64]}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('mélange bleu + ocre : un aplat, pas de boue tramée', () => {
  const P = D.palette(['#2a4fb8', '#c8902c']);
  const mid = mixRgb(P.rgb[0], P.rgb[1], 0.5);
  for (const algo of ['bayer8', 'blue']) assert.equal(new Set(indices(D.ditherBuffer(flat(mid, 16, 16), 16, 16, P, algo), P)).size, 1, algo);
});

test('fondu : dans une rampe d\'une même teinte, la trame commence tôt et croît sans à-coup', () => {
  const P = D.palette(['#1d3346', '#3f6a8a', '#77a7c4']);
  let prev = -1, first = null;
  for (let s = 0; s <= 40; s++) {
    const t = s / 40;
    const ks = indices(D.ditherBuffer(flat(mixRgb(P.rgb[0], P.rgb[1], t), 16, 16), 16, 16, P, 'bayer8'), P);
    const share = ks.filter((k) => k === 1).length / ks.length;
    assert.ok(share >= prev - 1e-9, `part de la 2e couleur décroissante à t=${t}`);
    if (share > 0 && first == null) first = t;
    prev = share;
  }
  assert.ok(first != null && first <= 0.15, 'la trame apparaît dès ' + first);
  assert.equal(prev, 1);
});

test('fondu : entre teintes éloignées, pas de points isolés pour un mélange léger', () => {
  const P = D.palette(['#2e5a2a', '#c2b04a']);
  const ks = indices(D.ditherBuffer(flat(mixRgb(P.rgb[0], P.rgb[1], 0.06), 16, 16), 16, 16, P, 'bayer8'), P);
  assert.ok(ks.every((k) => k === 0), 'un mélange à 6 % reste un aplat');
});

test('boucles : chaque onde revient exactement à son départ', () => {
  for (const period of [3, 8, 12.5]) {
    const L = D.makeLoop(period);
    for (const f of ['sin', 'cos', 'saw', 'tri', 'wave', 'pingpong']) {
      for (const t of [0, 0.7, period * 0.33]) assert.ok(Math.abs(L[f](t, 2) - L[f](t + period, 2)) < 1e-9, `${f} période ${period}`);
    }
    for (const t of [0, 1.1, 2.9]) assert.ok(Math.abs(L.noise(t, 3) - L.noise(t + period, 3)) < 1e-9, 'bruit bouclé');
  }
  assert.ok(Math.abs(D.loopNoise(0.9999, 5) - D.loopNoise(0, 5)) < 0.01, 'bruit continu au raccord');
});

test('police pixel : mesure, accents, glyphes connus', () => {
  assert.equal(D.font.measure('ABC', 2), (3 * 6 - 1) * 2);
  for (const ch of 'AÉÈÀÇ0123456789·▶×') assert.ok(D.font.has(ch), ch);
  let on = 0;
  D.font.draw('É', 0, 2, 1, () => { on++; });
  assert.ok(on > 12, 'le É a son accent');
});

test('PNG : aller-retour exact (palette et couleurs libres)', () => {
  const w = 33, h = 17;
  const few = new Uint8Array(w * h * 4), many = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    few.set([(i % 3) * 100, 40, 200, 255], i * 4);
    many.set([i % 256, (i * 7) % 256, (i * 13) % 256, 255], i * 4);
  }
  for (const img of [few, many]) assert.deepEqual([...decodePNG(encodePNG(w, h, img)).rgba], [...img]);
});

test('GIF : aller-retour exact, images identiques, rectangles partiels', () => {
  const w = 29, h = 19, frames = [];
  for (let k = 0; k < 5; k++) {
    const f = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) { const x = i % w, on = x >= k * 4 && x < k * 4 + 5; f.set([on ? 230 : 20, on ? 120 : 30, 60, 255], i * 4); }
    frames.push(f);
  }
  frames.push(frames[4].slice());
  for (const diff of [true, false]) {
    const g = decodeGIF(encodeGIF(w, h, frames, { delay: 0.1, diff }));
    assert.equal(g.frames.length, frames.length);
    g.frames.forEach((f, i) => assert.deepEqual([...f], [...frames[i]], `image ${i} (diff ${diff})`));
    assert.deepEqual(g.delays, frames.map(() => 10));
  }
  assert.ok(encodeGIF(w, h, frames).length < encodeGIF(w, h, frames, { diff: false }).length, 'le codage par différences est plus léger');
  const big = decodeGIF(encodeGIF(w, h, frames, { scale: 3 }));
  assert.deepEqual([big.w, big.h], [w * 3, h * 3]);
  big.frames.forEach((f, i) => assert.deepEqual([...f], [...upscale(w, h, frames[i], 3).rgba], `image ${i} agrandie ×3`));
});

test('scène 2D : même instant, même image (aucun aléa hors graine)', () => {
  const file = path.join(SKILL_DIR, 'templates', 'scene-2d.html');
  const [{ spec }] = loadExample(file);
  const size = Array.isArray(spec.size) ? spec.size : [160, 90];
  const a = D.headless.pixels(spec, size).render(1.7), b = D.headless.pixels(spec, size).render(1.7);
  assert.deepEqual([...a.rgba], [...b.rgba]);
});

test('shaders : neuf passes assemblées par Three.js, compilées si un compilateur est là', (t) => {
  const list = extractShaders();
  assert.deepEqual(list.map((s) => s.name).sort(), ['ascii', 'blocks', 'bloom', 'braille', 'crt', 'dither', 'grade', 'halftone', 'tilt']);
  for (const s of list) { assert.match(s.vert, /void main/); assert.match(s.frag, /void main/); }
  const compiler = findCompiler();
  if (!compiler) { t.skip('aucun compilateur GLSL (glslangValidator ou macOS)'); return; }
  const bad = compileShaders(list, compiler).filter((r) => !r.ok).map((r) => `${r.name}.${r.stage} : ${r.log.split('\n')[0]}`);
  assert.deepEqual(bad, []);
});

test('documentation : chaque fichier cité par SKILL.md existe', () => {
  const md = fs.readFileSync(path.join(SKILL_DIR, 'SKILL.md'), 'utf8');
  const cited = [...md.matchAll(/`((?:references|scripts|templates|engine|examples|tests)\/[\w./-]+)`/g)].map((m) => m[1]);
  assert.ok(cited.length >= 8);
  for (const f of cited) if (!/\*|<|NN/.test(f)) assert.ok(fs.existsSync(path.join(SKILL_DIR, f)), f);
});

test('intensité d\'un fond : 1 ne change rien, 0 fond tout dans la couleur sombre, entre deux reste dans la palette', () => {
  const spec = { palette: 'night', size: [32, 18], period: 4, draw(g) { g.clear('#e4ecf5'); g.rect(0, 0, 16, 18, '#f7d98b'); } };
  const P = D.palette('night');
  const plain = D.headless.pixels(spec).render(1).rgba;
  assert.deepEqual(D.headless.pixels(Object.assign({}, spec, { intensity: 1 })).render(1).rgba, plain);
  const off = D.headless.pixels(Object.assign({}, spec, { intensity: 0 })).render(1).rgba;
  for (let i = 0; i < off.length; i += 4) assert.deepEqual([off[i], off[i + 1], off[i + 2]], [...P.bytes.slice(P.dark * 3, P.dark * 3 + 3)]);
  const half = D.headless.pixels(Object.assign({}, spec, { intensity: 0.4 })).render(1).rgba;
  indices(half, P);
  const lum = (a) => { let s = 0; for (let i = 0; i < a.length; i += 4) s += a[i] + a[i + 1] + a[i + 2]; return s; };
  assert.ok(lum(half) < lum(plain) * 0.75, 'image nettement assombrie');
  const buf = new Float32Array([1, 1, 1]);
  D.fadeBuffer(buf, P, 0.5);
  assert.ok(buf[0] < 1 && buf[0] > P.rgb[P.dark][0]);
});

test('contexte 2D : pointeur et défilement par défaut hors navigateur', () => {
  const k = D.headless.pixels({ palette: 'night', size: [8, 8], draw() {} }).k;
  assert.deepEqual(k.scroll, { y: 0, p: 0 });
  assert.equal(k.pointer.active, false);
});
