// Galerie index.html dans le navigateur simulé : une carte par exemple, filtres par famille,
// une seule scène ouverte à la fois (iframe libérée à la fermeture), repli des vignettes
// captures/ -> preview/ -> carte de palette. Ne vérifie pas le rendu visuel.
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

function gallery() {
  const b = makeBrowser();
  b.load(path.join(SKILL_DIR, 'index.html'));
  return b;
}
const cards = (b) => b.document.querySelectorAll('article.card');

test('galerie : une carte par exemple, sans erreur', () => {
  const b = gallery();
  assert.deepEqual(b.errors, []);
  assert.equal(cards(b).length, CATALOG.length);
  const first = b.document.querySelector('button.open');
  assert.match(first.getAttribute('aria-label'), new RegExp(CATALOG[0].title));
});

test('galerie : les filtres montrent chaque famille et reviennent à tout', () => {
  const b = gallery();
  const buttons = b.document.querySelector('nav.filters').children;
  const families = new Set(CATALOG.map((e) => e.category));
  assert.equal(buttons.length, families.size + 1, 'un bouton « tout » plus un par famille');
  let total = 0;
  for (let i = 2; i < buttons.length; i++) {
    b.document.querySelector('nav.filters').children[i].click();
    const now = b.document.querySelector('nav.filters').children[i];
    const n = cards(b).length;
    assert.ok(n > 0, 'famille vide : ' + now.getAttribute('aria-label'));
    assert.equal(now.getAttribute('aria-pressed'), 'true');
    assert.match(now.getAttribute('aria-label'), new RegExp('\\(' + n + '\\)$'), 'le compte affiché est juste');
    total += n;
  }
  b.document.querySelector('nav.filters').children[1].click();
  total += cards(b).length;
  assert.equal(total, CATALOG.length, 'chaque exemple est dans une seule famille');
  assert.equal(cards(b).length, CATALOG.filter((e) => e.category === 'diorama').length);
  assert.equal(b.document.querySelector('nav.filters').children[1].getAttribute('aria-pressed'), 'true');
  b.document.querySelector('nav.filters').children[0].click();
  assert.equal(cards(b).length, CATALOG.length);
  assert.deepEqual(b.errors, []);
});

test('galerie : une seule scène vivante, libérée à la fermeture', () => {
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
  assert.equal(frame.src, 'examples/' + CATALOG[CATALOG.length - 1].file, 'précédent boucle sur le dernier');
  b.document.getElementById('close').click();
  assert.equal(viewer.open, false);
  assert.equal(frame.src, 'about:blank', 'la scène fermée doit libérer son contexte WebGL');
  assert.deepEqual(b.errors, []);
});

test('galerie : vignette capturée, sinon aperçu, sinon carte de palette', () => {
  const b = gallery();
  const media = b.document.querySelectorAll('div.media')[0];
  const img = media.children.find((c) => c.tagName === 'IMG');
  assert.equal(img.src, 'captures/' + CATALOG[0].id + '.png');
  img.onerror();
  assert.equal(img.src, 'preview/' + CATALOG[0].id + '.png');
  img.onerror();
  assert.equal(media.children.some((c) => c.tagName === 'IMG'), false, 'image retirée');
  assert.equal(media.children[0].tagName, 'CANVAS', 'carte aux couleurs de la palette');
  const ok = b.document.querySelectorAll('div.media')[1].children.find((c) => c.tagName === 'IMG');
  Object.assign(ok, { naturalWidth: 960, naturalHeight: 540, complete: true });
  ok.onload();
  assert.equal(ok.style.width, '480px', 'réduction entière (÷2) dans une carte de 480 px');
  assert.deepEqual(b.errors, []);
});
