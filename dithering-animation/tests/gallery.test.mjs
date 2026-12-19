// The index.html gallery in the simulated browser: one card per example, filters by family,
// one open scene at a time (iframe released on close), poster fallback
// captures/ -> preview/ -> palette card, looping previews only while on screen.
// Does not check the visual result.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { SKILL_DIR } from '../scripts/lib/engine.mjs';
import { makeBrowser } from './lib/fake-browser.mjs';

const require = createRequire(import.meta.url);
globalThis.window = globalThis.window || globalThis;
require(path.join(SKILL_DIR, 'examples', 'catalog.js'));
const CATALOG = globalThis.DITHER_CATALOG;

function gallery(o = {}) {
  const b = makeBrowser(o);
  b.load(path.join(SKILL_DIR, 'index.html'));
  return b;
}
const cards = (b) => b.document.querySelectorAll('article.card');

test('gallery: one card per example, no errors', () => {
  const b = gallery();
  assert.deepEqual(b.errors, []);
  assert.equal(cards(b).length, CATALOG.length);
  const first = b.document.querySelector('button.open');
  assert.match(first.getAttribute('aria-label'), new RegExp(CATALOG[0].title));
});

test('gallery: the filters show each family and go back to all', () => {
  const b = gallery();
  const buttons = b.document.querySelector('nav.filters').children;
  const families = new Set(CATALOG.map((e) => e.category));
  assert.equal(buttons.length, families.size + 1, 'an "all" button plus one per family');
  let total = 0;
  for (let i = 2; i < buttons.length; i++) {
    b.document.querySelector('nav.filters').children[i].click();
    const now = b.document.querySelector('nav.filters').children[i];
    const n = cards(b).length;
    assert.ok(n > 0, 'empty family: ' + now.getAttribute('aria-label'));
    assert.equal(now.getAttribute('aria-pressed'), 'true');
    assert.match(now.getAttribute('aria-label'), new RegExp('\\(' + n + '\\)$'), 'the count shown is right');
    total += n;
  }
  b.document.querySelector('nav.filters').children[1].click();
  total += cards(b).length;
  assert.equal(total, CATALOG.length, 'each example is in exactly one family');
  assert.equal(cards(b).length, CATALOG.filter((e) => e.category === 'diorama').length);
  assert.equal(b.document.querySelector('nav.filters').children[1].getAttribute('aria-pressed'), 'true');
  b.document.querySelector('nav.filters').children[0].click();
  assert.equal(cards(b).length, CATALOG.length);
  assert.deepEqual(b.errors, []);
});

test('gallery: a single live scene, released on close', () => {
  const b = gallery();
  const viewer = b.document.getElementById('viewer');
  const frame = b.document.getElementById('frame');
  b.document.querySelectorAll('button.open')[2].click();
  assert.equal(viewer.open, true);
  assert.equal(frame.src, 'examples/' + CATALOG[2].file);
  b.document.getElementById('next').click();
  assert.equal(frame.src, 'examples/' + CATALOG[3].file);
  b.document.getElementById('prev').click();
  b.document.getElementById('prev').click();
  b.document.getElementById('prev').click();
  b.document.getElementById('prev').click();
  assert.equal(frame.src, 'examples/' + CATALOG[CATALOG.length - 1].file, 'previous wraps round to the last');
  b.document.getElementById('close').click();
  assert.equal(viewer.open, false);
  assert.equal(frame.src, 'about:blank', 'a closed scene must release its WebGL context');
  assert.deepEqual(b.errors, []);
});

test('gallery: captured poster, else preview, else palette card', () => {
  const b = gallery();
  const media = b.document.querySelectorAll('div.media')[0];
  const img = media.children.find((c) => c.tagName === 'IMG');
  assert.equal(img.src, 'captures/' + CATALOG[0].id + '.png');
  img.onerror();
  assert.equal(img.src, 'preview/' + CATALOG[0].id + '.png');
  img.onerror();
  assert.equal(media.children.some((c) => c.tagName === 'IMG'), false, 'image removed');
  assert.equal(media.children[0].tagName, 'CANVAS', 'card in the palette colours');
  const ok = b.document.querySelectorAll('div.media')[1].children.find((c) => c.tagName === 'IMG');
  Object.assign(ok, { naturalWidth: 960, naturalHeight: 540, complete: true });
  ok.onload();
  assert.equal(ok.style.width, '480px', 'whole reduction (÷2) in a 480 px card');
  assert.deepEqual(b.errors, []);
});

/** The first card's image once its poster has loaded from captures/. */
function loadedPoster(b, i = 0) {
  const img = b.document.querySelectorAll('div.media')[i].children.find((c) => c.tagName === 'IMG');
  Object.assign(img, { naturalWidth: 480, naturalHeight: 270, complete: true });
  img.onload();
  return img;
}

test('gallery: a preview loops only while its card is on screen', () => {
  const b = gallery();
  const img = loadedPoster(b);
  const id = CATALOG[0].id;
  assert.equal(img.src, 'captures/' + id + '.png', 'still poster until the card is seen');
  b.intersect(img, true);
  assert.equal(img.src, 'captures/' + id + '.webp', 'loop plays on screen');
  img.onload();
  b.intersect(img, false);
  assert.equal(img.src, 'captures/' + id + '.png', 'back to the poster off screen');
  assert.deepEqual(b.errors, []);
});

test('gallery: a missing loop falls back to the poster for good', () => {
  const b = gallery();
  const img = loadedPoster(b);
  b.intersect(img, true);
  img.onerror();
  assert.equal(img.src, 'captures/' + CATALOG[0].id + '.png');
  b.intersect(img, false);
  b.intersect(img, true);
  assert.equal(img.src, 'captures/' + CATALOG[0].id + '.png', 'does not retry the loop');
  assert.deepEqual(b.errors, []);
});

test('gallery: reduced motion keeps the still poster, and follows the setting', () => {
  const b = gallery({ reduced: true });
  const img = loadedPoster(b);
  b.intersect(img, true);
  assert.equal(img.src, 'captures/' + CATALOG[0].id + '.png');
  b.media.matches = false;
  for (const fn of b.media.listeners) fn({ matches: false });
  assert.equal(img.src, 'captures/' + CATALOG[0].id + '.webp', 'motion allowed again: the loop plays');
  assert.deepEqual(b.errors, []);
});

test('gallery: the software preview fallback (skill folder) never asks for a loop', () => {
  const b = gallery();
  const img = b.document.querySelectorAll('div.media')[0].children.find((c) => c.tagName === 'IMG');
  img.onerror();
  assert.equal(img.src, 'preview/' + CATALOG[0].id + '.png');
  Object.assign(img, { naturalWidth: 480, naturalHeight: 270, complete: true });
  img.onload();
  b.intersect(img, true);
  assert.equal(img.src, 'preview/' + CATALOG[0].id + '.png');
});
