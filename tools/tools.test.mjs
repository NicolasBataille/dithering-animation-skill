// Tests for the repository tools (site build, link check, media sizes).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { rewriteHead, SITE_URL, check, build, redirectPage, redirectTarget, redirects } from './build-site.mjs';
import { markdownLinks, htmlLinks } from './check-links.mjs';
import { loopSize, heroTimes, heroDelays, HERO } from './readme-media.mjs';
import { thumbSize } from './gallery-posters.mjs';

test('rewriteHead swaps the title for title, description, Open Graph and Twitter tags', () => {
  const out = rewriteHead('<head><title>Galerie</title></head>');
  assert.doesNotMatch(out, /Galerie/);
  for (const tag of ['og:title', 'og:description', 'og:image', 'og:url', 'twitter:card', 'twitter:image']) assert.match(out, new RegExp(`"${tag}"`));
  assert.match(out, new RegExp(`content="${SITE_URL}social.png"`), 'share image is an absolute URL');
});

test('rewriteHead refuses a page without a title', () => {
  assert.throws(() => rewriteHead('<head></head>'), /no <title>/);
});

test('markdownLinks finds links and images, skips code', () => {
  const md = '[a](x.md) ![b](img/y.png "t") <img src="z.gif"> `[c](no.md)`\n```\n[d](no2.md)\n```';
  assert.deepEqual(markdownLinks(md), ['x.md', 'img/y.png', 'z.gif']);
});

test('htmlLinks ignores head metadata and inline script bodies', () => {
  const html = '<head><meta property="og:image" content="https://x/y.png"><link rel="canonical" href="https://x/"></head>'
    + '<script src="a.js"></script><script>const s = "<img src=\\"no.png\\">";</script><a href="b.html">b</a>';
  assert.deepEqual(htmlLinks(html), ['a.js', 'b.html']);
});

test('thumbSize keeps whole multiples of the pixel grid', () => {
  assert.deepEqual(thumbSize(480, 270, 2), { w: 480, h: 270, filter: 'neighbor' });
  assert.deepEqual(thumbSize(320, 180, 3), { w: 320, h: 180, filter: 'neighbor' });
  assert.deepEqual(thumbSize(240, 135, 4), { w: 480, h: 270, filter: 'neighbor' });
  assert.deepEqual(thumbSize(160, 144, 3), { w: 160, h: 144, filter: 'neighbor' });
});

test('thumbSize filters full-resolution renders down to the box', () => {
  assert.deepEqual(thumbSize(960, 540, 1), { w: 480, h: 270, filter: 'area' });
  assert.deepEqual(thumbSize(720, 540, 1), { w: 360, h: 270, filter: 'area' });
});

test('loopSize picks the smallest whole multiple at least 400 px wide', () => {
  assert.deepEqual(loopSize(480, 270), { w: 480, h: 270 });
  assert.deepEqual(loopSize(320, 180), { w: 640, h: 360 });
  assert.deepEqual(loopSize(160, 144), { w: 480, h: 432 });
});

test('docs/ matches a fresh build of the site and has every poster', () => {
  assert.deepEqual(check(), []);
});

test('redirectPage sends to the new page, keeps the query, and is read back by redirectTarget', () => {
  const html = redirectPage('01-new-name.html');
  assert.match(html, /<meta http-equiv="refresh" content="0; url=01-new-name.html">/);
  assert.match(html, new RegExp(`<link rel="canonical" href="${SITE_URL}examples/01-new-name.html">`));
  assert.match(html, /location\.search \+ location\.hash/);
  assert.match(html, /<a href="01-new-name.html">/, 'a plain link for the link checker and for no-script readers');
  assert.equal(redirectTarget(html), '01-new-name.html');
  assert.equal(redirectTarget('<!doctype html><title>A scene</title>'), null);
  assert.throws(() => redirectPage('../index.html'), /bad redirect target/);
});

test('build keeps redirect pages, check skips them but flags a missing target or a hidden page', () => {
  const site = build(fs.mkdtempSync(path.join(os.tmpdir(), 'site-test-')));
  try {
    const real = fs.readdirSync(path.join(site, 'examples')).find((n) => /^\d\d-.+\.html$/.test(n));
    fs.writeFileSync(path.join(site, 'examples', '00-old-good.html'), redirectPage(real));
    fs.writeFileSync(path.join(site, 'examples', '00-old-bad.html'), redirectPage('99-nowhere.html'));
    build(site);
    assert.deepEqual(redirects(site).map((r) => r.name).sort(), ['00-old-bad.html', '00-old-good.html']);
    fs.writeFileSync(path.join(site, 'examples', real), redirectPage('99-nowhere.html'));
    const diffs = check(site).filter((d) => !d.startsWith('missing poster'));
    assert.deepEqual(diffs.sort(), [
      'missing in docs/: examples/' + real,
      'redirect hides a page: docs/examples/' + real,
      'redirect to a missing page: docs/examples/' + real + ' -> 99-nowhere.html',
      'redirect to a missing page: docs/examples/00-old-bad.html -> 99-nowhere.html',
    ].sort());
  } finally {
    fs.rmSync(site, { recursive: true, force: true });
  }
});

test('heroTimes covers the whole loop at an even step, with no cap on the frame count', () => {
  const t = heroTimes(24, 7.2, 60);
  assert.equal(t.length, 1440);
  assert.equal(t[0], 7.2);
  const step = 24 / 1440;
  for (let i = 1; i < t.length; i++) assert.ok(Math.abs((((t[i] - t[i - 1]) % 24) + 24) % 24 - step) < 1e-9);
  assert.ok(Math.abs(((t.at(-1) + step) % 24) - t[0]) < 1e-9, 'the step after the last frame lands on the first: no seam');
});

test('heroDelays: whole milliseconds that never start a frame late, so 60 and 30 fps pace evenly', async () => {
  const { cadence } = await import('./motion-stats.mjs');
  assert.deepEqual(heroDelays(60, 6), [16, 17, 17, 16, 17, 17]);
  assert.deepEqual(heroDelays(30, 3), [33, 33, 34]);
  assert.equal(heroDelays(60, 1440).reduce((s, d) => s + d, 0), 24000, 'the loop keeps its exact length');
  for (const hz of [60, 120]) assert.equal(cadence(heroDelays(HERO.fps, 24 * HERO.fps), hz).unevenPct, 0, `even on a ${hz} Hz screen`);
});

test('heroDelays refuses a rate a screen cannot pace evenly or a browser would slow down', () => {
  assert.throws(() => heroDelays(50, 10), /60 Hz/);
  assert.throws(() => heroDelays(120, 10), /60 Hz/);
  assert.equal(HERO.fps, 30);
});

test('motion-stats: plateaus are runs of frames identical to the one before', async () => {
  const { plateaus } = await import('./motion-stats.mjs');
  // frame 0, then steps 0→1 … : 1 and 2 repeat frame 0, 4 repeats 3.
  assert.deepEqual(plateaus([true, false, false, true, false, true]), [{ start: 0, length: 3 }, { start: 3, length: 2 }]);
  assert.deepEqual(plateaus([true, true, true]), []);
});

test('motion-stats: changed and flicker shares', async () => {
  const { changedShare, flickerShare } = await import('./motion-stats.mjs');
  const a = Uint8Array.from([0, 0, 0, 9, 9, 9]), b = Uint8Array.from([1, 0, 0, 8, 8, 8]), c = Uint8Array.from([0, 0, 0, 7, 7, 7]);
  assert.equal(changedShare(a, a), 0);
  assert.equal(changedShare(a, b), 1);
  assert.equal(flickerShare(a, b, c), 0.5, 'one of the two changed pixels went straight back');
});

test('motion-stats: Lucas–Kanade finds a sub-pixel shift of a smooth pattern', async () => {
  const { blockMotion } = await import('./motion-stats.mjs');
  const w = 64, h = 64;
  const img = (sx) => Float32Array.from({ length: w * h }, (_, i) => 128 + 60 * Math.sin((i % w - sx) / 4) * Math.cos(Math.floor(i / w) / 5));
  const moves = blockMotion(img(0), img(0.5), w, h);
  assert.ok(moves.length > 10, 'textured blocks are tracked');
  const m = moves.reduce((s, x) => s + x, 0) / moves.length;
  assert.ok(Math.abs(m - 0.5) < 0.1, `mean shift ${m} ≈ 0.5 px`);
  assert.deepEqual(blockMotion(img(0), img(0), w, h), [], 'nothing moves between identical frames');
});

test('motion-stats: tile holds count the frames a changing tile stays put', async () => {
  const { tileHolds } = await import('./motion-stats.mjs');
  // one tile that changes every 4th step over a 12-step loop, one that never changes
  const steps = Array.from({ length: 12 }, (_, i) => Uint8Array.from([i % 4 === 0 ? 1 : 0, 0]));
  assert.deepEqual(tileHolds(steps), { meanHold: 4, longHoldPct: 100, tiles: 1 });
});

test('motion-stats: cadence shows judder when the frame rate does not divide the refresh rate', async () => {
  const { cadence } = await import('./motion-stats.mjs');
  assert.deepEqual(cadence(Array(50).fill(20), 60), { holds: { 1: 40, 2: 10 }, unevenPct: 20 }, '50 fps on 60 Hz: one frame in five stays twice as long');
  assert.equal(cadence(Array(30).fill(33.33), 60).unevenPct, 0, '30 fps on 60 Hz is even');
  assert.equal(cadence(Array.from({ length: 30 }, (_, i) => [33, 33, 34][i % 3]), 60).unevenPct, 0, 'whole-ms delays averaging 33.3 stay even');
  assert.equal(cadence(Array.from({ length: 60 }, (_, i) => [16, 17, 17][i % 3]), 120).unevenPct, 0, '60 fps as 16, 17, 17 ms is even on 120 Hz');
  assert.ok(cadence(Array.from({ length: 60 }, (_, i) => [17, 17, 16][i % 3]), 120).unevenPct > 0, 'but 17, 17, 16 starts late and stutters');
});
