#!/usr/bin/env node
// Measures how smooth an animated GIF or WebP really is, frame by frame (needs ffmpeg/ffprobe):
// how many frames actually differ, held frames ("plateaus": the same image shown several times
// in a row), how far things move from one frame to the next, and dither flicker (pixels that
// change and change straight back).
//
//   node tools/motion-stats.mjs assets/hero.webp assets/loops/38-bassin-koi.gif
//   node tools/motion-stats.mjs --grid 2 assets/hero.webp    analyse at 1/2 size (the scene's own grid)
//   node tools/motion-stats.mjs --json …                       one JSON object per file
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BLOCK = 8;          // block size for motion search, in analysed pixels
const RADIUS = 8;         // per-step motion is capped here (a jump, not a glide)
const MIN_CONTRAST = 1;   // mean squared gradient below which a block has no trackable motion

/** Frame durations in ms, as stored in the file. */
export function frameDurations(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'frame=duration_time,pkt_duration_time', '-of', 'csv=p=0', file], { encoding: 'utf8', maxBuffer: 64e6 });
  if (r.status !== 0) throw new Error(`ffprobe ${file}: ${(r.stderr || '').trim()}`);
  return r.stdout.trim().split('\n').map((l) => {
    const v = l.split(',').map(Number).find((x) => Number.isFinite(x) && x > 0);
    return v ? Math.round(v * 1000) : 0;
  });
}

function size(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file], { encoding: 'utf8' });
  const [w, h] = r.stdout.trim().split(',').map(Number);
  if (!w || !h) throw new Error(`cannot read the size of ${file}`);
  return { w, h };
}

/** Luma (0-255) of an rgb24 buffer. */
export function luma(rgb, n) {
  const y = new Uint8Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 3) y[i] = (rgb[j] * 77 + rgb[j + 1] * 150 + rgb[j + 2] * 29) >> 8;
  return y;
}

/**
 * Box blur of a luma image over `r`×`r` pixels (an integral image). Blurring over the dither
 * matrix's period turns the pattern back into flat tone, so block matching follows what moves
 * instead of locking onto the pattern's repeats (a Bayer 8×8 shifted by 4 or 8 px matches itself).
 */
export function boxBlur(y, w, h, r = BLOCK) {
  const I = new Float64Array((w + 1) * (h + 1));
  for (let j = 0; j < h; j++) {
    let row = 0;
    for (let i = 0; i < w; i++) { row += y[j * w + i]; I[(j + 1) * (w + 1) + i + 1] = I[j * (w + 1) + i + 1] + row; }
  }
  const out = new Float32Array(w * h), a = r >> 1;
  for (let j = 0; j < h; j++) {
    const y0 = Math.max(0, j - a), y1 = Math.min(h, j - a + r);
    for (let i = 0; i < w; i++) {
      const x0 = Math.max(0, i - a), x1 = Math.min(w, i - a + r);
      const s = I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0];
      out[j * w + i] = s / ((x1 - x0) * (y1 - y0));
    }
  }
  return out;
}

/** Share of pixels that differ between two rgb24 buffers. */
export function changedShare(a, b) {
  let d = 0;
  for (let i = 0; i < a.length; i += 3) if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) d++;
  return d / (a.length / 3);
}

/** Share of the pixels changed from a to b that go straight back to their a colour in c. */
export function flickerShare(a, b, c) {
  let changed = 0, back = 0;
  for (let i = 0; i < a.length; i += 3) {
    if (a[i] === b[i] && a[i + 1] === b[i + 1] && a[i + 2] === b[i + 2]) continue;
    changed++;
    if (a[i] === c[i] && a[i + 1] === c[i + 1] && a[i + 2] === c[i + 2]) back++;
  }
  return changed ? back / changed : 0;
}

/**
 * Sub-pixel motion between two blurred luma frames (Lucas–Kanade per block): for each textured
 * block that changed, the shift d that best explains cur(x) ≈ prev(x − d) to first order.
 * Valid for small steps (a few pixels at most), which is what a smooth animation has; a large
 * jump shows up as a capped, noisy value. Returns the moved distance of every tracked block.
 */
export function blockMotion(prev, cur, w, h) {
  const moves = [];
  for (let by = 1; by + BLOCK < h; by += BLOCK) {
    for (let bx = 1; bx + BLOCK < w; bx += BLOCK) {
      let xx = 0, xy = 0, yy = 0, xt = 0, yt = 0, tt = 0;
      for (let y = by; y < by + BLOCK; y++) {
        for (let x = bx; x < bx + BLOCK; x++) {
          const i = y * w + x;
          const gx = (prev[i + 1] - prev[i - 1] + cur[i + 1] - cur[i - 1]) / 4;
          const gy = (prev[i + w] - prev[i - w] + cur[i + w] - cur[i - w]) / 4;
          const gt = cur[i] - prev[i];
          xx += gx * gx; xy += gx * gy; yy += gy * gy; xt += gx * gt; yt += gy * gt; tt += gt * gt;
        }
      }
      if (tt < BLOCK * BLOCK * 0.25) continue;               // unchanged block
      const det = xx * yy - xy * xy, tr = xx + yy;
      if (tr < BLOCK * BLOCK * MIN_CONTRAST || det < 0.05 * tr * tr) continue;   // flat or edge-only: no reliable 2D motion
      const dx = -(yy * xt - xy * yt) / det, dy = -(xx * yt - xy * xt) / det;
      moves.push(Math.min(RADIUS, Math.hypot(dx, dy)));
    }
  }
  return moves;
}

/** Which BLOCK×BLOCK tiles differ between two rgb24 buffers (one flag per tile, row-major). */
export function changedTiles(a, b, w, h) {
  const tw = Math.ceil(w / BLOCK), th = Math.ceil(h / BLOCK), out = new Uint8Array(tw * th);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const j = (y * w + x) * 3;
      if (a[j] !== b[j] || a[j + 1] !== b[j + 1] || a[j + 2] !== b[j + 2]) out[((y / BLOCK) | 0) * tw + ((x / BLOCK) | 0)] = 1;
    }
  }
  return out;
}

/**
 * Local plateaus: for every tile that changes, how many steps it holds between two changes.
 * A whole frame never repeats while water ripples, but a slow boat still advances by whole
 * pixels; its tiles hold for several frames, then jump. Takes the per-step tile flags of the
 * loop; returns the mean hold (frames shown per change) over tiles that change in at least
 * a fifth of the steps, and the share of those tiles' updates that follow a hold of ≥ 3 frames.
 */
export function tileHolds(steps) {
  if (!steps.length) return { meanHold: 0, longHoldPct: 0, tiles: 0 };
  const T = steps[0].length, n = steps.length, holds = [];
  let tiles = 0;
  for (let k = 0; k < T; k++) {
    let changes = 0;
    for (let i = 0; i < n; i++) changes += steps[i][k];
    if (changes < n / 5) continue;
    tiles++;
    let last = -1, first = -1;
    for (let i = 0; i < n; i++) {
      if (!steps[i][k]) continue;
      if (last >= 0) holds.push(i - last);
      else first = i;
      last = i;
    }
    holds.push(n - last + first);   // around the loop's seam
  }
  const meanHold = holds.length ? holds.reduce((s, x) => s + x, 0) / holds.length : 0;
  return { meanHold: +meanHold.toFixed(2), longHoldPct: holds.length ? +(100 * holds.filter((x) => x >= 3).length / holds.length).toFixed(1) : 0, tiles };
}

/**
 * How the stored delays land on a display refreshing at `hz`: each frame appears at the first
 * refresh at or after its start time and stays until the next one appears. Returns the hold
 * of each shown frame in refreshes ({ holds: { '1': n, '2': m }, unevenPct }), where unevenPct
 * is the share of frames held longer or shorter than the most common hold: 0 means an even
 * pace; a 50 fps animation on a 60 Hz screen alternates 1 and 2 refreshes (judder).
 */
export function cadence(durationsMs, hz) {
  const v = 1000 / hz, shown = [];
  let t = 0;
  for (const d of durationsMs) { shown.push(Math.ceil(t / v - 1e-9)); t += d; }
  shown.push(Math.ceil(t / v - 1e-9) + shown[0]);   // next loop's first frame
  const holds = {};
  const list = [];
  for (let i = 0; i < durationsMs.length; i++) { const h = shown[i + 1] - shown[i]; list.push(h); holds[h] = (holds[h] || 0) + 1; }
  const mode = Number(Object.entries(holds).sort((a, b) => b[1] - a[1])[0][0]);
  return { holds, unevenPct: +(100 * list.filter((h) => h !== mode).length / list.length).toFixed(1) };
}

const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
const pct = (a, p) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };

/** Runs of identical frames from the per-step "changed" flags: [{ start, length }] of held images. */
export function plateaus(changedFlags) {
  const runs = [];
  let start = 0;
  for (let i = 1; i <= changedFlags.length; i++) {
    if (i === changedFlags.length || changedFlags[i]) {
      const length = i - start;
      if (length > 1) runs.push({ start, length });
      start = i;
    }
  }
  return runs;
}

/**
 * Summary of per-step measures (step i goes from frame i to frame i+1, the last one wraps to frame 0).
 * jerk: coefficient of variation of the per-step motion, over the steps where something moved
 * (0 = every step moves as far as the next; a held or doubled step pushes it up).
 */
export function summarise({ durations, changed, flicker, motion, tiles = [] }) {
  const n = durations.length;
  const flags = changed.map((c) => c > 0);
  const runs = plateaus(flags);
  const perStep = motion.map(mean);
  const moving = perStep.filter((m) => m > 0);
  const sd = Math.sqrt(mean(moving.map((m) => (m - mean(moving)) ** 2)));
  const total = durations.reduce((s, d) => s + d, 0);
  const counts = {};
  for (const d of durations) counts[d] = (counts[d] || 0) + 1;
  return {
    frames: n,
    durationMs: total,
    fps: total ? +(1000 * n / total).toFixed(2) : 0,
    delays: counts,
    distinct: flags.filter(Boolean).length,
    plateaus: runs.length,
    longestPlateau: runs.reduce((m, r) => Math.max(m, r.length), 1),
    heldFrames: runs.reduce((s, r) => s + r.length - 1, 0),
    changedPct: { mean: +(100 * mean(changed)).toFixed(2), p95: +(100 * pct(changed, 0.95)).toFixed(2) },
    motionPx: { mean: +mean(moving).toFixed(2), p95: +pct(moving, 0.95).toFixed(2), stepsWithoutMotion: perStep.length - moving.length },
    jerk: moving.length ? +(sd / mean(moving)).toFixed(2) : 0,
    movingBlocksPerStep: +mean(motion.map((m) => m.length)).toFixed(1),
    flickerPct: +(100 * mean(flicker)).toFixed(1),
    holds: tileHolds(tiles),
    on60Hz: cadence(durations, 60),
    on120Hz: cadence(durations, 120),
  };
}

/** Decodes every frame (rgb24, divided by `grid` with nearest neighbour) and measures it. */
export function measure(file, { grid = 1 } = {}) {
  const durations = frameDurations(file);
  const s = size(file);
  const w = Math.floor(s.w / grid), h = Math.floor(s.h / grid);
  const frameBytes = w * h * 3;
  const args = ['-v', 'error', '-i', file, '-fps_mode', 'passthrough', '-vf', `scale=${w}:${h}:flags=neighbor`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'];
  return new Promise((resolve, reject) => {
    const p = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let err = '', buf = Buffer.alloc(0);
    const changed = [], flicker = [], motion = [], tiles = [];
    let first = null, a = null, b = null, n = 0;
    const step = (from, to) => {
      changed.push(changedShare(from.rgb, to.rgb));
      motion.push(blockMotion(from.y, to.y, w, h));
      tiles.push(changedTiles(from.rgb, to.rgb, w, h));
    };
    const push = (rgb) => {
      const f = { rgb, y: boxBlur(luma(rgb, w * h), w, h) };
      if (!first) first = f;
      if (b) step(b, f);
      if (a && b) flicker.push(flickerShare(a.rgb, b.rgb, f.rgb));
      a = b; b = f; n++;
    };
    p.stdout.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= frameBytes) {
        push(Uint8Array.from(buf.subarray(0, frameBytes)));
        buf = buf.subarray(frameBytes);
      }
    });
    p.stderr.on('data', (d) => { err += d; });
    p.on('close', (code) => {
      if (code !== 0) return reject(new Error(`ffmpeg ${file}: ${err.trim()}`));
      if (n < 2) return reject(new Error(`${file}: fewer than 2 frames`));
      step(b, first);   // the loop's seam
      resolve(Object.assign({ file, width: s.w, height: s.h, analysed: `${w}×${h}` },
        summarise({ durations: durations.slice(0, n), changed, flicker, motion, tiles })));
    });
  });
}

const fmtHolds = (c) => Object.entries(c.holds).map(([h, n]) => `${h}×${n}`).join(' ') + ` refreshes, ${c.unevenPct}% uneven`;

function line(r) {
  return `${r.file}\n  ${r.frames} frames, ${(r.durationMs / 1000).toFixed(2)} s, ${r.fps} fps (delays ms: ${Object.entries(r.delays).map(([d, c]) => `${d}×${c}`).join(' ')})`
    + `\n  distinct ${r.distinct}/${r.frames}, plateaus ${r.plateaus} (longest ${r.longestPlateau}, ${r.heldFrames} held frames)`
    + `\n  changed px/step ${r.changedPct.mean}% (p95 ${r.changedPct.p95}%), flicker ${r.flickerPct}%`
    + `\n  motion/step ${r.motionPx.mean} px (p95 ${r.motionPx.p95}) at ${r.analysed}, ${r.motionPx.stepsWithoutMotion} steps without motion, jerk ${r.jerk}, ${r.movingBlocksPerStep} moving blocks/step`
    + `\n  on a 60 Hz screen: frames held ${fmtHolds(r.on60Hz)}; on 120 Hz: ${fmtHolds(r.on120Hz)}`
    + `\n  local plateaus: a changing ${BLOCK}×${BLOCK} tile holds ${r.holds.meanHold} frames on average (${r.holds.longHoldPct}% of its updates after ≥ 3 held frames, ${r.holds.tiles} tiles)\n`;
}

async function main() {
  const argv = process.argv.slice(2);
  const json = argv.includes('--json');
  const gi = argv.indexOf('--grid');
  const grid = gi >= 0 ? Number(argv[gi + 1]) : 1;
  if (!(grid >= 1)) throw new Error('--grid takes a whole factor ≥ 1');
  const files = argv.filter((a, i) => !a.startsWith('--') && !(gi >= 0 && i === gi + 1));
  if (!files.length) throw new Error('usage: node tools/motion-stats.mjs [--grid k] [--json] file…');
  for (const f of files) {
    const r = await measure(f, { grid });
    process.stdout.write(json ? JSON.stringify(r) + '\n' : line(r));
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => { process.stderr.write(`motion-stats: ${err.message}\n`); process.exitCode = 1; });
}
