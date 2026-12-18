#!/usr/bin/env node
// Rebuilds the README images and the gallery thumbnails from the skill's software preview.
// Needs ffmpeg. Scaling is always by a whole factor of the scene's own pixel grid, so the
// dither pattern is never resampled: a 320×180 scene becomes 320×180 or 640×360, never 480×270.
//
//   node tools/readme-media.mjs             thumbnails, hero, social card, loops
//   node tools/readme-media.mjs --thumbs    thumbnails only
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKILL = path.join(ROOT, 'dithering-animation');
const ASSETS = path.join(ROOT, 'assets');

export const LOOPS = ['16-chateau-hiver', '38-bassin-koi', '41-combat-jrpg', '48-gb-plateforme', '56-champ-de-flux', '57-polyedres'];
const HERO = '01-sanctuaire-egeen';
const THUMB = { w: 480, h: 270 };
const LOOP_MIN_WIDTH = 400;
const PALETTE = 'split[a][b];[a]palettegen=max_colors=256:stats_mode=full[p];[b][p]paletteuse=dither=none';

/**
 * Size of the thumbnail for a scene whose own pixel grid is w×h.
 * Pixel scenes get the largest whole multiple that fits the box (at least ×1);
 * full-resolution renders (CRT, halftone, braille, ASCII: one scene pixel per screen pixel
 * in the poster) are filtered down to the box width instead.
 */
export function thumbSize(w, h, posterScale, box = THUMB) {
  if (posterScale === 1) {
    const s = Math.min(box.w / w, box.h / h, 1);
    return { w: Math.round(w * s / 2) * 2, h: Math.round(h * s / 2) * 2, filter: 'area' };
  }
  const m = Math.max(1, Math.floor(Math.min(box.w / w, box.h / h)));
  return { w: w * m, h: h * m, filter: 'neighbor' };
}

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

/** Native grid size and poster scale of every example, read from the preview engine. */
async function gridSizes() {
  const { prepare } = await import(path.join(SKILL, 'scripts', 'lib', 'frames.mjs'));
  const sizes = new Map();
  for (const f of fs.readdirSync(path.join(SKILL, 'examples')).filter((n) => /^\d\d-.+\.html$/.test(n)).sort()) {
    const ex = prepare(path.join(SKILL, 'examples', f), {});
    const p = ex.renderAs(ex.mode, ex.still);
    const k = Math.max(1, Math.floor(Math.min(960 / p.w, 540 / p.h)));
    sizes.set(f.slice(0, -5), { w: p.w, h: p.h, k });
  }
  return sizes;
}

async function main() {
  const thumbsOnly = process.argv.includes('--thumbs');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'readme-media-'));
  try {
    const sizes = await gridSizes();
    preview([], path.join(tmp, 'posters'));
    const THUMBS = path.join(ROOT, 'docs', 'captures');
    fs.mkdirSync(THUMBS, { recursive: true });
    for (const [slug, g] of sizes) {
      const t = thumbSize(g.w, g.h, g.k);
      ffmpeg(path.join(tmp, 'posters', slug + '.png'), `scale=${t.w}:${t.h}:flags=${t.filter},${PALETTE}`, path.join(THUMBS, slug + '.png'));
    }
    if (thumbsOnly) return;

    ffmpeg(path.join(tmp, 'posters', HERO + '.png'), PALETTE, path.join(ASSETS, 'hero.png'));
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
