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

/** Live layer of card i (the inert box the scene's iframe goes in). */
const layer = (b, i = 0) => b.document.querySelectorAll('article.card')[i].children.find((c) => c.className && c.className.includes('live'));
const liveFrame = (b, i = 0) => (layer(b, i).children || []).find((c) => c.tagName === 'IFRAME');
const liveCount = (b) => b.document.querySelectorAll('article.card').filter((a, i) => liveFrame(b, i)).length;

test('gallery: a card plays its real scene, inert, while it is on screen', () => {
  const b = gallery();
  const L = layer(b);
  assert.ok(L, 'each card has a live layer');
  assert.equal(L.getAttribute('aria-hidden'), 'true');
  assert.equal(liveFrame(b), undefined, 'nothing runs before the card is seen');
  b.intersect(L, true);
  const f = liveFrame(b);
  assert.equal(f.src, 'examples/' + CATALOG[0].file + '?ui=0', 'the example page itself, without its toolbar');
  assert.equal(f.getAttribute('tabindex'), '-1', 'out of the tab order: the card button opens the scene');
  b.intersect(L, false);
  assert.equal(liveFrame(b), undefined, 'off screen the scene is unloaded');
  assert.equal(f.src, 'about:blank', 'and its WebGL context released');
  assert.deepEqual(b.errors, []);
});

test('gallery: the poster stays until the live scene has painted, and comes back if it fails', () => {
  const b = gallery();
  const L = layer(b);
  b.intersect(L, true);
  const f = liveFrame(b);
  assert.ok(!L.className.includes('on'), 'hidden until a frame is drawn');
  f.contentWindow = { __DK: { frame: 0, error: null } };
  b.tick(2);
  assert.ok(!L.className.includes('on'));
  f.contentWindow.__DK.frame = 3;
  b.tick(1);
  assert.ok(L.className.includes('on'), 'shown once the scene runs');
  f.contentWindow.__DK.error = 'no WebGL';
  b.tick(1);
  assert.equal(liveFrame(b), undefined, 'a failed scene is removed');
  assert.ok(!L.className.includes('on'), 'the poster shows again');
  b.intersect(L, false);
  b.intersect(L, true);
  assert.equal(liveFrame(b), undefined, 'and is not retried');
  assert.deepEqual(b.errors, []);
});

test('gallery: a scene that never paints gives up, keeps the poster, and is tried again next time', () => {
  const b = gallery();
  const L = layer(b);
  b.intersect(L, true);
  liveFrame(b).contentWindow = { __DK: { frame: 0, error: null } };
  b.tick(60, 200);
  assert.equal(liveFrame(b), undefined);
  b.intersect(L, true);
  assert.equal(liveFrame(b), undefined, 'not reloaded in a loop while it stays on screen');
  b.intersect(L, false);
  b.intersect(L, true);
  assert.ok(liveFrame(b), 'tried again when the card comes back');
  assert.deepEqual(b.errors, []);
});

test('gallery: dithered dioramas run at twice the card size (their page grid), 2D scenes at card size', () => {
  const b = gallery();
  CATALOG.forEach((e, i) => {
    assert.equal(layer(b, i).className.includes('grid2'), e.kind === 'diorama' && e.mode === 'dither', e.id);
  });
});

test('gallery: only a few live scenes at once, the next one starts when a slot frees', () => {
  const b = gallery();
  const n = 10;
  for (let i = 0; i < n; i++) b.intersect(layer(b, i), true);
  const max = liveCount(b);
  assert.ok(max >= 1 && max <= 4, `${max} live scenes`);
  const waiting = Array.from({ length: n }, (_, i) => i).find((i) => !liveFrame(b, i));
  b.intersect(layer(b, 0), false);
  assert.equal(liveCount(b), max, 'a waiting card takes the free slot');
  assert.ok(liveFrame(b, waiting), 'the first card waiting in page order');
  assert.deepEqual(b.errors, []);
});

test('gallery: opening the viewer unloads the cards, closing it brings them back', () => {
  const b = gallery();
  b.intersect(layer(b, 0), true);
  b.document.querySelectorAll('button.open')[3].click();
  assert.equal(liveCount(b), 0, 'one live scene at a time while the viewer is open');
  b.document.getElementById('close').click();
  assert.ok(liveFrame(b, 0), 'the visible card plays again');
  assert.deepEqual(b.errors, []);
});

test('gallery: reduced motion keeps the still poster, and follows the setting', () => {
  const b = gallery({ reduced: true });
  b.intersect(layer(b), true);
  assert.equal(liveFrame(b), undefined);
  b.media.matches = false;
  for (const fn of b.media.listeners) fn({ matches: false });
  assert.ok(liveFrame(b), 'motion allowed again: the scene plays');
  b.media.matches = true;
  for (const fn of b.media.listeners) fn({ matches: true });
  assert.equal(liveFrame(b), undefined, 'and stops when reduced motion comes back');
  assert.deepEqual(b.errors, []);
});

test('gallery: filtering unloads the scenes of the cards it removes', () => {
  const b = gallery();
  const old = layer(b, 0);
  b.intersect(old, true);
  const f = liveFrame(b, 0);
  b.document.querySelector('nav.filters').children[2].click();
  assert.equal(f.src, 'about:blank');
  b.intersect(old, true);
  assert.equal(liveCount(b), 0, 'a removed card no longer starts');
  assert.deepEqual(b.errors, []);
});
