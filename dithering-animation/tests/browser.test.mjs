// Chemin « page » du moteur, exécuté dans un navigateur simulé (tests/lib/fake-browser.mjs) :
// démarrage, boucle d'images, six rendus, sept algorithmes, palette, clavier, seek, grab,
// mouvement réduit, police pixel. Attrape les exceptions JS et les erreurs console ;
// ne vérifie pas l'image GPU (voir scripts/capture.mjs dans un vrai navigateur).
// Filtrer : DK_ONLY=01,banner node --test tests/browser.test.mjs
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

  test(`${name} : démarre, anime et change de rendu sans erreur`, () => {
    const b = boot(file);
    const dk = b.dk;
    assert.ok(dk, 'window.__DK absent : la scène n\'a pas démarré');
    assert.equal(dk.error, null, 'erreur au démarrage');
    assert.ok(dk.ready && dk.frame >= 1, 'aucune image rendue');
    const t0 = dk.time;
    b.tick(20);
    assert.notEqual(dk.time, t0, 'l\'horloge n\'avance pas');
    for (const m of dk.modes) { dk.setMode(m); assert.equal(dk.mode, m); b.tick(1); }
    dk.setMode('dither');
    for (const a of dk.algos) { dk.setAlgo(a); b.tick(1); }
    dk.setAlgo('bayer8');
    dk.setPalette('gameboy'); b.tick(1);
    const t = dk.seek(dk.period * 0.5);
    assert.ok(Math.abs(t - dk.period * 0.5) < 1e-6, 'seek');
    const shot = dk.grab();
    assert.ok(shot.w > 0 && shot.h > 0, 'grab : taille');
    assert.ok(shot.data.length >= Math.floor((shot.w * shot.h * 4 * 4) / 3) - 4, 'grab : données');
    b.key('3'); b.tick(1);
    assert.equal(dk.mode, 'crt', 'touche 3');
    b.key('1'); b.key('a'); b.key('p'); b.key(' '); b.tick(2); b.key(' '); b.tick(2);
    assert.equal(dk.error, null);
    assert.deepEqual(b.errors, []);
  });

  test(`${name} : mouvement réduit = image fixe, lecture à la demande`, () => {
    const b = boot(file, { reduced: true });
    const dk = b.dk;
    assert.ok(dk && dk.error === null, 'démarrage');
    const t0 = dk.time;
    assert.ok(Math.abs(t0 - dk.still) < 1e-6, `pause à l'instant still (${t0} au lieu de ${dk.still})`);
    b.tick(30);
    assert.equal(dk.time, t0, 'l\'animation doit rester figée');
    const play = b.document.querySelector('.dk-play');
    if (play) {
      assert.equal(play.style.display, '', 'bouton ▶ ANIMER visible');
      play.querySelector('button').click();
      b.tick(10);
      assert.notEqual(dk.time, t0, 'la lecture repart après le clic');
    }
    assert.deepEqual(b.errors, []);
  });
}

test('?capture=1 : aucune interface, image prête', () => {
  const file = pages.find((f) => /01-/.test(f)) || pages[0];
  if (!file) return;
  const b = boot(file, { search: '?capture=1&mode=halftone&t=2' });
  assert.equal(b.dk.error, null);
  assert.equal(b.document.querySelector('.dk-ui'), null, 'barre de rendu absente');
  assert.equal(b.dk.mode, 'halftone');
  assert.ok(Math.abs(b.dk.time - 2) < 0.2, 'paramètre t');
  assert.deepEqual(b.errors, []);
});

test('Dither.pixelText : police pixel, texte gardé pour les lecteurs d\'écran', () => {
  const file = path.join(SKILL_DIR, 'templates', 'page-background.html');
  if (!fs.existsSync(file)) return;
  const b = boot(file);
  const sr = b.document.querySelectorAll('.dk-sr');
  assert.ok(sr.length >= 1, 'texte accessible');
  assert.ok(sr.every((e) => e.textContent.length > 0));
  assert.equal(b.document.querySelectorAll('.dk-px').length, sr.length);
  assert.deepEqual(b.errors, []);
});
