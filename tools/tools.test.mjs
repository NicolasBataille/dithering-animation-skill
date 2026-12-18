// Tests for the repository tools (site build, link check, media sizes).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rewriteHead, SITE_URL, check } from './build-site.mjs';
import { markdownLinks, htmlLinks } from './check-links.mjs';
import { thumbSize, loopSize } from './readme-media.mjs';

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

test('docs/ matches a fresh build of the site and has every thumbnail', () => {
  assert.deepEqual(check(), []);
});
