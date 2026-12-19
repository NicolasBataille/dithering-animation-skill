#!/usr/bin/env node
// Gallery previews for the demo site: for each example, one whole loop as an animated WebP
// (docs/captures/<id>.webp) and its first frame as the still poster (docs/captures/<id>.png).
// Frames come from the skill's software preview with the automatic camera held still, so that
// only what moves in the scene changes between frames and lossless WebP stays small.
// The loop starts at the scene's `still` instant: the poster is the loop's first frame.
// Needs ffmpeg and img2webp (libwebp).
//
//   node tools/gallery-loops.mjs                  every example
//   node tools/gallery-loops.mjs 38-bassin-koi    a selection (ids or file names)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKILL = path.join(ROOT, 'dithering-animation');
export const CAPTURES = path.join(ROOT, 'docs', 'captures');

export const LOOP = { fps: 6, minFrames: 12, maxFrames: 180, maxBytes: 400e3 };

/**
 * Encodings tried in order until one fits LOOP.maxBytes (the last one is kept regardless).
 * Lossy WebP smears a dither and ends up larger than lossless, so pixel scenes stay lossless
 * and drop frames instead (6, 3, then 2 frames per second); filtered renders (CRT, halftone,
 * braille, ASCII) are lossy from the start.
 */
export const LADDER = [{ q: null, step: 1 }, { q: null, step: 2 }, { q: null, step: 3 }];
export const LADDER_FILTERED = [{ q: 70, step: 1 }, { q: 60, step: 2 }, { q: 50, step: 3 }];
const THUMB = { w: 480, h: 270 };
const PALETTE = 'split[a][b];[a]palettegen=max_colors=256:stats_mode=full[p];[b][p]paletteuse=dither=none';

/**
 * Size of the preview for a scene whose own pixel grid is w×h.
 * Pixel scenes get the largest whole multiple that fits the box (at least ×1);
 * full-resolution renders (CRT, halftone, braille, ASCII: one scene pixel per screen pixel
 * in the poster) are averaged down to the box by a whole factor instead.
 */
export function thumbSize(w, h, posterScale, box = THUMB) {
  if (posterScale === 1) {
    const s = Math.min(box.w / w, box.h / h, 1);
    return { w: Math.round(w * s / 2) * 2, h: Math.round(h * s / 2) * 2, filter: 'area' };
  }
  const m = Math.max(1, Math.floor(Math.min(box.w / w, box.h / h)));
  return { w: w * m, h: h * m, filter: 'neighbor' };
}

/** Instants of one whole loop at `fps`, starting at `still` and wrapping at `period`. */
export function loopTimes(period, still, fps = LOOP.fps) {
  const n = Math.min(LOOP.maxFrames, Math.max(LOOP.minFrames, Math.round(period * fps)));
  return Array.from({ length: n }, (_, i) => (still + (period * i) / n) % period);
}

function run(cmd, args) {
  const r = spawnSync(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
  if (r.error) throw new Error(`${cmd}: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`${cmd} exited with ${r.status}: ${(r.stderr || '').trim().split('\n').pop()}`);
  return r.stdout;
}

async function libs() {
  const lib = (f) => import(path.join(SKILL, 'scripts', 'lib', f));
  const [{ prepare }, { encodePNG, upscale }, { boxDown }] = await Promise.all([lib('frames.mjs'), lib('png.mjs'), lib('sheet.mjs')]);
  return { prepare, encodePNG, upscale, boxDown };
}

/** Scales a rendered frame to the preview size, by a whole factor either way. */
function scaleFrame(L, f, t) {
  if (t.filter === 'neighbor') return t.w === f.w ? f : L.upscale(f.w, f.h, f.rgba, t.w / f.w);
  const d = f.w / t.w;
  if (!Number.isInteger(d) || f.h / d !== t.h) throw new Error(`cannot reduce ${f.w}×${f.h} to ${t.w}×${t.h} by a whole factor`);
  return d === 1 ? f : L.boxDown(f.w, f.h, f.rgba, d);
}

function encodeWebP(dir, n, delayMs, out, { q, step }) {
  const frames = Array.from({ length: Math.ceil(n / step) }, (_, i) => path.join(dir, String(i * step).padStart(4, '0') + '.png'));
  const mode = q == null ? ['-lossless'] : ['-lossy', '-q', String(q)];
  run('img2webp', ['-loop', '0', '-m', '6', ...mode, '-d', String(delayMs * step), ...frames, '-o', out]);
  return fs.statSync(out).size;
}

/** Renders one example's loop and poster into `out`. Returns { id, frames, bytes, encoding }. */
export function buildLoop(L, file, out = CAPTURES) {
  const id = path.basename(file, '.html');
  const ex = L.prepare(file, { fixedCamera: true });
  const first = ex.renderAs(ex.mode, ex.still);
  const k = Math.max(1, Math.floor(Math.min(960 / first.w, 540 / first.h)));
  const size = thumbSize(first.w, first.h, k);
  const times = loopTimes(ex.period, ex.still);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'loop-'));
  try {
    times.forEach((t, i) => {
      const f = scaleFrame(L, i === 0 ? first : ex.renderAs(ex.mode, t), size);
      fs.writeFileSync(path.join(tmp, String(i).padStart(4, '0') + '.png'), L.encodePNG(f.w, f.h, f.rgba));
    });
    fs.mkdirSync(out, { recursive: true });
    run('ffmpeg', ['-v', 'error', '-y', '-i', path.join(tmp, '0000.png'), '-vf', PALETTE, path.join(out, id + '.png')]);
    const webp = path.join(out, id + '.webp');
    const delay = Math.round((1000 * ex.period) / times.length);
    // Ordered dither keeps still pixels still, so lossless usually fits; filtered renders
    // (CRT, halftone, braille, ASCII) skip it, and busy scenes step down the ladder.
    const ladder = size.filter === 'area' ? LADDER_FILTERED : LADDER;
    let bytes = 0, used = ladder[0];
    for (const enc of ladder) {
      used = enc;
      bytes = encodeWebP(tmp, times.length, delay, webp, enc);
      if (bytes <= LOOP.maxBytes) break;
    }
    return { id, frames: Math.ceil(times.length / used.step), bytes, encoding: (used.q == null ? 'lossless' : `q${used.q}`) + (used.step > 1 ? ` 1/${used.step} rate` : '') };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** Total size in bytes of every file under dir. */
export function dirBytes(dir) {
  let sum = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    sum += e.isDirectory() ? dirBytes(p) : fs.statSync(p).size;
  }
  return sum;
}

const kb = (b) => Math.round(b / 1024) + ' KB';

async function main() {
  const L = await libs();
  const dir = path.join(SKILL, 'examples');
  const want = process.argv.slice(2).map((a) => path.basename(a, '.html'));
  const files = fs.readdirSync(dir).filter((n) => /^\d\d-.+\.html$/.test(n)).sort()
    .filter((n) => !want.length || want.includes(n.slice(0, -5))).map((n) => path.join(dir, n));
  if (!files.length) throw new Error('no example matches ' + want.join(' '));
  let total = 0;
  for (const f of files) {
    const r = buildLoop(L, f);
    total += r.bytes;
    process.stdout.write(`${r.id}  ${r.frames} frames  ${kb(r.bytes)}  ${r.encoding}\n`);
  }
  process.stdout.write(`${files.length} loops, ${kb(total)}; docs/captures ${kb(dirBytes(CAPTURES))}, docs/ ${kb(dirBytes(path.join(ROOT, 'docs')))}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    process.stderr.write(`gallery-loops: ${err.message}\n`);
    process.exitCode = 1;
  });
}
