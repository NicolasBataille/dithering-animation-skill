#!/usr/bin/env node
// Rebuilds the README images (animated hero, social card, loops) from the skill's software preview.
// The gallery previews are made by tools/gallery-loops.mjs. Needs ffmpeg. Scaling is always by
// a whole factor of the scene's own pixel grid, so the dither pattern is never resampled:
// a 320×180 scene becomes 320×180 or 640×360, never 480×270.
//
//   node tools/readme-media.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loopTimes } from './gallery-loops.mjs';
export { thumbSize } from './gallery-loops.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKILL = path.join(ROOT, 'dithering-animation');
const ASSETS = path.join(ROOT, 'assets');

export const LOOPS = ['16-chateau-hiver', '38-bassin-koi', '41-combat-jrpg', '48-gb-plateforme', '56-champ-de-flux', '57-polyedres'];
const HERO = '01-sanctuaire-egeen';
const LOOP_MIN_WIDTH = 400;
/** The README hero: one whole loop as a GIF, under GitHub-friendly weight. */
export const HERO_GIF = { maxBytes: 1.9e6, fpsLadder: [6, 4, 3, 2] };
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
 * The hero as an animated GIF: the whole loop with the camera held still (only what moves
 * changes, so GIF frame differences stay small), at ×2 of the scene's grid. The frame rate
 * steps down until the file fits HERO_GIF.maxBytes. Returns { fps, bytes }.
 */
function heroLoop({ prepare }, { encodePNG, upscale }, tmp) {
  const ex = prepare(path.join(SKILL, 'examples', HERO + '.html'), { fixedCamera: true });
  const out = path.join(ASSETS, 'hero.gif');
  for (const fps of HERO_GIF.fpsLadder) {
    const dir = path.join(tmp, 'hero-' + fps);
    fs.mkdirSync(dir, { recursive: true });
    loopTimes(ex.period, ex.still, fps).forEach((t, i) => {
      const f = ex.renderAs(ex.mode, t);
      const up = upscale(f.w, f.h, f.rgba, Math.max(1, Math.floor(960 / f.w)));
      fs.writeFileSync(path.join(dir, String(i).padStart(4, '0') + '.png'), encodePNG(up.w, up.h, up.rgba));
    });
    run('ffmpeg', ['-v', 'error', '-y', '-framerate', String(fps), '-i', path.join(dir, '%04d.png'),
      '-vf', 'split[a][b];[a]palettegen=max_colors=64:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle',
      '-loop', '0', out]);
    const bytes = fs.statSync(out).size;
    if (bytes <= HERO_GIF.maxBytes || fps === HERO_GIF.fpsLadder.at(-1)) {
      process.stdout.write(`hero.gif  ${fps} fps  ${Math.round(bytes / 1024)} KB\n`);
      return { fps, bytes };
    }
  }
  return null;
}

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'readme-media-'));
  try {
    const sizes = await gridSizes();
    heroLoop(await import(path.join(SKILL, 'scripts', 'lib', 'frames.mjs')), await import(path.join(SKILL, 'scripts', 'lib', 'png.mjs')), tmp);
    preview([path.join(SKILL, 'examples', HERO + '.html'), '--view', '1280x640'], path.join(tmp, 'social'));
    ffmpeg(path.join(tmp, 'social', HERO + '.png'), PALETTE, path.join(ASSETS, 'social.png'));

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
