#!/usr/bin/env node
// Builds the GitHub Pages site into docs/ (served from the main branch, no workflow):
// the skill's gallery (index.html), the engine, the examples and the social card.
// The gallery posters live in docs/captures/ (made by tools/gallery-posters.mjs) and are kept.
// So are the redirect pages in docs/examples/ left at the addresses of renamed examples
// (marked by <meta name="moved-to">): links shared before a rename keep working.
// Only the gallery's <head> is changed (title, description, Open Graph, Twitter).
//
//   node tools/build-site.mjs            rebuild docs/
//   node tools/build-site.mjs --check    exit 1 if docs/ differs from the skill
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKILL = path.join(ROOT, 'dithering-animation');
export const DOCS = path.join(ROOT, 'docs');
const SOCIAL = path.join(ROOT, 'assets', 'social.png');

export const SITE_URL = 'https://nicolasbataille.github.io/dithering-animation-skill/';
const TITLE = 'Dithering animation · a skill for coding agents';
const DESCRIPTION = 'Looping dithered animations as standalone HTML pages: tilt-shift 3D dioramas, '
  + 'pixel-art scenes, glyph scenes and quiet site backgrounds. 70 examples, Bayer, blue noise, 39 palettes.';

const COPY = ['engine', 'examples'];
const KEEP = 'captures';
const EXAMPLES = 'examples';
const MOVED = /<meta name="moved-to" content="([\w-]+\.html)">/;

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

export function catalog(dir = path.join(SKILL, 'examples')) {
  const root = {};
  new Function('window', fs.readFileSync(path.join(dir, 'catalog.js'), 'utf8'))(root);
  return root.DITHER_CATALOG;
}

/** A page that sends the old address of a renamed example to its new one (same folder). */
export function redirectPage(target) {
  if (!/^[\w-]+\.html$/.test(target)) throw new Error(`bad redirect target: ${target}`);
  const url = SITE_URL + EXAMPLES + '/' + target;
  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    `<meta name="moved-to" content="${target}">`,
    `<meta http-equiv="refresh" content="0; url=${target}">`,
    `<link rel="canonical" href="${url}">`,
    '<title>Moved</title>',
    `<script>location.replace(${JSON.stringify(target)} + location.search + location.hash);</script>`,
    '</head>',
    `<body><p>This example has moved to <a href="${target}">${target}</a>.</p></body>`,
    '</html>',
    '',
  ].join('\n');
}

/** Target of a redirect page, or null for any other page. */
export function redirectTarget(html) {
  const m = MOVED.exec(html);
  return m ? m[1] : null;
}

/** Redirect pages in <site>/examples/: [{ name, html, target }]. */
export function redirects(site) {
  const dir = path.join(site, EXAMPLES);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((n) => n.endsWith('.html')).flatMap((name) => {
    const html = fs.readFileSync(path.join(dir, name), 'utf8');
    const target = redirectTarget(html);
    return target ? [{ name, html, target }] : [];
  });
}

/** Writes every generated file of the site into out (captures/ and redirect pages are left alone). */
export function build(out) {
  fs.mkdirSync(out, { recursive: true });
  const moved = redirects(out);
  for (const name of fs.readdirSync(out)) if (name !== KEEP) fs.rmSync(path.join(out, name), { recursive: true, force: true });
  for (const item of COPY) fs.cpSync(path.join(SKILL, item), path.join(out, item), { recursive: true });
  for (const r of moved) {
    const file = path.join(out, EXAMPLES, r.name);
    if (!fs.existsSync(file)) fs.writeFileSync(file, r.html);
  }
  fs.writeFileSync(path.join(out, 'index.html'), rewriteHead(fs.readFileSync(path.join(SKILL, 'index.html'), 'utf8')));
  fs.copyFileSync(SOCIAL, path.join(out, 'social.png'));
  fs.writeFileSync(path.join(out, '.nojekyll'), '');
  return out;
}

function files(dir, base = dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) files(p, base, out);
    else out.push(path.relative(base, p));
  }
  return out;
}

/** Differences between docs/ and a fresh build, missing posters, broken redirects. Empty when in sync. */
export function check(docs = DOCS) {
  const fresh = build(fs.mkdtempSync(path.join(os.tmpdir(), 'site-')));
  try {
    const moved = redirects(docs);
    const kept = new Set(moved.map((r) => path.join(EXAMPLES, r.name)));
    const a = files(docs).filter((f) => !f.startsWith(KEEP + path.sep) && !kept.has(f)).sort();
    const b = files(fresh).sort();
    const diffs = [];
    for (const r of moved) {
      const page = path.join(EXAMPLES, r.name);
      if (b.includes(page)) diffs.push(`redirect hides a page: docs/${page}`);
      if (!b.includes(path.join(EXAMPLES, r.target))) diffs.push(`redirect to a missing page: docs/${page} -> ${r.target}`);
      else if (r.html !== redirectPage(r.target)) diffs.push(`out of date redirect: docs/${page}`);
    }
    for (const f of new Set([...a, ...b])) {
      if (!a.includes(f)) diffs.push('missing in docs/: ' + f);
      else if (!b.includes(f)) diffs.push('stale in docs/: ' + f);
      else if (!fs.readFileSync(path.join(docs, f)).equals(fs.readFileSync(path.join(fresh, f)))) diffs.push('out of date: docs/' + f);
    }
    for (const e of catalog()) {
      if (!fs.existsSync(path.join(docs, KEEP, e.id + '.png'))) diffs.push(`missing poster: docs/${KEEP}/${e.id}.png`);
    }
    return diffs;
  } finally {
    fs.rmSync(fresh, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.includes('--check')) {
      const diffs = check();
      for (const d of diffs) process.stdout.write(d + '\n');
      process.stdout.write(diffs.length ? 'docs/ is out of date: run node tools/build-site.mjs\n' : 'docs/ is up to date\n');
      process.exitCode = diffs.length ? 1 : 0;
    } else {
      build(DOCS);
      process.stdout.write('site -> docs/\n');
    }
  } catch (err) {
    process.stderr.write(`build-site: ${err.message}\n`);
    process.exitCode = 1;
  }
}
