#!/usr/bin/env node
// Gallery posters for the demo site: the still frame shown under each card (docs/captures/<id>.png),
// at the scene's `still` instant, with the automatic camera held still. The cards play the
// example page itself on top of it (see dithering-animation/index.html); the poster is what shows
// with reduced motion, before the scene has drawn, or if it cannot start. Needs ffmpeg.
//
//   node tools/gallery-posters.mjs                  every example
//   node tools/gallery-posters.mjs 38-bassin-koi    a selection (ids or file names)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKILL = path.join(ROOT, 'dithering-animation');
export const CAPTURES = path.join(ROOT, 'docs', 'captures');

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

/** Renders one example's poster into `out`. Returns { id, bytes }. */
export function buildPoster(L, file, out = CAPTURES) {
  const id = path.basename(file, '.html');
  const ex = L.prepare(file, { fixedCamera: true });
  const first = ex.renderAs(ex.mode, ex.still);
  const k = Math.max(1, Math.floor(Math.min(960 / first.w, 540 / first.h)));
  const f = scaleFrame(L, first, thumbSize(first.w, first.h, k));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'poster-'));
  try {
    const raw = path.join(tmp, 'frame.png');
    fs.writeFileSync(raw, L.encodePNG(f.w, f.h, f.rgba));
    fs.mkdirSync(out, { recursive: true });
    const png = path.join(out, id + '.png');
    run('ffmpeg', ['-v', 'error', '-y', '-i', raw, '-vf', PALETTE, png]);
    return { id, bytes: fs.statSync(png).size };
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
    const r = buildPoster(L, f);
    total += r.bytes;
    process.stdout.write(`${r.id}  ${kb(r.bytes)}\n`);
  }
  process.stdout.write(`${files.length} posters, ${kb(total)}; docs/captures ${kb(dirBytes(CAPTURES))}, docs/ ${kb(dirBytes(path.join(ROOT, 'docs')))}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    process.stderr.write(`gallery-posters: ${err.message}\n`);
    process.exitCode = 1;
  });
}
