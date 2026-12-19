// Images d'un exemple sans navigateur : scènes 2D exactes (même code CPU que la page),
// dioramas 3D par le rendu logiciel d'aperçu (approximation du rendu WebGL).
import path from 'node:path';
import { loadEngine, loadExample } from './engine.mjs';
import { softRender, tiltShift, gradeToSrgb } from './softrender.mjs';
import { emulateMode, downsampleLinear } from './modes.mjs';

/** Fenêtre de référence des aperçus (CSS px, dpr 1). */
export const VIEW = { w: 960, h: 540 };

/**
 * Prépare un exemple pour le rendu d'images.
 * @param {string} file chemin du .html
 * @param {{view?: {w:number,h:number}, ss?: number}} [o]
 */
export function prepare(file, o = {}) {
  const D = loadEngine();
  const list = loadExample(file);
  if (!list.length) throw new Error(path.basename(file) + ' : aucune scène déclarée (Dither.diorama ou Dither.pixels)');
  const { kind } = list[0];
  // fixedCamera: hold the automatic camera still (no sweep, push or bob), so that only what
  // moves in the scene changes from frame to frame. Used for the gallery's animated previews.
  const spec = o.fixedCamera && list[0].spec.camera !== false
    ? Object.assign({}, list[0].spec, { camera: Object.assign({}, list[0].spec.camera, { sweep: 0, push: 0, bob: 0 }) })
    : list[0].spec;
  const view = o.view || VIEW;
  const period = spec.period > 0 ? spec.period : 12;
  const still = spec.still != null ? spec.still : period * 0.3;
  const pal = D.palette(spec.palette || 'mediterranean');
  const base = { file, kind, spec, title: spec.title || path.basename(file, '.html'), period, still, mode: spec.mode || 'dither', palette: pal.name };
  if (kind === 'diorama') {
    const ps = spec.pixelSize || 2;
    const w = Math.floor(view.w / ps), h = Math.floor(view.h / ps);
    const world = D.headless.world(spec, w / h);
    const tilt = spec.tilt === false ? null : Object.assign({ focus: 0.5, band: 0.14, falloff: 0.24, blur: 9 }, spec.tilt || {});
    const grade = Object.assign({}, spec.grade || {});
    return Object.assign(base, {
      w, h, world,
      /** Rendu dans un mode donné (DITHER exact au rendu logiciel près ; les autres émulés). */
      renderAs(mode, t, algo) {
        if (!mode || mode === 'dither') return this.render(t, algo);
        const L = D.layoutFor(mode, view.w, view.h, 1, spec);
        world.step(t);
        const r = softRender(globalThis.THREE, world.scene, world.camera, L.srcW, L.srcH, { ss: o.ss || 2 });
        const lin = tilt ? tiltShift(r.rgb, L.srcW, L.srcH, Object.assign({}, tilt, { blurSrc: tilt.blur / Math.max(0.5, L.cssW / L.srcW) })) : r.rgb;
        return emulateMode(mode, { lin, L, palette: spec.palette || 'mediterranean', algo: algo || spec.dither, grade, softClip: true, penalty: spec.penalty, t });
      },
      render(t, algo) {
        world.step(t);
        const r = softRender(globalThis.THREE, world.scene, world.camera, w, h, { ss: o.ss || 2 });
        const lin = tilt ? tiltShift(r.rgb, w, h, Object.assign({}, tilt, { blurSrc: tilt.blur / ps })) : r.rgb;
        const srgb = gradeToSrgb(lin, grade);
        const a = algo || spec.dither || 'bayer8';
        const rgba = D.ditherBuffer(srgb, w, h, pal, a === 'floyd' || a === 'atkinson' || a === 'none' || a.startsWith('bayer') || a === 'blue' ? a : 'bayer8', null, { strength: grade.strength, penalty: spec.penalty });
        return { w, h, rgba };
      },
    });
  }
  const ps = spec.pixelSize || 3;
  const size = Array.isArray(spec.size) ? spec.size : [Math.round(view.w / ps), Math.round(view.h / ps)];
  const px = D.headless.pixels(spec, size);
  return Object.assign(base, {
    w: size[0], h: size[1],
    render(t, algo) { const r = px.render(t, algo); return { w: r.w, h: r.h, rgba: r.rgba }; },
    renderAs(mode, t, algo) {
      const d = this.render(t, algo);
      if (!mode || mode === 'dither') return d;
      // La page ajuste l'image fixe à la fenêtre (même rapport), puis applique le rendu.
      const ar = size[0] / size[1];
      let cw = view.w, ch = view.w / ar;
      if (ch > view.h) { ch = view.h; cw = ch * ar; }
      const L = D.layoutFor(mode, cw, ch, 1, spec);
      const common = { L, palette: spec.palette || 'mediterranean', algo: algo || spec.dither, grade: spec.grade || {}, softClip: false, penalty: spec.penalty, t };
      if (mode === 'crt') return emulateMode('crt', Object.assign(common, { dithered: d.rgba, dw: d.w, dh: d.h }));
      return emulateMode(mode, Object.assign(common, { lin: downsampleLinear(px.g.buf, px.g.w, px.g.h, L.srcW, L.srcH) }));
    },
  });
}

/** Instants d'échantillonnage réguliers sur une période (boucle : t = période exclu). */
export function sampleTimes(period, n) {
  return Array.from({ length: n }, (_, i) => (period * i) / n);
}

/** Proportion de pixels qui diffèrent entre deux images RGBA. */
export function diffRatio(a, b) {
  if (a.length !== b.length) return 1;
  let d = 0;
  for (let i = 0; i < a.length; i += 4) if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) d++;
  return d / (a.length / 4);
}
