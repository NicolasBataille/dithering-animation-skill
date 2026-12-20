// Tests for what makes the skill findable: site metadata (tools/site-meta.mjs), sitemap and robots in docs/,
// the Claude Code plugin manifests in .claude-plugin/ and the SKILL.md frontmatter they point at.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { catalog } from './build-site.mjs';
import {
  SITE_URL, pngSize, jsonLd, exampleHead, exampleDescription, rewriteExample, sitemap, robots,
} from './site-meta.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOCS = path.join(ROOT, 'docs');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const json = (p) => JSON.parse(read(p));
const entries = catalog();

function frontmatter(md) {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(md);
  assert.ok(m, 'SKILL.md starts with a frontmatter block');
  return Object.fromEntries(m[1].split('\n').map((l) => /^(\w+):\s*(.*)$/.exec(l)).filter(Boolean).map((x) => [x[1], x[2]]));
}

test('pngSize reads the IHDR chunk and refuses other files', () => {
  assert.deepEqual(pngSize(fs.readFileSync(path.join(ROOT, 'social-preview.png'))), { w: 1280, h: 640 });
  assert.throws(() => pngSize(Buffer.from('GIF89a, not a png at all')), /not a PNG/);
});

test('the social preview at the root is a 1280 × 640 PNG and the site serves the same file', () => {
  const root = fs.readFileSync(path.join(ROOT, 'social-preview.png'));
  assert.deepEqual(pngSize(root), { w: 1280, h: 640 });
  assert.ok(root.equals(fs.readFileSync(path.join(DOCS, 'social.png'))));
});

test('example head: description, canonical URL, Open Graph and Twitter, share image is the poster', () => {
  const e = entries.find((x) => x.id === '38-koi-pond');
  const head = exampleHead(e, { w: 320, h: 180 });
  assert.match(head, new RegExp(`<link rel="canonical" href="${SITE_URL}examples/38-koi-pond.html">`));
  assert.match(head, new RegExp(`<meta property="og:image" content="${SITE_URL}captures/38-koi-pond.png">`));
  assert.match(head, /<meta property="og:image:width" content="320">/);
  for (const tag of ['og:title', 'og:description', 'og:url', 'twitter:card', 'twitter:title', 'twitter:image']) assert.match(head, new RegExp(`"${tag}"`));
  assert.match(head, /<meta name="description" content="Koi under the lily pads/);
});

test('every example description is plain text of a sensible length', () => {
  for (const e of entries) {
    const d = exampleDescription(e);
    assert.ok(d.length >= 80 && d.length <= 300, `${e.id}: ${d.length} characters`);
    assert.doesNotMatch(d, /undefined/);
  }
});

test('rewriteExample keeps the page title and adds the tags after it, escaping quotes', () => {
  const e = { ...entries[0], desc: 'A "quoted" <b>desc</b>.' };
  const out = rewriteExample('<head><title>T</title></head><body></body>', e, { w: 480, h: 270 });
  assert.match(out, /^<head><title>T<\/title>\n<meta name="description"/);
  assert.match(out, /A &quot;quoted&quot; &lt;b&gt;desc&lt;\/b&gt;\./);
  assert.throws(() => rewriteExample('<head></head>', e, { w: 1, h: 1 }), /no <title>/);
});

test('JSON-LD describes the repository as SoftwareSourceCode and cannot close its script early', () => {
  const tag = jsonLd();
  const data = JSON.parse(/<script type="application\/ld\+json">([\s\S]*)<\/script>/.exec(tag)[1]);
  assert.equal(data['@type'], 'SoftwareSourceCode');
  assert.equal(data.codeRepository, 'https://github.com/NicolasBataille/dithering-animation-skill');
  assert.equal(data.url, SITE_URL);
  assert.doesNotMatch(tag.slice(0, -'</script>'.length), /<\//);
});

test('sitemap lists the gallery and every example once, as absolute URLs that exist in docs/', () => {
  const xml = fs.readFileSync(path.join(DOCS, 'sitemap.xml'), 'utf8');
  assert.equal(xml, sitemap(entries));
  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">\n/);
  assert.match(xml, /<\/urlset>\n$/);
  const locs = [...xml.matchAll(/<url><loc>([^<]+)<\/loc><\/url>/g)].map((m) => m[1]);
  assert.equal(xml.match(/<url>/g).length, locs.length, 'every <url> holds one <loc>');
  assert.equal(locs.length, entries.length + 1);
  assert.equal(new Set(locs).size, locs.length);
  for (const u of locs) {
    assert.ok(u.startsWith(SITE_URL), u);
    const rel = u.slice(SITE_URL.length) || 'index.html';
    assert.ok(fs.existsSync(path.join(DOCS, rel)), rel);
  }
});

test('robots.txt allows everything and points at the sitemap', () => {
  assert.equal(fs.readFileSync(path.join(DOCS, 'robots.txt'), 'utf8'), robots());
  assert.match(robots(), /^User-agent: \*\nAllow: \/\n/);
  assert.match(robots(), new RegExp(`Sitemap: ${SITE_URL}sitemap.xml`));
});

test('the gallery head carries the JSON-LD and the canonical URL', () => {
  const html = fs.readFileSync(path.join(DOCS, 'index.html'), 'utf8');
  assert.match(html, /<script type="application\/ld\+json">/);
  assert.match(html, new RegExp(`<link rel="canonical" href="${SITE_URL}">`));
});

test('SKILL.md frontmatter: a name the installers accept and a description within the 1024-character limit', () => {
  const fm = frontmatter(read('dithering-animation/SKILL.md'));
  assert.equal(fm.name, 'dithering-animation');
  assert.match(fm.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.ok(fm.description.length > 200 && fm.description.length <= 1024, `${fm.description.length} characters`);
  assert.doesNotMatch(fm.description, /[<>]/, 'no angle brackets in the description');
  assert.doesNotMatch(fm.description, /: | #/, 'a plain YAML scalar: ": " or " #" would break strict parsers');
});

test('plugin manifest: kebab-case name, the skill folder it lists holds SKILL.md', () => {
  const p = json('.claude-plugin/plugin.json');
  assert.equal(p.name, 'dithering-animation');
  assert.match(p.version, /^\d+\.\d+\.\d+$/);
  assert.ok(p.description && p.author?.name && p.license === 'MIT');
  assert.ok(Array.isArray(p.skills) && p.skills.length > 0);
  for (const s of p.skills) {
    assert.match(s, /^\.\//, 'component paths start with ./');
    assert.ok(fs.existsSync(path.join(ROOT, s, 'SKILL.md')), s);
  }
});

test('marketplace: owner, one plugin at the repository root matching the plugin manifest', () => {
  const m = json('.claude-plugin/marketplace.json');
  const p = json('.claude-plugin/plugin.json');
  assert.match(m.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.doesNotMatch(m.name, /^(claude|anthropic)/, 'reserved prefixes');
  assert.ok(m.owner?.name && m.description);
  assert.equal(m.plugins.length, 1);
  const [entry] = m.plugins;
  assert.equal(entry.name, p.name);
  assert.equal(entry.version, p.version);
  assert.equal(entry.source, './');
  assert.ok(entry.description);
});

test('plugin version follows the latest released version in the CHANGELOG', () => {
  const released = /^## (\d+\.\d+\.\d+) /m.exec(read('CHANGELOG.md'))[1];
  assert.equal(json('.claude-plugin/plugin.json').version, released);
});
