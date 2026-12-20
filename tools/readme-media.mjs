#!/usr/bin/env node
// Rebuilds the README images (animated hero, loops) and the social card (social-preview.png at the root) from the skill's software preview.
// The gallery posters are made by tools/gallery-posters.mjs. Needs ffmpeg and img2webp. Scaling is always by
// a whole factor of the scene's own pixel grid, so the dither pattern is never resampled:
// a 320×180 scene becomes 320×180 or 640×360, never 480×270.
//
//   node tools/readme-media.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
export { thumbSize } from './gallery-posters.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKILL = path.join(ROOT, 'dithering-animation');
const ASSETS = path.join(ROOT, 'assets');

export const LOOPS = ['16-winter-castle', '38-koi-pond', '41-jrpg-battle', '48-gb-platformer', '56-flow-field', '57-polyhedra'];
const HERO_SCENE = '01-aegean-sanctuary';
const LOOP_MIN_WIDTH = 400;
/**
 * The README hero: one whole loop as a lossless animated WebP at 30 fps (about 1.2 MB).
 * The former 50 fps GIF (3.4 MB) was clean frame by frame (tools/motion-stats.mjs), but its
 * delays cannot pace evenly: computed against the screen refresh, one frame in five stays
 * twice as long on a 60 Hz screen, and 40 % of frames do at 120 Hz. A GIF's delays are whole
 * centiseconds, so no GIF rate above 20 fps divides 60 Hz; a WebP's are whole milliseconds,
 * and 33, 33, 34 ms land on every other refresh at 60 Hz (every fourth at 120 Hz). 30 rather
 * than 60 leaves a player that is not locked to the refresh a whole refresh of slack, so it
 * still shows each frame for the same time. maxBytes keeps GitHub showing it.
 */
export const HERO = { fps: 30, maxBytes: 8e6 };
const PALETTE = 'split[a][b];[a]palettegen=max_colors=256:stats_mode=full[p];[b][p]paletteuse=dither=none';

/** Smallest whole multiple of the scene's grid at least minWidth wide. */
export function loopSize(w, h, minWidth = LOOP_MIN_WIDTH) {
  const m = Math.max(1, Math.ceil(minWidth / w));
  return { w: w * m, h: h * m };
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8', ...opts });
  if (r.error) throw new Error(`${cmd}: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} exited with ${r.status}`);
  return r.stdout;
}

function ffmpeg(input, filter, output, extra = []) {
  run('ffmpeg', ['-v', 'error', '-y', '-i', input, '-vf', filter, ...extra, output]);
}

function preview(args, out) {
  run(process.execPath, [path.join(SKILL, 'scripts', 'preview.mjs'), ...args, '--no-sheet', '--out', out], { cwd: SKILL });
}

/** Native grid size of each README loop, read from the preview engine. */
async function gridSizes() {
  const { prepare } = await import(path.join(SKILL, 'scripts', 'lib', 'frames.mjs'));
  const sizes = new Map();
  for (const slug of LOOPS) {
    const ex = prepare(path.join(SKILL, 'examples', slug + '.html'), {});
    const p = ex.renderAs(ex.mode, ex.still);
    sizes.set(slug, { w: p.w, h: p.h });
  }
  return sizes;
}

/**
 * Instants of one whole loop for the hero: period × fps frames, evenly spaced from `still`,
 * so the step after the last frame lands back on the first (no seam). Unlike the gallery
 * there is no cap on the count.
 */
export function heroTimes(period, still, fps) {
  const n = Math.round(period * fps);
  return Array.from({ length: n }, (_, i) => (still + (period * i) / n) % period);
}

/**
 * Whole-millisecond frame delays for n frames at fps: frame i starts at floor(i × 1000 / fps),
 * never after its exact instant, so it lands on the refresh it belongs to (16, 17, 17 at 60 fps;
 * 33, 33, 34 at 30 fps). Only rates that divide 60 Hz pace evenly, and browsers slow delays
 * under 11 ms down to 100 ms, so the rate must be 60, 30, 20, 15… frames per second.
 */
export function heroDelays(fps, n) {
  if (!(fps > 0 && fps <= 60 && Number.isInteger(60 / fps))) throw new Error(`${fps} fps does not divide a 60 Hz refresh`);
  const at = (i) => Math.floor((i * 1000) / fps + 1e-9);
  return Array.from({ length: n }, (_, i) => at(i + 1) - at(i));
}

/**
 * The hero as an animated WebP: the whole loop with the camera held still (only what moves
 * changes, so frames stay small), at ×2 of the scene's grid, at HERO.fps, lossless (a lossy
 * WebP smears the dither). Fails rather than dropping frames if the file outgrows
 * HERO.maxBytes. Returns { fps, frames, bytes }.
 */
function heroLoop({ prepare }, { encodePNG, upscale }, tmp) {
  const ex = prepare(path.join(SKILL, 'examples', HERO_SCENE + '.html'), { fixedCamera: true });
  const out = path.join(ASSETS, 'hero.webp');
  const { fps, maxBytes } = HERO;
  const dir = path.join(tmp, 'hero');
  fs.mkdirSync(dir, { recursive: true });
  const times = heroTimes(ex.period, ex.still, fps);
  const delays = heroDelays(fps, times.length);
  const args = ['-loop', '0', '-lossless', '-m', '4'];
  times.forEach((t, i) => {
    const f = ex.renderAs(ex.mode, t);
    const up = upscale(f.w, f.h, f.rgba, Math.max(1, Math.floor(960 / f.w)));
    const png = path.join(dir, String(i).padStart(4, '0') + '.png');
    fs.writeFileSync(png, encodePNG(up.w, up.h, up.rgba));
    args.push('-d', String(delays[i]), png);
  });
  run('img2webp', [...args, '-o', out], { stdio: ['ignore', 'ignore', 'inherit'] });
  const bytes = fs.statSync(out).size;
  if (bytes > maxBytes) throw new Error(`hero.webp is ${Math.round(bytes / 1024)} KB, over ${Math.round(maxBytes / 1024)} KB`);
  process.stdout.write(`hero.webp  ${fps} fps  ${times.length} frames  ${Math.round(bytes / 1024)} KB\n`);
  return { fps, frames: times.length, bytes };
}

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'readme-media-'));
  try {
    const sizes = await gridSizes();
    heroLoop(await import(path.join(SKILL, 'scripts', 'lib', 'frames.mjs')), await import(path.join(SKILL, 'scripts', 'lib', 'png.mjs')), tmp);
    preview([path.join(SKILL, 'examples', HERO_SCENE + '.html'), '--view', '1280x640'], path.join(tmp, 'social'));
    ffmpeg(path.join(tmp, 'social', HERO_SCENE + '.png'), PALETTE, path.join(ROOT, 'social-preview.png'));

    fs.mkdirSync(path.join(ASSETS, 'loops'), { recursive: true });
    for (const slug of LOOPS) {
      const g = sizes.get(slug), s = loopSize(g.w, g.h);
      preview([path.join(SKILL, 'examples', slug + '.html'), '--gif', '--fps', '10'], path.join(tmp, 'gifs'));
      ffmpeg(path.join(tmp, 'gifs', slug + '.gif'),
        `scale=${s.w}:${s.h}:flags=neighbor,split[a][b];[a]palettegen=max_colors=128:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle`,
        path.join(ASSETS, 'loops', slug + '.gif'), ['-loop', '0']);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(() => process.stdout.write('media -> assets/\n'), (err) => {
    process.stderr.write(`readme-media: ${err.message}\n`);
    process.exitCode = 1;
  });
}
