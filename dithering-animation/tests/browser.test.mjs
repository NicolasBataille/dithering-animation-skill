// The engine's page path, run in a simulated browser (tests/lib/fake-browser.mjs):
// start-up, frame loop, six render modes, seven algorithms, palette, keyboard, seek, grab,
// reduced motion, pixel font. Catches JS exceptions and console errors;
// does not check the GPU image (see scripts/capture.mjs in a real browser).
// Filter: DK_ONLY=01,banner node --test tests/browser.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SKILL_DIR } from '../scripts/lib/engine.mjs';
import { makeBrowser } from './lib/fake-browser.mjs';

const only = (process.env.DK_ONLY || '').split(',').map((s) => s.trim()).filter(Boolean);
const list = (dir, re) => fs.readdirSync(path.join(SKILL_DIR, dir)).filter((f) => re.test(f)).sort().map((f) => path.join(SKILL_DIR, dir, f));
const pages = [...list('examples', /^\d\d-.+\.html$/), ...list('templates', /\.html$/)]
  .filter((f) => !only.length || only.some((o) => path.basename(f).startsWith(o)));

function boot(file, o) {
  const b = makeBrowser(o);
  b.load(file);
  b.tick(3);
  return b;
}

for (const file of pages) {
  const name = path.relative(SKILL_DIR, file);

  test(`${name}: starts, animates and switches render mode without errors`, () => {
    const b = boot(file);
    const dk = b.dk;
    assert.ok(dk, 'window.__DK missing: the scene did not start');
    assert.equal(dk.error, null, 'error at start-up');
    assert.ok(dk.ready && dk.frame >= 1, 'no frame rendered');
    const t0 = dk.time;
    b.tick(20);
    assert.notEqual(dk.time, t0, 'the clock does not advance');
    for (const m of dk.modes) { dk.setMode(m); assert.equal(dk.mode, m); b.tick(1); }
    dk.setMode('dither');
    for (const a of dk.algos) { dk.setAlgo(a); b.tick(1); }
    dk.setAlgo('bayer8');
    dk.setPalette('gameboy'); b.tick(1);
    const t = dk.seek(dk.period * 0.5);
    assert.ok(Math.abs(t - dk.period * 0.5) < 1e-6, 'seek');
    const shot = dk.grab();
    assert.ok(shot.w > 0 && shot.h > 0, 'grab: size');
    assert.ok(shot.data.length >= Math.floor((shot.w * shot.h * 4 * 4) / 3) - 4, 'grab: data');
    b.key('3'); b.tick(1);
    assert.equal(dk.mode, 'crt', 'key 3');
    b.key('1'); b.key('a'); b.key('p'); b.key(' '); b.tick(2); b.key(' '); b.tick(2);
    assert.equal(dk.error, null);
    assert.deepEqual(b.errors, []);
  });

  test(`${name}: reduced motion = still image, plays on request`, () => {
    const b = boot(file, { reduced: true });
    const dk = b.dk;
    assert.ok(dk && dk.error === null, 'start-up');
    const t0 = dk.time;
    assert.ok(Math.abs(t0 - dk.still) < 1e-6, `paused at the still moment (${t0} instead of ${dk.still})`);
    b.tick(30);
    assert.equal(dk.time, t0, 'the animation should stay frozen');
    const play = b.document.querySelector('.dk-play');
    if (play) {
      assert.equal(play.style.display, '', '▶ PLAY button visible');
      play.querySelector('button').click();
      b.tick(10);
      assert.notEqual(dk.time, t0, 'playback resumes after the click');
    }
    assert.deepEqual(b.errors, []);
  });
}

test('?capture=1: no UI, image ready', () => {
  const file = pages.find((f) => /01-/.test(f)) || pages[0];
  if (!file) return;
  const b = boot(file, { search: '?capture=1&mode=halftone&t=2' });
  assert.equal(b.dk.error, null);
  assert.equal(b.document.querySelector('.dk-ui'), null, 'render bar absent');
  assert.equal(b.dk.mode, 'halftone');
  assert.ok(Math.abs(b.dk.time - 2) < 0.2, 't parameter');
  assert.deepEqual(b.errors, []);
});

test('Dither.pixelText: pixel font, text kept for screen readers', () => {
  const file = path.join(SKILL_DIR, 'templates', 'page-background.html');
  if (!fs.existsSync(file)) return;
  const b = boot(file);
  const sr = b.document.querySelectorAll('.dk-sr');
  assert.ok(sr.length >= 1, 'accessible text');
  assert.ok(sr.every((e) => e.textContent.length > 0));
  assert.equal(b.document.querySelectorAll('.dk-px').length, sr.length);
  assert.deepEqual(b.errors, []);
});
