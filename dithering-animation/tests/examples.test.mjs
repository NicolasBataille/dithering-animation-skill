// Checks every example in the catalog, without a browser:
// file present and matching the catalog, no external resource, scene built without
// errors, pure animation (a function of t), seamless loop, visible motion, legible image.
// Filter: DK_ONLY=02,03-kowloon node --test tests/examples.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { SKILL_DIR, loadEngine } from '../scripts/lib/engine.mjs';
import { prepare, diffRatio } from '../scripts/lib/frames.mjs';

const require = createRequire(import.meta.url);
const CATALOG = require('../examples/catalog.js');
const EXAMPLES = path.join(SKILL_DIR, 'examples');
const only = (process.env.DK_ONLY || '').split(',').map((s) => s.trim()).filter(Boolean);
const selected = CATALOG.filter((e) => !only.length || only.some((o) => e.id.startsWith(o)));

/** File lint: nothing external, nothing non-deterministic. */
function lint(html) {
  const errs = [];
  if (/https?:\/\//i.test(html)) errs.push('external URL (http/https)');
  if (/@import|@font-face|url\(\s*['"]?(?!data:)/i.test(html)) errs.push('external CSS resource (@import, @font-face, url())');
  for (const m of html.matchAll(/<script[^>]*\bsrc="([^"]+)"/g)) {
    if (!/^\.\.\/engine\/(vendor\/three\.min|dither|glyphs|scene-kit)\.js$/.test(m[1])) errs.push('script outside the engine: ' + m[1]);
  }
  const code = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n');
  for (const bad of ['Math.random', 'Date.now', 'performance.now', 'new Date', 'setInterval', 'setTimeout', 'requestAnimationFrame']) {
    if (code.includes(bad)) errs.push(`${bad} not allowed (everything is computed from t; draw random numbers with k.rng in build/setup)`);
  }
  if (!/<html lang="en">/.test(html)) errs.push('<html lang="en"> missing');
  if (!/<title>[^<]{3,}<\/title>/.test(html)) errs.push('<title> missing');
  if (!/name="viewport"/.test(html)) errs.push('meta viewport missing');
  return errs;
}

/** Numerical state of a 3D scene, object by object (matrices, lights, materials, instances, vertices). */
function sceneState(world) {
  const objs = [];
  world.scene.updateMatrixWorld(true);
  world.camera.updateMatrixWorld(true);
  objs.push({ name: 'camera', v: Array.from(world.camera.matrixWorld.elements) });
  world.scene.traverse((o) => {
    const v = [o.visible ? 1 : 0, ...o.matrixWorld.elements];
    if (o.isLight) v.push(o.intensity, o.color.r, o.color.g, o.color.b);
    const m = o.material;
    if (m && !Array.isArray(m)) {
      v.push(m.opacity == null ? 1 : m.opacity);
      if (m.color) v.push(m.color.r, m.color.g, m.color.b);
      if (m.emissive) v.push(m.emissive.r, m.emissive.g, m.emissive.b, m.emissiveIntensity == null ? 1 : m.emissiveIntensity);
      if (m.map) v.push(m.map.offset.x, m.map.offset.y);
    }
    if (o.isInstancedMesh) { v.push(o.count); const a = o.instanceMatrix.array; for (let i = 0; i < a.length; i += 3) v.push(a[i]); }
    const g = o.geometry;
    if (g && g.attributes && g.attributes.position) {
      const a = g.attributes.position.array, step = Math.max(37, Math.floor(a.length / 2000) | 1);
      for (let i = 0; i < a.length; i += step) v.push(a[i]);
      const c = g.attributes.color;
      if (c) for (let i = 0; i < c.array.length; i += step) v.push(c.array[i]);
    }
    objs.push({ name: (o.name || o.type) + '#' + objs.length, v, seen: seen(o) });
  });
  return objs;
}
/** Visible on screen: object and parents visible, non-zero opacity and scale. */
function seen(o) {
  for (let p = o; p; p = p.parent) if (!p.visible) return false;
  const m = o.material;
  if (m && !Array.isArray(m) && m.transparent && (m.opacity == null ? 1 : m.opacity) < 0.03) return false;
  const e = o.matrixWorld.elements;
  return Math.hypot(e[0], e[1], e[2]) * Math.hypot(e[4], e[5], e[6]) * Math.hypot(e[8], e[9], e[10]) > 1e-9;
}
const l1 = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s; };
const finite = (st) => st.every((o) => o.v.every(Number.isFinite));

function sameStructure(a, b) {
  return a.length === b.length && a.every((o, i) => o.v.length === b[i].v.length);
}

/** Seam: each object's jump from P-dt to 0 stays comparable to the neighbouring steps. */
function seamGlitches(at, P) {
  const dt = P / 600;
  const s = [at(P - 2 * dt), at(P - dt), at(0), at(dt)];
  if (!s.every((x) => sameStructure(x, s[0]))) return ['the scene structure changes with t (objects added/removed in update?)'];
  const bad = [];
  s[0].forEach((o, i) => {
    if (!s[1][i].seen && !s[2][i].seen) return; // particle recycled out of view: no visible seam
    const prev = l1(s[0][i].v, s[1][i].v), jump = l1(s[1][i].v, s[2][i].v), next = l1(s[2][i].v, s[3][i].v);
    const tol = 1e-5 + 1e-7 * o.v.length;
    if (jump > 4 * Math.max(prev, next) + tol) bad.push(`${o.name} jumps by ${jump.toFixed(4)} at the seam (neighbouring steps ${Math.max(prev, next).toFixed(4)})`);
  });
  return bad;
}

/** Purity: going back to a time gives exactly the same state. */
function impure(at, P) {
  const a = at(P * 0.37), _ = [at(P * 0.81), at(P * 0.12)], b = at(P * 0.37);
  void _;
  if (!sameStructure(a, b)) return ['the scene structure changes with t'];
  return a.filter((o, i) => l1(o.v, b[i].v) > 1e-6).map((o) => `${o.name} depends on history (accumulated state or randomness in update)`);
}

/** Legible image: enough colours, no dominant flat area. */
function legibility(img) {
  const counts = new Map();
  for (let i = 0; i < img.rgba.length; i += 4) {
    const k = (img.rgba[i] << 16) | (img.rgba[i + 1] << 8) | img.rgba[i + 2];
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  const n = img.rgba.length / 4, top = Math.max(...counts.values()) / n;
  return { colors: counts.size, top };
}

test('the catalog has at least 50 examples including 30 dioramas, unique ids', () => {
  assert.ok(CATALOG.length >= 50, `${CATALOG.length} examples`);
  assert.ok(CATALOG.filter((e) => e.category === 'diorama').length >= 30);
  assert.equal(new Set(CATALOG.map((e) => e.id)).size, CATALOG.length);
});

for (const e of selected) {
  test(`${e.id}: ${e.title}`, async (t) => {
    const file = path.join(EXAMPLES, e.file);
    assert.ok(fs.existsSync(file), `missing file: examples/${e.file}`);
    const html = fs.readFileSync(file, 'utf8');

    await t.test('lint: self-contained and deterministic', () => {
      const errs = lint(html);
      assert.deepEqual(errs, []);
    });

    const ex = prepare(file);
    await t.test('matches the catalog', () => {
      assert.equal(ex.kind === 'diorama' ? 'diorama' : 'scene', e.kind, 'scene type');
      assert.equal(ex.palette, e.palette, 'palette');
      assert.equal(ex.mode, e.mode, 'default render mode');
      assert.ok(ex.spec.title, 'displayed title (spec.title)');
    });

    await t.test('pure animation and seamless loop', () => {
      const P = ex.period;
      if (ex.kind === 'diorama') {
        const at = (time) => { ex.world.step(time); return sceneState(ex.world); };
        const s0 = at(0);
        assert.ok(finite(s0), 'non-finite values (NaN) in the scene');
        assert.deepEqual(impure(at, P), []);
        assert.deepEqual(seamGlitches(at, P), []);
      } else {
        const img = (time) => ex.render(time).rgba;
        const a = img(P * 0.37); img(P * 0.81); const b = img(P * 0.37);
        assert.equal(diffRatio(a, b), 0, 'draw depends on history: redraw the whole image from t');
        const dt = P / 600;
        const prev = diffRatio(img(P - 2 * dt), img(P - dt)), jump = diffRatio(img(P - dt), img(0)), next = diffRatio(img(0), img(dt));
        assert.ok(jump <= 4 * Math.max(prev, next) + 0.004, `jump at the seam: ${(jump * 100).toFixed(2)} % of pixels (neighbouring steps ${(Math.max(prev, next) * 100).toFixed(2)} %)`);
      }
    });

    await t.test('visible motion and legible image', () => {
      const P = ex.period, frames = [0, P / 3, (2 * P) / 3].map((time) => ex.render(time));
      const motion = Math.max(diffRatio(frames[0].rgba, frames[1].rgba), diffRatio(frames[1].rgba, frames[2].rgba));
      assert.ok(motion >= 0.004, `almost still: ${(motion * 100).toFixed(2)} % of pixels change`);
      const { colors, top } = legibility(frames[1]);
      const need = Math.min(5, loadEngine().palette(e.palette).n);
      assert.ok(colors >= need, `only ${colors} colours on screen`);
      assert.ok(top <= 0.85, `one colour covers ${(top * 100).toFixed(0)} % of the image (empty framing?)`);
    });
  });
}
