#!/usr/bin/env node
// Régénère la documentation tirée du code : table et nuancier des palettes
// (references/palettes.md, references/palettes.png) et catalogue des exemples (CATALOG.md).
//   node scripts/docs.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { SKILL_DIR, loadEngine } from './lib/engine.mjs';
import { encodePNG } from './lib/png.mjs';
import { drawText } from './lib/sheet.mjs';

const require = createRequire(import.meta.url);
const rel = (p) => path.join(SKILL_DIR, p);

/** Usage conseillé de chaque palette (une ligne). */
const USES = {
  mediterranee: 'mer Égée, marbre, oliviers ; été, midi',
  gameboy: 'quatre verts de console portable ; 160×144, scènes 2D rétro',
  pico8: 'console imaginaire PICO-8 ; arcade, couleurs vives',
  nuit: 'bleus nocturnes, lune, fenêtres chaudes',
  desert: 'sable, ocres, ciel chaud ; souks, dunes',
  neige: 'blancs bleutés, sapins, lumières chaudes ; hiver',
  ff: 'bleus profonds, or et magenta de cristal ; aventure façon JRPG',
  cyberpunk: 'magenta, cyan, violet ; néons, nuit pluvieuse',
  automne: 'roux, ocres, verts passés ; fermes, forêts',
  printemps: 'verts tendres, roses, ciel pâle ; pastels',
  abysses: 'bleus profonds, cyan, corail ; sous-marin',
  volcan: 'noirs, rouges, orangés ; lave',
  aurore: 'nuit polaire, verts et violets d\'aurore',
  foret: 'verts profonds, champignons lumineux ; féerie',
  orage: 'gris bleus, éclairs jaunes ; tempête',
  braise: 'noirs chauds, orangés, rouges ; feu, forge',
  cga: 'quatre couleurs CGA ; PC des années 1980',
  macintosh: 'noir et blanc ; tout passe par les motifs de trame',
  vapeur: 'sépia ; XIXe siècle, gravure, halftone',
  phosphore: 'verts de phosphore ; terminal, CRT',
  tropique: 'turquoise, sable, couchant ; Caraïbes',
  jungle: 'verts saturés, pierre moussue, aras',
  lune: 'gris lunaires, noir, Terre bleue ; espace',
  riziere: 'verts d\'eau, terre, ciel humide',
  kermesse: 'nuit violette, ampoules, néons ; fête foraine',
  himalaya: 'neiges, ocres, rouge de monastère, ciel cobalt',
  acier: 'gris acier, laiton, ciel art déco',
  marais: 'verts olive, brume, lucioles ; bayou',
  nil: 'sable, turquoise, or ; Égypte antique',
  tulipes: 'rouges, jaunes, verts francs ; champs, pétales',
  pluie: 'gris bleus, lanternes chaudes ; averse',
  banquise: 'bleus glacés, orange de base polaire',
  brume: 'gris doux, rouge des cabanes ; port à l\'aube',
  venise: 'ocres, rouges, eau verte ; canaux',
  mine: 'noirs, lave orange, cristaux cyan ; souterrain',
  fjord: 'soleil de minuit rose et or, bleus froids',
  serre: 'verts de serre, verre, rose ; botanique',
};

function replaceBetween(text, start, end, body) {
  const a = text.indexOf(start), b = text.indexOf(end);
  if (a < 0 || b < a) throw new Error('marqueurs introuvables : ' + start);
  return text.slice(0, a + start.length) + '\n' + body + '\n' + text.slice(b);
}

function palettesDoc(D) {
  const rows = Object.entries(D.PALETTES).map(([name, p]) =>
    `| \`${name}\` | ${p.label} | ${p.colors.length} : ${p.colors.map((c) => '`' + c + '`').join(' ')} | ${USES[name] || ''} |`);
  const file = rel('references/palettes.md');
  const md = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, replaceBetween(md, '<!-- palettes:début (généré par scripts/docs.mjs) -->', '<!-- palettes:fin -->', rows.join('\n')));
  return rows.length;
}

function palettesImage(D) {
  const list = Object.entries(D.PALETTES);
  const sw = 22, gap = 2, labelW = 230, rowH = 30, cols = 2, pad = 16;
  const colW = labelW + 16 * (sw + gap) + 24;
  const rows = Math.ceil(list.length / cols);
  const W = pad * 2 + cols * colW, H = pad * 2 + rows * rowH;
  const img = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) img.set([11, 12, 18, 255], i * 4);
  list.forEach(([name, p], i) => {
    const x0 = pad + Math.floor(i / rows) * colW, y0 = pad + (i % rows) * rowH;
    drawText(img, W, H, p.label.toUpperCase(), x0, y0 + 7, 2, [244, 239, 225]);
    const pal = D.palette(name);
    pal.rgb.forEach((c, j) => {
      const x = x0 + labelW + j * (sw + gap);
      for (let y = y0; y < y0 + sw; y++) for (let xx = x; xx < x + sw; xx++) {
        const o = (y * W + xx) * 4;
        img[o] = Math.round(c[0] * 255); img[o + 1] = Math.round(c[1] * 255); img[o + 2] = Math.round(c[2] * 255);
      }
    });
  });
  fs.writeFileSync(rel('references/palettes.png'), encodePNG(W, H, img));
}

function catalogDoc() {
  const C = require(rel('examples/catalog.js'));
  const dio = C.filter((e) => e.category === 'diorama'), rest = C.filter((e) => e.category !== 'diorama');
  const esc = (s) => String(s == null ? '' : s).replace(/\|/g, '\\|');
  const out = [
    '# Catalogue des exemples',
    '',
    `${C.length} pages autonomes dans \`examples/\` : ${dio.length} dioramas 3D et ${rest.length} autres exemples. Généré depuis \`examples/catalog.js\` par \`node scripts/docs.mjs\`.`,
    '',
    'Ouvrir `index.html` pour la galerie ; chaque page se lance seule (double-clic, `file://`). Touches : `1`–`6` rendus, `A` algorithme, `P` palette, `Espace` pause.',
    '',
    '## Dioramas',
    '',
    '| N° | Titre | Lieu · époque | Saison · heure | Humeur | Composition | Palette | Vies | Technique |',
    '|---|---|---|---|---|---|---|---|---|',
    ...dio.map((e) => `| ${e.id.slice(0, 2)} | [${esc(e.title)}](examples/${e.file}) | ${esc(e.place)} · ${esc(e.era)} | ${esc(e.season)} · ${esc(e.time)} | ${esc(e.mood)} | ${esc(e.layout)} | \`${e.palette}\` | ${esc(e.lives.join(', '))} | ${esc(e.technique)} |`),
    '',
    '## Autres exemples',
    '',
    '| N° | Titre | Thème | Rendu | Palette | Ce qu\'on voit | Technique |',
    '|---|---|---|---|---|---|---|',
    ...rest.map((e) => `| ${e.id.slice(0, 2)} | [${esc(e.title)}](examples/${e.file}) | ${esc(e.category)} | ${e.kind === 'diorama' ? '3D' : '2D'} · ${e.mode} | \`${e.palette}\` | ${esc(e.desc)} ${e.lives.length ? '(' + esc(e.lives.join(', ')) + ')' : ''} | ${esc(e.technique)} |`),
    '',
  ];
  fs.writeFileSync(rel('CATALOG.md'), out.join('\n'));
  return C.length;
}

const D = loadEngine();
const np = palettesDoc(D);
palettesImage(D);
const nc = catalogDoc();
process.stdout.write(`palettes : ${np} (references/palettes.md, palettes.png) · catalogue : ${nc} exemples (CATALOG.md)\n`);
