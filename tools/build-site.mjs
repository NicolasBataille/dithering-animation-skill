#!/usr/bin/env node
// Builds the GitHub Pages site into docs/ (served from the main branch, no workflow):
// the skill's gallery (index.html), the engine, the examples and the social card.
// The gallery posters live in docs/captures/ (made by tools/gallery-posters.mjs) and are kept.
// So are the redirect pages in docs/examples/ left at the addresses of renamed examples
// (marked by <meta name="moved-to">): links shared before a rename keep working.
// Only the <head> of the gallery and of each example page is changed (title, description, canonical URL,
// Open Graph, Twitter, JSON-LD: tools/site-meta.mjs); sitemap.xml and robots.txt are written next to them.
//
//   node tools/build-site.mjs            rebuild docs/
//   node tools/build-site.mjs --check    exit 1 if docs/ differs from the skill
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SITE_URL, SOCIAL_IMAGE, pngSize, rewriteExample, sitemap, robots, indexHead } from './site-meta.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKILL = path.join(ROOT, 'dithering-animation');
export const DOCS = path.join(ROOT, 'docs');

const SOCIAL = path.join(ROOT, 'social-preview.png');

const COPY = ['engine', 'examples'];
const KEEP = 'captures';
const EXAMPLES = 'examples';
const MOVED = /<meta name="moved-to" content="([\w-]+\.html)">/;

export { SITE_URL };

export function rewriteHead(html) {
  if (!/<title>[^<]*<\/title>/.test(html)) throw new Error('index.html has no <title> to replace');
  return html.replace(/<title>[^<]*<\/title>/, indexHead());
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

/** Size of an example's gallery poster (the share image of its page); the posters are not rebuilt here. */
function posterSize(e) {
  const file = path.join(DOCS, KEEP, e.id + '.png');
  if (!fs.existsSync(file)) throw new Error(`missing poster ${path.relative(ROOT, file)}: run node tools/gallery-posters.mjs ${e.id}`);
  return pngSize(fs.readFileSync(file));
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
  const entries = catalog();
  for (const e of entries) {
    const file = path.join(out, EXAMPLES, e.file);
    fs.writeFileSync(file, rewriteExample(fs.readFileSync(file, 'utf8'), e, posterSize(e)));
  }
  fs.writeFileSync(path.join(out, 'sitemap.xml'), sitemap(entries));
  fs.writeFileSync(path.join(out, 'robots.txt'), robots());
  fs.copyFileSync(SOCIAL, path.join(out, SOCIAL_IMAGE));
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
