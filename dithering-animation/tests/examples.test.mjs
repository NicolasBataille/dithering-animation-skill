// Contrôle de chaque exemple du catalogue, sans navigateur :
// fichier présent et conforme au catalogue, aucune ressource externe, scène construite sans
// erreur, animation pure (fonction de t), boucle sans raccord, mouvement visible, image lisible.
// Filtrer : DK_ONLY=02,03-kowloon node --test tests/examples.test.mjs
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

/** Lint du fichier : rien d'externe, rien de non déterministe. */
function lint(html) {
  const errs = [];
  if (/https?:\/\//i.test(html)) errs.push('URL externe (http/https)');
  if (/@import|@font-face|url\(\s*['"]?(?!data:)/i.test(html)) errs.push('ressource CSS externe (@import, @font-face, url())');
  for (const m of html.matchAll(/<script[^>]*\bsrc="([^"]+)"/g)) {
    if (!/^\.\.\/engine\/(vendor\/three\.min|dither|scene-kit)\.js$/.test(m[1])) errs.push('script hors moteur : ' + m[1]);
  }
  const code = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n');
  for (const bad of ['Math.random', 'Date.now', 'performance.now', 'new Date', 'setInterval', 'setTimeout', 'requestAnimationFrame']) {
    if (code.includes(bad)) errs.push(`${bad} interdit (tout se calcule depuis t ; tirages avec k.rng dans build/setup)`);
  }
  if (!/<html lang="fr">/.test(html)) errs.push('<html lang="fr"> manquant');
  if (!/<title>[^<]{3,}<\/title>/.test(html)) errs.push('<title> manquant');
  if (!/name="viewport"/.test(html)) errs.push('meta viewport manquant');
  return errs;
}

/** État numérique d'une scène 3D, objet par objet (matrices, lumières, matériaux, instances, sommets). */
function sceneState(world) {
  const objs = [];
  world.scene.updateMatrixWorld(true);
  world.camera.updateMatrixWorld(true);
  objs.push({ name: 'caméra', v: Array.from(world.camera.matrixWorld.elements) });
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
/** Visible à l'écran : objet et parents visibles, opacité et échelle non nulles. */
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

/** Raccord : le saut P-dt -> 0 de chaque objet reste comparable aux pas voisins. */
function seamGlitches(at, P) {
  const dt = P / 600;
  const s = [at(P - 2 * dt), at(P - dt), at(0), at(dt)];
  if (!s.every((x) => sameStructure(x, s[0]))) return ['la structure de la scène change avec t (ajouts/retraits dans update ?)'];
  const bad = [];
  s[0].forEach((o, i) => {
    if (!s[1][i].seen && !s[2][i].seen) return; // particule recyclée hors de vue : pas de raccord visible
    const prev = l1(s[0][i].v, s[1][i].v), jump = l1(s[1][i].v, s[2][i].v), next = l1(s[2][i].v, s[3][i].v);
    const tol = 1e-5 + 1e-7 * o.v.length;
    if (jump > 4 * Math.max(prev, next) + tol) bad.push(`${o.name} saute de ${jump.toFixed(4)} au raccord (pas voisins ${Math.max(prev, next).toFixed(4)})`);
  });
  return bad;
}

/** Pureté : revenir à un instant redonne exactement le même état. */
function impure(at, P) {
  const a = at(P * 0.37), _ = [at(P * 0.81), at(P * 0.12)], b = at(P * 0.37);
  void _;
  if (!sameStructure(a, b)) return ['la structure de la scène change avec t'];
  return a.filter((o, i) => l1(o.v, b[i].v) > 1e-6).map((o) => `${o.name} dépend de l'historique (état accumulé ou hasard dans update)`);
}

/** Image lisible : assez de couleurs, pas d'aplat dominant. */
function legibility(img) {
  const counts = new Map();
  for (let i = 0; i < img.rgba.length; i += 4) {
    const k = (img.rgba[i] << 16) | (img.rgba[i + 1] << 8) | img.rgba[i + 2];
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  const n = img.rgba.length / 4, top = Math.max(...counts.values()) / n;
  return { colors: counts.size, top };
}

test('le catalogue a au moins 50 exemples dont 30 dioramas, identifiants uniques', () => {
  assert.ok(CATALOG.length >= 50, `${CATALOG.length} exemples`);
  assert.ok(CATALOG.filter((e) => e.category === 'diorama').length >= 30);
  assert.equal(new Set(CATALOG.map((e) => e.id)).size, CATALOG.length);
});

for (const e of selected) {
  test(`${e.id} : ${e.title}`, async (t) => {
    const file = path.join(EXAMPLES, e.file);
    assert.ok(fs.existsSync(file), `fichier absent : examples/${e.file}`);
    const html = fs.readFileSync(file, 'utf8');

    await t.test('lint : autonome et déterministe', () => {
      const errs = lint(html);
      assert.deepEqual(errs, []);
    });

    const ex = prepare(file);
    await t.test('conforme au catalogue', () => {
      assert.equal(ex.kind === 'diorama' ? 'diorama' : 'scene', e.kind, 'type de scène');
      assert.equal(ex.palette, e.palette, 'palette');
      assert.equal(ex.mode, e.mode, 'rendu par défaut');
      assert.ok(ex.spec.title, 'titre affiché (spec.title)');
    });

    await t.test('animation pure et boucle sans raccord', () => {
      const P = ex.period;
      if (ex.kind === 'diorama') {
        const at = (time) => { ex.world.step(time); return sceneState(ex.world); };
        const s0 = at(0);
        assert.ok(finite(s0), 'valeurs non finies (NaN) dans la scène');
        assert.deepEqual(impure(at, P), []);
        assert.deepEqual(seamGlitches(at, P), []);
      } else {
        const img = (time) => ex.render(time).rgba;
        const a = img(P * 0.37); img(P * 0.81); const b = img(P * 0.37);
        assert.equal(diffRatio(a, b), 0, 'draw dépend de l\'historique : redessiner toute l\'image depuis t');
        const dt = P / 600;
        const prev = diffRatio(img(P - 2 * dt), img(P - dt)), jump = diffRatio(img(P - dt), img(0)), next = diffRatio(img(0), img(dt));
        assert.ok(jump <= 4 * Math.max(prev, next) + 0.004, `saut au raccord : ${(jump * 100).toFixed(2)} % des pixels (pas voisins ${(Math.max(prev, next) * 100).toFixed(2)} %)`);
      }
    });

    await t.test('mouvement visible et image lisible', () => {
      const P = ex.period, frames = [0, P / 3, (2 * P) / 3].map((time) => ex.render(time));
      const motion = Math.max(diffRatio(frames[0].rgba, frames[1].rgba), diffRatio(frames[1].rgba, frames[2].rgba));
      assert.ok(motion >= 0.004, `presque immobile : ${(motion * 100).toFixed(2)} % de pixels changent`);
      const { colors, top } = legibility(frames[1]);
      const need = Math.min(5, loadEngine().palette(e.palette).n);
      assert.ok(colors >= need, `seulement ${colors} couleurs à l'écran`);
      assert.ok(top <= 0.85, `une couleur couvre ${(top * 100).toFixed(0)} % de l'image (cadrage vide ?)`);
    });
  });
}
