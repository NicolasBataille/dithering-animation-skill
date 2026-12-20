#!/usr/bin/env node
// Checks that every relative link and image resolves to a file:
//   - Markdown at the root and in the skill (README, CHANGELOG, SKILL.md, references/, CATALOG.md);
//   - HTML of the site in docs/, including the previews and pages the gallery loads at run time.
// Absolute URLs are only allowed in the site's <head> (canonical, Open Graph) and in Markdown.
//
//   node tools/build-site.mjs && node tools/check-links.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = path.join(ROOT, 'docs');
const SKIP_DIRS = new Set(['.git', '.github', 'node_modules', 'docs', 'preview', 'captures', '.claude']);

function walk(dir, keep, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(path.join(dir, e.name), keep, out); }
    else if (keep(e.name)) out.push(path.join(dir, e.name));
  }
  return out;
}

const isExternal = (u) => /^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(u);

export function markdownLinks(text) {
  const noCode = text.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
  const links = [];
  for (const m of noCode.matchAll(/!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) links.push(m[1]);
  for (const m of noCode.matchAll(/<(?:img|a|source)\b[^>]*?\s(?:src|href|srcset)="([^"]+)"/g)) links.push(m[1]);
  return links;
}

export function htmlLinks(text) {
  const body = text.replace(/<head>[\s\S]*?<\/head>/, (h) => h.replace(/<meta[^>]*>|<link rel="canonical"[^>]*>/g, ''));
  const noScripts = body.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, (s) => s.replace(/>[\s\S]*<\/script>/, '></script>'));
  return [...noScripts.matchAll(/\s(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
}

function resolveAll(file, links, problems) {
  for (const raw of links) {
    if (isExternal(raw)) continue;
    const clean = decodeURI(raw.split('#')[0].split('?')[0]);
    if (!clean) continue;
    if (clean.startsWith('/')) { problems.push(`${rel(file)}: root-absolute link ${raw} breaks under a sub-path`); continue; }
    const target = path.resolve(path.dirname(file), clean);
    if (!fs.existsSync(target)) problems.push(`${rel(file)}: ${raw} not found`);
  }
}

const rel = (f) => path.relative(ROOT, f);

function checkSiteRuntime(problems) {
  const root = {};
  new Function('window', fs.readFileSync(path.join(SITE, 'examples', 'catalog.js'), 'utf8'))(root);
  for (const e of root.DITHER_CATALOG) {
    for (const p of ['examples/' + e.file, 'captures/' + e.id + '.png']) {
      if (!fs.existsSync(path.join(SITE, p))) problems.push(`docs: gallery needs ${p}`);
    }
  }
  const index = fs.readFileSync(path.join(SITE, 'index.html'), 'utf8');
  for (const tag of ['og:title', 'og:description', 'og:image', 'twitter:card', 'twitter:image']) {
    if (!index.includes(`"${tag}"`)) problems.push(`docs/index.html: missing ${tag}`);
  }
  for (const f of ['social.png', 'sitemap.xml', 'robots.txt']) if (!fs.existsSync(path.join(SITE, f))) problems.push(`docs: ${f} missing`);
}

function main() {
  const problems = [];
  const md = walk(ROOT, (n) => n.endsWith('.md'));
  for (const f of md) resolveAll(f, markdownLinks(fs.readFileSync(f, 'utf8')), problems);
  let html = [];
  if (fs.existsSync(SITE)) {
    html = walk(SITE, (n) => n.endsWith('.html'));
    for (const f of html) resolveAll(f, htmlLinks(fs.readFileSync(f, 'utf8')), problems);
    checkSiteRuntime(problems);
  } else {
    problems.push('docs/ not found: run node tools/build-site.mjs first');
  }
  for (const p of problems) process.stdout.write(p + '\n');
  process.stdout.write(`${md.length} Markdown files, ${html.length} HTML pages: ${problems.length ? problems.length + ' broken' : 'all links resolve'}\n`);
  process.exitCode = problems.length ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
