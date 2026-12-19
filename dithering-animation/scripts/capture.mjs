#!/usr/bin/env node
// Capture in a real browser (Playwright + Chrome, Chromium or Edge): the reference.
// For each page: no console error or external request, start-up, a clock that advances in
// real time (frames per second measured), an image that changes over the loop. Writes the poster
// (the "still" moment), a strip of frames from the loop, the contact sheets and report.json;
// --gif adds a GIF of the whole loop, --modes one image per render mode.
//
//   node scripts/capture.mjs                          examples, templates and gallery -> captures/
//   node scripts/capture.mjs examples/03-*.html --modes all
//   options: --out <dir>  --frames <n> (6)  --gif  --fps <n> (12)  --modes all|dither,crt,…
//            --view 960x540  --dpr 1  --browser chrome|chromium|msedge  --timeout <ms> (30000)
//
// Playwright is not a dependency of the skill: the project's own (node_modules) if there is one, else
// PLAYWRIGHT_MODULE=<package folder>, else the npx cache ("npx playwright --version" puts it there).
// Exit code 1 if a page fails.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { SKILL_DIR } from './lib/engine.mjs';
import { diffRatio } from './lib/frames.mjs';
import { encodePNG, upscale } from './lib/png.mjs';
import { encodeGIF } from './lib/gif.mjs';
import { contactSheets, boxDown } from './lib/sheet.mjs';

const MOTION_MIN = 0.001;
const LIVE_MS = 1200;
const require = createRequire(import.meta.url);

export function parseArgs(argv) {
  const o = { files: [], out: path.join(SKILL_DIR, 'captures'), frames: 6, gif: false, fps: 12, modes: null, view: [960, 540], dpr: 1, browser: null, timeout: 30000 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => { if (i + 1 >= argv.length) throw new Error(a + ' needs a value'); return argv[++i]; };
    if (a === '--out') o.out = path.resolve(next());
    else if (a === '--frames') o.frames = Math.max(2, parseInt(next(), 10) || 6);
    else if (a === '--gif') o.gif = true;
    else if (a === '--fps') o.fps = Math.min(30, Math.max(2, parseFloat(next()) || 12));
    else if (a === '--modes') o.modes = next();
    else if (a === '--view') { const m = next().match(/^(\d+)x(\d+)$/); if (!m) throw new Error('--view needs WxH, e.g. 960x540'); o.view = [+m[1], +m[2]]; }
    else if (a === '--dpr') o.dpr = Math.min(3, Math.max(1, parseFloat(next()) || 1));
    else if (a === '--browser') o.browser = next();
    else if (a === '--timeout') o.timeout = Math.max(5000, parseInt(next(), 10) || 30000);
    else if (a.startsWith('--')) throw new Error('unknown option: ' + a);
    else o.files.push(path.resolve(a));
  }
  if (!o.files.length) {
    const list = (dir, re) => fs.readdirSync(path.join(SKILL_DIR, dir)).filter((f) => re.test(f)).sort().map((f) => path.join(SKILL_DIR, dir, f));
    o.files = [...list('examples', /^\d\d-.+\.html$/), ...list('templates', /\.html$/)];
    o.gallery = true;
  }
  for (const f of o.files) if (!fs.existsSync(f)) throw new Error('file not found: ' + f);
  return o;
}

/** Finds Playwright without installing it. */
function loadPlaywright() {
  const candidates = [];
  if (process.env.PLAYWRIGHT_MODULE) candidates.push(path.resolve(process.env.PLAYWRIGHT_MODULE));
  for (const base of [process.cwd(), SKILL_DIR]) {
    const req = createRequire(path.join(base, 'noop.js'));
    for (const name of ['playwright', 'playwright-core', '@playwright/test']) {
      try { candidates.push(path.dirname(req.resolve(name + '/package.json'))); } catch { /* not here */ }
    }
  }
  const npx = path.join(os.homedir(), '.npm', '_npx');
  if (fs.existsSync(npx)) {
    for (const d of fs.readdirSync(npx)) for (const name of ['playwright', 'playwright-core']) {
      const p = path.join(npx, d, 'node_modules', name);
      if (fs.existsSync(path.join(p, 'package.json'))) candidates.push(p);
    }
  }
  for (const p of candidates) {
    try {
      const m = require(p);
      if (m && m.chromium) return { pw: m, from: p };
    } catch { /* next candidate */ }
  }
  throw new Error('Playwright not found. Run "npx playwright --version" once (npx cache), or install it in the project, or set PLAYWRIGHT_MODULE=<package path>.');
}

async function launch(pw, o) {
  const order = o.browser ? [o.browser] : ['chrome', 'chromium', 'msedge'];
  const errs = [];
  for (const name of order) {
    const opts = { headless: true, timeout: o.timeout, args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] };
    if (name !== 'chromium') opts.channel = name;
    try { return { browser: await pw.chromium.launch(opts), name }; }
    catch (err) { errs.push(name + ': ' + String(err && err.message ? err.message : err).split('\n')[0]); }
  }
  throw new Error('no browser started\n  ' + errs.join('\n  ') +
    '\n  Install Google Chrome, or the Playwright Chromium ("npx playwright install chromium").' +
    '\n  In a sandbox that forbids local sockets, Chrome cannot create its profile lock:' +
    ' run the capture outside the sandbox.');
}

const decode = (g) => ({ w: g.w, h: g.h, rgba: new Uint8Array(Buffer.from(g.data, 'base64')) });

/** Image of the page at time t (clock paused). */
async function grabAt(page, t) {
  return decode(await page.evaluate((tt) => { window.__DK.seek(tt); return window.__DK.grab(); }, t));
}

/** Scales a dithered output up to the view size (whole factor); leaves full-resolution outputs as they are. */
function toView(img, o) {
  const k = Math.max(1, Math.floor(Math.min((o.view[0] * o.dpr) / img.w, (o.view[1] * o.dpr) / img.h)));
  return k > 1 ? upscale(img.w, img.h, img.rgba, k) : img;
}

/** A reasonable size for a GIF: ≤ 640 px wide. */
function toGif(img) {
  if (img.w > 640) return boxDown(img.w, img.h, img.rgba, Math.ceil(img.w / 640));
  if (img.w <= 360) return upscale(img.w, img.h, img.rgba, 2);
  return img;
}

function strip(frames, label) {
  const tiles = frames.map((f, i) => Object.assign({}, f, { label: `${label} ${i + 1}/${frames.length}` }));
  const cell = [Math.max(...frames.map((f) => f.w)), Math.max(...frames.map((f) => f.h))];
  return contactSheets(tiles, { cell, cols: Math.min(3, frames.length), rows: 99 })[0];
}

async function openPage(ctx, file, query, o) {
  const page = await ctx.newPage();
  const log = { errors: [], warnings: [], external: [] };
  page.on('console', (m) => {
    const t = m.type(), text = m.text();
    if (t === 'error') log.errors.push(text);
    else if (t === 'warning' && !/GPU stall|WebGL-|THREE\.WebGLRenderer: .*extension/i.test(text)) log.warnings.push(text);
  });
  page.on('pageerror', (e) => log.errors.push(String(e && e.stack ? e.stack : e).split('\n').slice(0, 3).join(' ')));
  page.on('requestfailed', (r) => { if (r.url().startsWith('file:')) log.errors.push('missing file: ' + r.url()); });
  page.on('request', (r) => { if (!/^(file|data|blob|about):/.test(r.url())) log.external.push(r.url()); });
  await page.route(/^(https?|wss?):/, (r) => r.abort());
  await page.goto(pathToFileURL(file).href + query, { waitUntil: 'load', timeout: o.timeout });
  return { page, log };
}

export async function captureOne(ctx, file, o) {
  const slug = path.basename(file, '.html');
  const t0 = Date.now();
  const { page, log } = await openPage(ctx, file, '?capture=1', o);
  const res = { file: path.relative(SKILL_DIR, file), slug, ok: false };
  try {
    await page.waitForFunction(() => window.__DK && (window.__DK.ready || window.__DK.error), null, { timeout: o.timeout });
    const info = await page.evaluate(() => { const d = window.__DK; return { error: d.error, title: d.title, kind: d.kind, period: d.period, still: d.still, mode: d.mode, modes: d.modes, time: d.time, frame: d.frame }; });
    Object.assign(res, { title: info.title || slug, kind: info.kind, mode: info.mode, period: info.period });
    if (info.error) throw new Error('error at start-up: ' + info.error);
    // Real time: the clock advances and frames follow one another.
    await page.waitForTimeout(LIVE_MS);
    const live = await page.evaluate(() => ({ time: window.__DK.time, frame: window.__DK.frame }));
    res.fps = +(((live.frame - info.frame) * 1000) / LIVE_MS).toFixed(1);
    if (live.time === info.time || live.frame - info.frame < 3) throw new Error(`the loop is not running (${live.frame - info.frame} frames in ${LIVE_MS} ms)`);
    // Frames spread over the loop, and the poster.
    const times = Array.from({ length: o.frames }, (_, i) => (info.period * i) / o.frames);
    const frames = [];
    for (const t of times) frames.push(await grabAt(page, t));
    const poster = await grabAt(page, info.still);
    res.motion = +Math.max(...frames.slice(1).map((f) => diffRatio(frames[0].rgba, f.rgba))).toFixed(4);
    const big = toView(poster, o);
    fs.writeFileSync(path.join(o.out, slug + '.png'), encodePNG(big.w, big.h, big.rgba));
    const s = strip(frames, res.title);
    fs.writeFileSync(path.join(o.out, slug + '.frames.png'), encodePNG(s.w, s.h, s.rgba));
    res.poster = { w: poster.w, h: poster.h };
    if (o.gif) {
      const n = Math.min(360, Math.max(8, Math.round(info.period * o.fps)));
      const gf = [];
      for (let i = 0; i < n; i++) gf.push(toGif(await grabAt(page, (info.period * i) / n)));
      fs.writeFileSync(path.join(o.out, slug + '.gif'), encodeGIF(gf[0].w, gf[0].h, gf.map((f) => f.rgba), { delay: info.period / n }));
    }
    if (o.modes) {
      const want = o.modes === 'all' ? info.modes : o.modes.split(',').map((m) => m.trim()).filter((m) => info.modes.includes(m));
      res.modes = {};
      const tiles = [];
      for (const m of want) {
        await page.evaluate((mm) => window.__DK.setMode(mm), m);
        const a = await grabAt(page, info.still), b = await grabAt(page, info.still + info.period / 4);
        const motion = diffRatio(a.rgba, b.rgba);
        res.modes[m] = { w: a.w, h: a.h, motion: +motion.toFixed(4), ok: motion >= MOTION_MIN };
        const v = toView(a, o);
        fs.writeFileSync(path.join(o.out, `${slug}.${m}.png`), encodePNG(v.w, v.h, v.rgba));
        tiles.push(Object.assign(v, { label: m, sub: motion >= MOTION_MIN ? '' : 'STILL' }));
      }
      await page.evaluate((mm) => window.__DK.setMode(mm), info.mode);
      const sheet = contactSheets(tiles, { cell: [o.view[0] * o.dpr, o.view[1] * o.dpr], cols: 3, title: res.title + ' · render modes' })[0];
      fs.writeFileSync(path.join(o.out, slug + '.modes.png'), encodePNG(sheet.w, sheet.h, sheet.rgba));
      const still = Object.entries(res.modes).filter(([, r]) => !r.ok).map(([m]) => m);
      if (still.length) throw new Error('image does not move in render mode ' + still.join(', '));
    }
    const late = await page.evaluate(() => window.__DK.error);
    if (late) throw new Error('error during the captures: ' + late);
    if (res.motion < MOTION_MIN) throw new Error(`the image does not change over the loop (${(res.motion * 100).toFixed(2)} %)`);
    res.tile = { w: big.w, h: big.h, rgba: big.rgba, label: res.title, sub: (info.kind === 'diorama' ? '3D' : '2D') + ' ' + info.mode };
  } catch (err) {
    res.error = String(err && err.message ? err.message : err).split('\n')[0];
  } finally {
    await page.close();
  }
  Object.assign(res, log, { ms: Date.now() - t0 });
  if (log.errors.length) res.error = res.error || 'console error: ' + log.errors[0];
  if (log.external.length) res.error = res.error || 'external request: ' + log.external[0];
  res.ok = !res.error;
  return res;
}

/** The gallery loads without errors and lists the whole catalog. */
export async function checkGallery(ctx, o) {
  const file = path.join(SKILL_DIR, 'index.html');
  const { page, log } = await openPage(ctx, file, '', o);
  try {
    await page.waitForTimeout(800);
    const n = await page.evaluate(() => ({ cards: document.querySelectorAll('article.card').length, total: (window.DITHER_CATALOG || []).length }));
    const error = log.errors[0] || log.external[0] || (n.cards !== n.total || !n.total ? `${n.cards} cards for ${n.total} examples` : null);
    return { file: 'index.html', slug: 'gallery', ok: !error, error: error || undefined, cards: n.cards, ...log };
  } finally {
    await page.close();
  }
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  fs.mkdirSync(o.out, { recursive: true });
  const { pw, from } = loadPlaywright();
  const { browser, name } = await launch(pw, o);
  process.stdout.write(`browser: ${name} (${browser.version()}), Playwright: ${from}\n`);
  const ctx = await browser.newContext({ viewport: { width: o.view[0], height: o.view[1] }, deviceScaleFactor: o.dpr, reducedMotion: 'no-preference' });
  const report = [];
  try {
    for (const file of o.files) {
      const r = await captureOne(ctx, file, o);
      report.push(r);
      const extra = r.ok ? `motion ${(r.motion * 100).toFixed(1)} %  ${r.fps} fps` : r.error;
      process.stdout.write(`${r.ok ? 'ok    ' : 'FAIL  '} ${r.slug}  ${extra}  ${r.ms} ms\n`);
    }
    if (o.gallery) {
      const g = await checkGallery(ctx, o);
      report.push(g);
      process.stdout.write(`${g.ok ? 'ok    ' : 'FAIL  '} gallery  ${g.ok ? g.cards + ' cards' : g.error}\n`);
    }
  } finally {
    await browser.close();
  }
  const tiles = report.filter((r) => r.tile).map((r) => r.tile);
  const sheets = contactSheets(tiles, { cell: [o.view[0] * o.dpr, o.view[1] * o.dpr], cols: 4, rows: 4, title: 'Browser captures · dithering-animation' });
  sheets.forEach((s, i) => fs.writeFileSync(path.join(o.out, sheets.length > 1 ? `sheet-${i + 1}.png` : 'sheet.png'), encodePNG(s.w, s.h, s.rgba)));
  const clean = report.map(({ tile, ...r }) => r);
  fs.writeFileSync(path.join(o.out, 'report.json'), JSON.stringify({ browser: name, view: o.view, dpr: o.dpr, results: clean }, null, 2));
  const failed = report.filter((r) => !r.ok);
  process.stdout.write(`${report.length - failed.length}/${report.length} pages animated without errors -> ${o.out}\n`);
  process.exitCode = failed.length ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    process.stderr.write('capture: ' + (err && err.message ? err.message : err) + '\n');
    process.exitCode = 1;
  });
}
