// Metadata for the demo site in docs/: the <head> of the gallery and of each example page
// (title, description, canonical URL, Open Graph, Twitter card, JSON-LD), sitemap.xml and robots.txt.
// Pure functions of the catalog, so tools/build-site.mjs --check keeps them in sync.

export const SITE_URL = 'https://nicolasbataille.github.io/dithering-animation-skill/';
export const REPO_URL = 'https://github.com/NicolasBataille/dithering-animation-skill';
export const SOCIAL_IMAGE = 'social.png';
const SOCIAL_SIZE = { w: 1280, h: 640 };

const TITLE = 'Dithering animation · an agent skill for looping dithered HTML animations';
const DESCRIPTION = 'An agent skill for Claude Code and other coding agents that makes looping dithered animations '
  + 'as standalone HTML pages: tilt-shift 3D dioramas, pixel-art scenes, ASCII and glyph scenes, retro site backgrounds. '
  + '70 examples, Bayer, blue noise, CRT, 39 palettes.';
const KEYWORDS = ['dithering', 'pixel art', 'ASCII art', 'retro', 'CRT', 'tilt-shift', 'diorama', 'generative art',
  'animated background', 'canvas', 'WebGL', 'Three.js', 'agent skill', 'Claude Code'];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Width and height of a PNG, read from its IHDR chunk. */
export function pngSize(buf) {
  const sig = '89504e470d0a1a0a';
  if (buf.length < 24 || buf.subarray(0, 8).toString('hex') !== sig) throw new Error('not a PNG');
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

function shareTags({ title, description, url, image, size, alt, type }) {
  return [
    `<meta name="description" content="${esc(description)}">`,
    `<link rel="canonical" href="${url}">`,
    `<meta property="og:type" content="${type}">`,
    '<meta property="og:site_name" content="dithering-animation">',
    `<meta property="og:url" content="${url}">`,
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(description)}">`,
    `<meta property="og:image" content="${image}">`,
    `<meta property="og:image:width" content="${size.w}">`,
    `<meta property="og:image:height" content="${size.h}">`,
    `<meta property="og:image:alt" content="${esc(alt)}">`,
    '<meta name="twitter:card" content="summary_large_image">',
    `<meta name="twitter:title" content="${esc(title)}">`,
    `<meta name="twitter:description" content="${esc(description)}">`,
    `<meta name="twitter:image" content="${image}">`,
    `<meta name="twitter:image:alt" content="${esc(alt)}">`,
  ];
}

/** JSON-LD for the gallery: the repository as a SoftwareSourceCode. `<` is escaped so it cannot close the script. */
export function jsonLd() {
  const data = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareSourceCode',
    name: 'dithering-animation',
    description: DESCRIPTION,
    url: SITE_URL,
    codeRepository: REPO_URL,
    programmingLanguage: ['JavaScript', 'HTML', 'GLSL'],
    runtimePlatform: 'Web browser',
    license: 'https://opensource.org/licenses/MIT',
    author: { '@type': 'Person', name: 'Nicolas Bataille' },
    image: SITE_URL + SOCIAL_IMAGE,
    keywords: KEYWORDS.join(', '),
  };
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
}

/** Everything that replaces the gallery's <title>. */
export function indexHead() {
  return [
    `<title>${esc(TITLE)}</title>`,
    '<meta name="theme-color" content="#0b0c12">',
    ...shareTags({
      title: TITLE, description: DESCRIPTION, url: SITE_URL, type: 'website',
      image: SITE_URL + SOCIAL_IMAGE, size: SOCIAL_SIZE,
      alt: 'A dithered island temple, seen from above like a scale model',
    }),
    jsonLd(),
  ].join('\n');
}

function kindLabel(e) {
  if (e.kind === 'diorama') return '3D diorama';
  if (e.category === 'abstract') return 'site background';
  return '2D scene';
}

export const exampleUrl = (e) => SITE_URL + 'examples/' + e.file;
export const posterPath = (e) => 'captures/' + e.id + '.png';

/** Description of one example page, from its catalog entry. */
export function exampleDescription(e) {
  return `${e.desc} A looping dithered ${kindLabel(e)} in the ${e.palette} palette, `
    + 'one HTML page made with the dithering-animation agent skill.';
}

/** Tags inserted after an example page's <title>; posterSize is the size of its gallery poster. */
export function exampleHead(e, posterSize) {
  return shareTags({
    title: `${e.title} · dithered ${kindLabel(e)}`, description: exampleDescription(e), url: exampleUrl(e), type: 'article',
    image: SITE_URL + posterPath(e), size: posterSize, alt: `${e.title}: ${e.desc}`,
  }).join('\n');
}

export function rewriteExample(html, e, posterSize) {
  const m = /<title>[^<]*<\/title>/.exec(html);
  if (!m) throw new Error(`${e.file} has no <title>`);
  return html.replace(m[0], m[0] + '\n' + exampleHead(e, posterSize));
}

/** Gallery first, then every example page (redirects are left out). */
export function sitemap(entries) {
  const urls = [SITE_URL, ...entries.map(exampleUrl)];
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls.map((u) => `  <url><loc>${esc(u)}</loc></url>`),
    '</urlset>',
    '',
  ].join('\n');
}

export function robots() {
  return ['User-agent: *', 'Allow: /', '', `Sitemap: ${SITE_URL}sitemap.xml`, ''].join('\n');
}
