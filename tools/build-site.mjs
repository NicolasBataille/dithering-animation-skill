#!/usr/bin/env node
// Builds the GitHub Pages site into _site/: the skill's gallery (index.html), the engine,
// the examples, one thumbnail per example and the social card. Only the gallery's <head>
// is changed (title, description, Open Graph, Twitter); everything else is copied as is.
//
//   node tools/build-site.mjs            -> _site/
//   node tools/build-site.mjs --out dir
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKILL = path.join(ROOT, 'dithering-animation');
const THUMBS = path.join(ROOT, 'assets', 'thumbs');
const SOCIAL = path.join(ROOT, 'assets', 'social.png');

export const SITE_URL = 'https://nicolasbataille.github.io/dithering-animation-skill/';
const TITLE = 'Dithering animation · a skill for coding agents';
const DESCRIPTION = 'Looping dithered animations as standalone HTML pages: tilt-shift 3D dioramas, '
  + 'pixel-art scenes and quiet site backgrounds. 67 examples, Bayer, blue noise, 37 palettes.';

const COPY = ['index.html', 'engine', 'examples'];

function head() {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const image = SITE_URL + 'social.png';
  return [
    `<title>${esc(TITLE)}</title>`,
    `<meta name="description" content="${esc(DESCRIPTION)}">`,
    `<link rel="canonical" href="${SITE_URL}">`,
    '<meta name="theme-color" content="#0b0c12">',
    '<meta property="og:type" content="website">',
    `<meta property="og:url" content="${SITE_URL}">`,
    `<meta property="og:title" content="${esc(TITLE)}">`,
    `<meta property="og:description" content="${esc(DESCRIPTION)}">`,
    `<meta property="og:image" content="${image}">`,
    '<meta property="og:image:width" content="1280">',
    '<meta property="og:image:height" content="640">',
    '<meta property="og:image:alt" content="A dithered island temple, seen from above like a scale model">',
    '<meta name="twitter:card" content="summary_large_image">',
    `<meta name="twitter:title" content="${esc(TITLE)}">`,
    `<meta name="twitter:description" content="${esc(DESCRIPTION)}">`,
    `<meta name="twitter:image" content="${image}">`,
  ].join('\n');
}

export function rewriteHead(html) {
  if (!/<title>[^<]*<\/title>/.test(html)) throw new Error('index.html has no <title> to replace');
  return html.replace(/<title>[^<]*<\/title>/, head());
}

function catalog() {
  const src = fs.readFileSync(path.join(SKILL, 'examples', 'catalog.js'), 'utf8');
  const root = {};
  new Function('window', src)(root);
  return root.DITHER_CATALOG;
}

export function build(out) {
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  for (const item of COPY) fs.cpSync(path.join(SKILL, item), path.join(out, item), { recursive: true });
  fs.writeFileSync(path.join(out, 'index.html'), rewriteHead(fs.readFileSync(path.join(SKILL, 'index.html'), 'utf8')));

  // The gallery looks for captures/<id>.png first: serving thumbnails there avoids a 404 per card.
  const missing = [];
  fs.mkdirSync(path.join(out, 'captures'));
  for (const e of catalog()) {
    const src = path.join(THUMBS, e.id + '.png');
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(out, 'captures', e.id + '.png'));
    else missing.push(e.id);
  }
  if (missing.length) throw new Error('missing thumbnails in assets/thumbs: ' + missing.join(', '));
  fs.copyFileSync(SOCIAL, path.join(out, 'social.png'));
  fs.writeFileSync(path.join(out, '.nojekyll'), '');
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--out');
  const out = path.resolve(i > 0 ? process.argv[i + 1] : path.join(ROOT, '_site'));
  try {
    build(out);
    process.stdout.write(`site -> ${path.relative(process.cwd(), out) || '.'}\n`);
  } catch (err) {
    process.stderr.write(`build-site: ${err.message}\n`);
    process.exitCode = 1;
  }
}
