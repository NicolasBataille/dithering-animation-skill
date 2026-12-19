// scripts/capture.mjs driven by a fake Playwright wired to the simulated browser:
// checks the sequence (start-up, real-time loop, frames, poster, strip, GIF, report)
// without a real browser. The simulated WebGL renders black: a 3D scene looks frozen there, which
// the capture has to report. The real render is still checked by the capture itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SKILL_DIR } from '../scripts/lib/engine.mjs';
import { captureOne, checkGallery, parseArgs } from '../scripts/capture.mjs';
import { decodePNG } from '../scripts/lib/png.mjs';
import { decodeGIF } from '../scripts/lib/gif.mjs';
import { makeBrowser } from './lib/fake-browser.mjs';

/** Minimal Playwright context: one page = one simulated browser. */
function fakeContext() {
  return {
    async newPage() {
      let b = null, seen = 0;
      const on = {};
      const flush = () => {
        if (!b) return;
        for (; seen < b.errors.length; seen++) for (const fn of on.console || []) fn({ type: () => 'error', text: () => b.errors[seen] });
      };
      const call = (fn, arg) => { const v = b.evaluate(`(${fn})(${JSON.stringify(arg)})`); flush(); return v; };
      return {
        on(ev, fn) { (on[ev] = on[ev] || []).push(fn); },
        async route() {},
        async goto(url) {
          const u = new URL(url);
          b = makeBrowser({ search: u.search });
          b.load(fileURLToPath(u));
          b.tick(2);
          flush();
        },
        async waitForFunction(fn, arg, opts) {
          for (let i = 0; i < 300; i++) { if (call(fn, arg)) return; b.tick(1); }
          throw new Error('timed out (' + opts.timeout + ' ms)');
        },
        async waitForTimeout(ms) { b.tick(Math.round(ms / (1000 / 60))); flush(); },
        async evaluate(fn, arg) { return call(fn, arg); },
        async close() {},
      };
    },
  };
}

const tmp = () => fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'dk-capture-'));
const opts = (out, extra) => Object.assign({ out, frames: 4, gif: false, fps: 4, modes: null, view: [960, 540], dpr: 1, timeout: 5000 }, extra);

test('capture: animated 2D scene -> poster, strip, GIF and report', async () => {
  const out = tmp();
  const file = path.join(SKILL_DIR, 'templates', fs.readdirSync(path.join(SKILL_DIR, 'templates')).find((f) => /scene|pixel/i.test(f)));
  const r = await captureOne(fakeContext(), file, opts(out, { gif: true, modes: 'dither' }));
  assert.equal(r.ok, true, r.error);
  assert.ok(r.motion >= 0.001, 'motion measured');
  assert.ok(r.fps > 30, 'real-time loop: ' + r.fps + ' fps');
  const slug = path.basename(file, '.html');
  const poster = decodePNG(fs.readFileSync(path.join(out, slug + '.png')));
  assert.ok(poster.w >= 640 && poster.w <= 960, 'poster scaled by a whole factor: ' + poster.w);
  assert.equal(poster.w % r.poster.w, 0);
  assert.ok(fs.existsSync(path.join(out, slug + '.frames.png')));
  assert.ok(fs.existsSync(path.join(out, slug + '.dither.png')));
  const gif = decodeGIF(fs.readFileSync(path.join(out, slug + '.gif')));
  assert.ok(gif.frames.length >= 8, 'GIF of the whole loop');
  assert.ok(gif.frames.some((f) => !f.every((v, i) => v === gif.frames[0][i])), 'the GIF moves');
  assert.deepEqual(r.errors, []);
});

test('capture: a scene that does not move is reported', async () => {
  const out = tmp();
  // Simulated WebGL: the diorama renders a constant black image.
  const r = await captureOne(fakeContext(), path.join(SKILL_DIR, 'examples', '01-sanctuaire-egeen.html'), opts(out));
  assert.equal(r.ok, false);
  assert.match(r.error, /does not change/);
});

test('capture: the gallery lists the whole catalog', async () => {
  const g = await checkGallery(fakeContext(), opts(tmp()));
  assert.equal(g.ok, true, g.error);
  assert.ok(g.cards >= 50);
});

test('capture: options', () => {
  const o = parseArgs(['--frames', '8', '--gif', '--modes', 'all', '--view', '1280x720', '--dpr', '2']);
  assert.equal(o.frames, 8);
  assert.equal(o.gif, true);
  assert.deepEqual(o.view, [1280, 720]);
  assert.equal(o.gallery, true, 'no file given: examples, templates and gallery');
  const pages = fs.readdirSync(path.join(SKILL_DIR, 'examples')).filter((f) => /^\d\d-.+\.html$/.test(f)).length + fs.readdirSync(path.join(SKILL_DIR, 'templates')).filter((f) => f.endsWith('.html')).length;
  assert.equal(o.files.length, pages);
  assert.throws(() => parseArgs(['--view', 'big']), /WxH/);
  assert.throws(() => parseArgs(['--vite']), /unknown option/);
  assert.throws(() => parseArgs(['examples/nonexistent.html']), /not found/);
});
