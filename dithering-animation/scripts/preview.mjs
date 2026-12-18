#!/usr/bin/env node
// Aperçus sans navigateur : affiche, GIF et planche contact des exemples.
// Les scènes 2D sont rendues par le même code CPU que la page ; les dioramas 3D par un rendu
// logiciel approché (maillages et matériaux standard). Les rendus HALFTONE, CRT, BRAILLE, BLOCS
// et ASCII sont émulés sur CPU (scripts/lib/modes.mjs). La référence reste scripts/capture.mjs,
// dans un vrai navigateur.
//
//   node scripts/preview.mjs                      tous les exemples -> preview/
//   node scripts/preview.mjs examples/01-*.html   une sélection
//   options : --out <dossier> --frames <n> (images de contrôle, 6) --gif [--fps 10] --no-sheet
//             --view 960x540 --algo bayer8 --mode crt (rendu forcé ; sinon celui de l'exemple)
//             --modes all   planche des six rendus de chaque exemple (<exemple>.modes.png)
//             --times 0.5,2,7.5   planche des instants choisis (<exemple>.times.png) : relire le déroulé
//             --points "x,y,z;x,y,z" --at <t>   projette des points du monde à l'écran (cadrage 3D)
// Sorties : <exemple>.png (affiche), <exemple>.gif (boucle entière), <exemple>.times.png (instants choisis),
// planche[-n].png (16 par planche).
import fs from 'node:fs';
import path from 'node:path';
import { SKILL_DIR, loadEngine } from './lib/engine.mjs';
import { prepare, sampleTimes, diffRatio } from './lib/frames.mjs';
import { encodePNG, upscale } from './lib/png.mjs';
import { encodeGIF } from './lib/gif.mjs';
import { contactSheets, boxDown } from './lib/sheet.mjs';

function parseArgs(argv) {
  const o = { files: [], out: path.join(SKILL_DIR, 'preview'), frames: 6, gif: false, fps: 10, sheet: true, view: null, algo: null, mode: null, modes: false, points: null, at: 0, times: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out') o.out = path.resolve(argv[++i]);
    else if (a === '--frames') o.frames = Math.max(2, parseInt(argv[++i], 10) || 6);
    else if (a === '--gif') o.gif = true;
    else if (a === '--fps') o.fps = Math.min(30, Math.max(2, parseFloat(argv[++i]) || 10));
    else if (a === '--no-sheet') o.sheet = false;
    else if (a === '--algo') o.algo = argv[++i];
    else if (a === '--mode') o.mode = argv[++i];
    else if (a === '--modes') o.modes = argv[++i] === 'all';
    else if (a === '--points') o.points = argv[++i].split(';').map((p) => p.split(',').map(Number));
    else if (a === '--at') o.at = Number(argv[++i]) || 0;
    else if (a === '--times') o.times = argv[++i].split(',').map(Number).filter(Number.isFinite);
    else if (a === '--view') { const [w, h] = argv[++i].split('x').map(Number); o.view = { w, h }; }
    else if (a.startsWith('--')) throw new Error('Option inconnue : ' + a);
    else o.files.push(path.resolve(a));
  }
  if (!o.files.length) {
    const dir = path.join(SKILL_DIR, 'examples');
    o.files = fs.readdirSync(dir).filter((f) => /^\d\d-.*\.html$/.test(f)).sort().map((f) => path.join(dir, f));
  }
  return o;
}

// Boucle entière à o.fps images/s (un GIF saccadé trahirait l'animation), aux pixels de
// l'affiche ; échelle réduite tant que le fichier dépasse GIF_MAX (dépôts limités à 10 Mo).
const GIF_MAX = 9.5e6;
function loopGIF(ex, mode, o, k) {
  const n = Math.min(360, Math.max(8, Math.round(ex.period * o.fps)));
  const raw = sampleTimes(ex.period, n).map((t) => ex.renderAs(mode, t, o.algo));
  const { w, h } = raw[0];
  let gif = null;
  for (let s = k; s >= 1 && !(gif && gif.length <= GIF_MAX); s--) gif = encodeGIF(w, h, raw.map((f) => f.rgba), { delay: ex.period / n, scale: s });
  if (gif.length <= GIF_MAX) return gif;
  const half = raw.map((f) => boxDown(f.w, f.h, f.rgba, 2));
  return encodeGIF(half[0].w, half[0].h, half.map((f) => f.rgba), { delay: ex.period / n });
}

// Cadrage : où tombent ces points du monde à l'écran (0..1, origine en haut à gauche) ?
function project(o) {
  const ex = prepare(o.files[0], { view: o.view || undefined });
  if (ex.kind !== 'diorama') throw new Error('--points ne sert qu\'aux dioramas 3D');
  ex.world.step(o.at);
  const V = new globalThis.THREE.Vector3();
  for (const [x, y, z] of o.points) {
    V.set(x, y, z).project(ex.world.camera);
    const sx = (V.x + 1) / 2, sy = (1 - V.y) / 2, inside = sx >= 0 && sx <= 1 && sy >= 0 && sy <= 1 && V.z < 1;
    process.stdout.write(`(${x}, ${y}, ${z}) -> écran ${sx.toFixed(2)} ${sy.toFixed(2)}${inside ? '' : '  HORS CHAMP'}\n`);
  }
}

function main() {
  const o = parseArgs(process.argv.slice(2));
  if (o.points) { project(o); return; }
  fs.mkdirSync(o.out, { recursive: true });
  const tiles = [], report = [];
  let failures = 0;
  for (const file of o.files) {
    const slug = path.basename(file, '.html');
    const t0 = Date.now();
    try {
      const ex = prepare(file, { view: o.view || undefined });
      const mode = o.mode || ex.mode;
      const times = sampleTimes(ex.period, o.frames);
      const frames = times.map((t) => ex.renderAs(mode, t, o.algo));
      const poster = ex.renderAs(mode, ex.still, o.algo);
      const moving = frames.slice(1).map((f) => diffRatio(frames[0].rgba, f.rgba));
      const motion = Math.max(...moving);
      // Affiche à la taille de la fenêtre de référence, par un facteur entier (pixels nets).
      const k = Math.max(1, Math.floor(Math.min((o.view ? o.view.w : 960) / poster.w, (o.view ? o.view.h : 540) / poster.h)));
      const up = upscale(poster.w, poster.h, poster.rgba, k);
      fs.writeFileSync(path.join(o.out, slug + '.png'), encodePNG(up.w, up.h, up.rgba));
      if (o.gif) fs.writeFileSync(path.join(o.out, slug + '.gif'), loopGIF(ex, mode, o, k));
      if (o.times && o.times.length) {
        const tt = o.times.map((t) => Object.assign(ex.renderAs(mode, t, o.algo), { label: 't = ' + t, sub: '' }));
        const cols = Math.min(3, tt.length);
        const ts = contactSheets(tt, { cell: [640, 360], cols, rows: Math.ceil(tt.length / cols), title: ex.title + ' · instants choisis' })[0];
        fs.writeFileSync(path.join(o.out, slug + '.times.png'), encodePNG(ts.w, ts.h, ts.rgba));
      }
      if (o.modes) {
        const D = loadEngine();
        const LABEL = { dither: 'DITHER', halftone: 'HALFTONE', crt: 'CRT', braille: 'BRAILLE', blocks: 'BLOCS', ascii: 'ASCII' };
        const mt = D.MODES.map((m) => Object.assign(ex.renderAs(m, ex.still, o.algo), { label: LABEL[m] || m, sub: m === ex.mode ? 'rendu de la page' : '' }));
        const ms = contactSheets(mt, { cell: [960, 540], cols: 3, rows: 2, title: ex.title + ' · six rendus (aperçu CPU)' })[0];
        fs.writeFileSync(path.join(o.out, slug + '.modes.png'), encodePNG(ms.w, ms.h, ms.rgba));
      }
      tiles.push({ w: poster.w, h: poster.h, rgba: poster.rgba, label: ex.title, sub: (ex.kind === 'diorama' ? '3D' : '2D') + (mode !== 'dither' ? ' ' + mode : '') });
      const ok = motion > 0.001;
      if (!ok) failures++;
      report.push({ file: slug, kind: ex.kind, mode, title: ex.title, motion: +motion.toFixed(4), ms: Date.now() - t0, ok });
      process.stdout.write(`${ok ? 'ok  ' : 'FIXE'} ${slug}  mouvement ${(motion * 100).toFixed(1)} %  ${Date.now() - t0} ms\n`);
    } catch (err) {
      failures++;
      report.push({ file: slug, ok: false, error: String(err && err.stack ? err.stack : err) });
      process.stdout.write(`ERREUR ${slug} : ${err && err.message ? err.message : err}\n`);
    }
  }
  if (o.sheet && tiles.length) {
    for (const f of fs.readdirSync(o.out)) if (/^planche(-\d+)?\.png$/.test(f)) fs.unlinkSync(path.join(o.out, f));
    const sheets = contactSheets(tiles, { cell: [960, 540], cols: 4, rows: 4, title: 'Aperçus CPU · dithering-animation' });
    sheets.forEach((s, i) => fs.writeFileSync(path.join(o.out, sheets.length > 1 ? `planche-${i + 1}.png` : 'planche.png'), encodePNG(s.w, s.h, s.rgba)));
  }
  fs.writeFileSync(path.join(o.out, 'preview.json'), JSON.stringify(report, null, 2));
  process.stdout.write(`${report.length - failures}/${report.length} exemples animés sans erreur -> ${o.out}\n`);
  process.exitCode = failures ? 1 : 0;
}

main();
