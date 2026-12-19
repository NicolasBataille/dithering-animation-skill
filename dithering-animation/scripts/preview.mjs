#!/usr/bin/env node
// Previews without a browser: poster, GIF and contact sheet of the examples.
// 2D scenes are rendered by the same CPU code as the page; 3D dioramas by an approximate
// software renderer (standard meshes and materials). The HALFTONE, CRT, BRAILLE, BLOCKS
// and ASCII renders are emulated on the CPU (scripts/lib/modes.mjs). The reference is still scripts/capture.mjs,
// in a real browser.
//
//   node scripts/preview.mjs                      every example -> preview/
//   node scripts/preview.mjs examples/01-*.html   a selection
//   options: --out <dir> --frames <n> (check frames, 6) --gif [--fps 10] --no-sheet
//            --view 960x540 --algo bayer8 --mode crt (forced render mode; otherwise the example's own)
//            --modes all   sheet of the six render modes of each example (<example>.modes.png)
//            --times 0.5,2,7.5   sheet of chosen moments (<example>.times.png): to review how it unfolds
//            --points "x,y,z;x,y,z" --at <t>   projects world points to the screen (3D framing)
// Outputs: <example>.png (poster), <example>.gif (whole loop), <example>.times.png (chosen moments),
// sheet[-n].png (16 per sheet).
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
    else if (a.startsWith('--')) throw new Error('Unknown option: ' + a);
    else o.files.push(path.resolve(a));
  }
  if (!o.files.length) {
    const dir = path.join(SKILL_DIR, 'examples');
    o.files = fs.readdirSync(dir).filter((f) => /^\d\d-.*\.html$/.test(f)).sort().map((f) => path.join(dir, f));
  }
  return o;
}

// Whole loop at o.fps frames/s (a jerky GIF would misrepresent the animation), at the poster's
// pixel size; the scale is reduced while the file exceeds GIF_MAX (repositories cap files at 10 MB).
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

// Framing: where do these world points land on screen (0..1, origin top left)?
function project(o) {
  const ex = prepare(o.files[0], { view: o.view || undefined });
  if (ex.kind !== 'diorama') throw new Error('--points only applies to 3D dioramas');
  ex.world.step(o.at);
  const V = new globalThis.THREE.Vector3();
  for (const [x, y, z] of o.points) {
    V.set(x, y, z).project(ex.world.camera);
    const sx = (V.x + 1) / 2, sy = (1 - V.y) / 2, inside = sx >= 0 && sx <= 1 && sy >= 0 && sy <= 1 && V.z < 1;
    process.stdout.write(`(${x}, ${y}, ${z}) -> screen ${sx.toFixed(2)} ${sy.toFixed(2)}${inside ? '' : '  OUT OF FRAME'}\n`);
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
      // Poster at the reference window size, by a whole factor (sharp pixels).
      const k = Math.max(1, Math.floor(Math.min((o.view ? o.view.w : 960) / poster.w, (o.view ? o.view.h : 540) / poster.h)));
      const up = upscale(poster.w, poster.h, poster.rgba, k);
      fs.writeFileSync(path.join(o.out, slug + '.png'), encodePNG(up.w, up.h, up.rgba));
      if (o.gif) fs.writeFileSync(path.join(o.out, slug + '.gif'), loopGIF(ex, mode, o, k));
      if (o.times && o.times.length) {
        const tt = o.times.map((t) => Object.assign(ex.renderAs(mode, t, o.algo), { label: 't = ' + t, sub: '' }));
        const cols = Math.min(3, tt.length);
        const ts = contactSheets(tt, { cell: [640, 360], cols, rows: Math.ceil(tt.length / cols), title: ex.title + ' · chosen moments' })[0];
        fs.writeFileSync(path.join(o.out, slug + '.times.png'), encodePNG(ts.w, ts.h, ts.rgba));
      }
      if (o.modes) {
        const D = loadEngine();
        const LABEL = { dither: 'DITHER', halftone: 'HALFTONE', crt: 'CRT', braille: 'BRAILLE', blocks: 'BLOCKS', ascii: 'ASCII' };
        const mt = D.MODES.map((m) => Object.assign(ex.renderAs(m, ex.still, o.algo), { label: LABEL[m] || m, sub: m === ex.mode ? 'page default' : '' }));
        const ms = contactSheets(mt, { cell: [960, 540], cols: 3, rows: 2, title: ex.title + ' · six render modes (CPU preview)' })[0];
        fs.writeFileSync(path.join(o.out, slug + '.modes.png'), encodePNG(ms.w, ms.h, ms.rgba));
      }
      tiles.push({ w: poster.w, h: poster.h, rgba: poster.rgba, label: ex.title, sub: (ex.kind === 'diorama' ? '3D' : '2D') + (mode !== 'dither' ? ' ' + mode : '') });
      const ok = motion > 0.001;
      if (!ok) failures++;
      report.push({ file: slug, kind: ex.kind, mode, title: ex.title, motion: +motion.toFixed(4), ms: Date.now() - t0, ok });
      process.stdout.write(`${ok ? 'ok   ' : 'STILL'} ${slug}  motion ${(motion * 100).toFixed(1)} %  ${Date.now() - t0} ms\n`);
    } catch (err) {
      failures++;
      report.push({ file: slug, ok: false, error: String(err && err.stack ? err.stack : err) });
      process.stdout.write(`ERROR ${slug}: ${err && err.message ? err.message : err}\n`);
    }
  }
  if (o.sheet && tiles.length) {
    for (const f of fs.readdirSync(o.out)) if (/^sheet(-\d+)?\.png$/.test(f)) fs.unlinkSync(path.join(o.out, f));
    const sheets = contactSheets(tiles, { cell: [960, 540], cols: 4, rows: 4, title: 'CPU previews · dithering-animation' });
    sheets.forEach((s, i) => fs.writeFileSync(path.join(o.out, sheets.length > 1 ? `sheet-${i + 1}.png` : 'sheet.png'), encodePNG(s.w, s.h, s.rgba)));
  }
  fs.writeFileSync(path.join(o.out, 'preview.json'), JSON.stringify(report, null, 2));
  process.stdout.write(`${report.length - failures}/${report.length} examples animated without errors -> ${o.out}\n`);
  process.exitCode = failures ? 1 : 0;
}

main();
