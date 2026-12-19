// Tests for the repository tools (site build, link check, media sizes).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rewriteHead, SITE_URL, check } from './build-site.mjs';
import { markdownLinks, htmlLinks } from './check-links.mjs';
import { loopSize, heroTimes, HERO_GIF } from './readme-media.mjs';
import { thumbSize, loopTimes, LOOP } from './gallery-loops.mjs';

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

test('loopTimes covers one whole loop from the still instant, wrapping at the period', () => {
  const t = loopTimes(10, 3, 6);
  assert.equal(t.length, 60);
  assert.equal(t[0], 3);
  assert.ok(t.every((x) => x >= 0 && x < 10));
  assert.ok(Math.abs(t[42] - 0) < 1e-9, 'wraps to 0 after the period');
});

test('loopTimes keeps the frame count between its bounds', () => {
  assert.equal(loopTimes(0.5, 0).length, LOOP.minFrames);
  assert.equal(loopTimes(600, 0).length, LOOP.maxFrames);
});

test('docs/ matches a fresh build of the site and has every preview', () => {
  assert.deepEqual(check(), []);
});

test('heroTimes covers the whole loop at an even GIF frame delay, with no cap on the frame count', () => {
  const t = heroTimes(24, 7.2, 50);
  assert.equal(t.length, 1200);
  assert.equal(t[0], 7.2);
  const step = 24 / 1200;
  for (let i = 1; i < t.length; i++) assert.ok(Math.abs((((t[i] - t[i - 1]) % 24) + 24) % 24 - step) < 1e-9);
  assert.ok(Math.abs(((t.at(-1) + step) % 24) - t[0]) < 1e-9, 'the step after the last frame lands on the first: no seam');
});

test('heroTimes refuses a rate a GIF cannot play evenly', () => {
  assert.throws(() => heroTimes(24, 0, 60), /centisecond/);
  assert.throws(() => heroTimes(24, 0, 30), /centisecond/);
  assert.throws(() => heroTimes(24, 0, 100), /centisecond/);
  assert.equal(HERO_GIF.fps, 50);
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
