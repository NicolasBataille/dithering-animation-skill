/*!
 * dither.js 1.0.0 — dithered animation engine (Three.js r180, global THREE)
 * Shader passes: dither (Bayer 2/4/8, blue noise), CMYK halftone, CRT, 2x4 braille,
 * half blocks, ASCII; tilt-shift; palettes; seekable loop; render mode switcher.
 * CPU path: error-diffusion dithering (Floyd-Steinberg, Atkinson), 2D framebuffer, bitmap font.
 * Classic script (no ES module): works from file:// as well as from a static host.
 * MIT licence.
 */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  root.Dither = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const VERSION = '1.0.0';
  const HAS_DOM = typeof window !== 'undefined' && typeof document !== 'undefined';
  const HEADLESS = !HAS_DOM || root.DITHER_HEADLESS === true;
  const TAU = Math.PI * 2;
  const MODES = ['dither', 'halftone', 'crt', 'braille', 'blocks', 'ascii'];
  const MODE_LABELS = { dither: 'DITHER', halftone: 'HALFTONE', crt: 'CRT', braille: 'BRAILLE', blocks: 'BLOCKS', ascii: 'ASCII' };
  const ALGOS = ['bayer8', 'bayer4', 'bayer2', 'blue', 'floyd', 'atkinson', 'none'];
  const ALGO_LABELS = { bayer8: 'BAYER 8', bayer4: 'BAYER 4', bayer2: 'BAYER 2', blue: 'BLUE NOISE', floyd: 'FLOYD', atkinson: 'ATKINSON', none: 'NONE' };
  const PAL_MAX = 32;

  /* ------------------------------------------------------------------- math */
  const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
  const lerp = (a, b, t) => a + (b - a) * t;
  const fract = (x) => x - Math.floor(x);
  const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const ease = {
    linear: (t) => t,
    inOutSine: (t) => 0.5 - 0.5 * Math.cos(Math.PI * t),
    inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
    outCubic: (t) => 1 - Math.pow(1 - t, 3),
    inCubic: (t) => t * t * t,
    outBack: (t) => { const c = 1.70158; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); },
    smoother: (t) => t * t * t * (t * (t * 6 - 15) + 10),
    // Ease-out family for things that are thrown and brake (bursts, sparks, a sliding title).
    outQuad: (t) => 1 - (1 - t) * (1 - t),
    outQuart: (t) => 1 - Math.pow(1 - t, 4),
    outQuint: (t) => 1 - Math.pow(1 - t, 5),
    outExpo: (t) => (t >= 1 ? 1 : (1 - Math.pow(2, -10 * t)) / (1 - Math.pow(2, -10))),
    outCirc: (t) => Math.sqrt(Math.max(0, 1 - (t - 1) * (t - 1))),
    // Air drag: speed falls as e^(-k t). brake(k) is that path, rescaled to end at 1.
    brake: (k = 5) => (k <= 1e-6 ? (t) => t : (t) => (1 - Math.exp(-k * t)) / (1 - Math.exp(-k))),
  };
  // Motion with linear drag (a spark, a star of a burst), as a pure function of the age t.
  const motion = {
    // Distance covered at unit starting speed with drag k: (1 - e^(-k t)) / k, never past 1/k.
    drag: (t, k) => (k <= 1e-9 ? t : (1 - Math.exp(-k * t)) / k),
    // Offset [dx, dy] after t seconds, launched at (vx, vy), drag k, gravity g (y points down).
    // The fall tends to the terminal speed g / k: a burst opens fast, brakes, then drifts down.
    flight(t, vx, vy, k = 0, g = 0) {
      if (k <= 1e-9) return [vx * t, vy * t + 0.5 * g * t * t];
      const d = (1 - Math.exp(-k * t)) / k;
      return [vx * d, vy * d + (g / k) * (t - d)];
    },
  };

  function rng(seed = 1) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hash2(x, y, seed = 0) {
    let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 2246822519)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  function noise2(x, y, seed = 0) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed);
    const c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
    return lerp(lerp(a, b, u), lerp(c, d, u), v);
  }
  function fbm2(x, y, octaves = 4, seed = 0) {
    let s = 0, amp = 0.5, f = 1, norm = 0;
    for (let i = 0; i < octaves; i++) { s += amp * noise2(x * f, y * f, seed + i * 17); norm += amp; amp *= 0.5; f *= 2.03; }
    return s / norm;
  }
  // Noise that loops exactly: it is read along a circle travelled once per period.
  function loopNoise(phase, seed = 0, radius = 1.5) {
    const a = phase * TAU;
    return noise2(Math.cos(a) * radius + seed * 7.31, Math.sin(a) * radius + seed * 3.17, seed);
  }

  // Loop helpers: every motion is a function of t, periodic over `period`.
  function makeLoop(period) {
    const P = period > 0 ? period : 1;
    return {
      period: P,
      phase: (t) => fract(t / P),
      sin: (t, cycles = 1, offset = 0) => Math.sin(TAU * (cycles * t / P + offset)),
      cos: (t, cycles = 1, offset = 0) => Math.cos(TAU * (cycles * t / P + offset)),
      saw: (t, cycles = 1, offset = 0) => fract(cycles * t / P + offset),
      tri: (t, cycles = 1, offset = 0) => 1 - Math.abs(2 * fract(cycles * t / P + offset) - 1),
      wave: (t, cycles = 1, offset = 0) => 0.5 - 0.5 * Math.cos(TAU * (cycles * t / P + offset)),
      noise: (t, seed = 0, cycles = 1) => loopNoise(fract(cycles * t / P), seed),
      // Smoothed back-and-forth on [0,1]: 0 -> 1 -> 0 per cycle, without a jolt.
      pingpong: (t, cycles = 1, offset = 0) => ease.inOutSine(1 - Math.abs(2 * fract(cycles * t / P + offset) - 1)),
    };
  }

  /* ------------------------------------------------------------------ colour */
  const s2l = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  const l2s = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
  const colorCache = new Map();
  function parseColor(c) {
    if (Array.isArray(c)) {
      const big = c[0] > 1 || c[1] > 1 || c[2] > 1;
      return big ? [c[0] / 255, c[1] / 255, c[2] / 255] : [c[0], c[1], c[2]];
    }
    if (typeof c === 'number') return [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];
    if (typeof c === 'string') {
      const hit = colorCache.get(c);
      if (hit) return hit;
      let h = c.trim().replace('#', '');
      if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
      if (!/^[0-9a-fA-F]{6}$/.test(h)) throw new Error('Invalid colour: ' + c);
      const n = parseInt(h, 16);
      const out = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
      colorCache.set(c, out);
      return out;
    }
    if (c && typeof c.r === 'number') return [c.r, c.g, c.b];
    throw new Error('Invalid colour: ' + String(c));
  }
  function toHex(rgb) {
    return '#' + rgb.map((v) => Math.round(clamp(v) * 255).toString(16).padStart(2, '0')).join('');
  }
  function mixColor(a, b, t) {
    const A = parseColor(a), B = parseColor(b);
    return [lerp(A[0], B[0], t), lerp(A[1], B[1], t), lerp(A[2], B[2], t)];
  }
  function linToOklab(r, g, b) {
    let l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
    let m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
    let s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;
    l = Math.cbrt(Math.max(l, 0)); m = Math.cbrt(Math.max(m, 0)); s = Math.cbrt(Math.max(s, 0));
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
  }
  const srgbToOklab = (c) => linToOklab(s2l(c[0]), s2l(c[1]), s2l(c[2]));

  /* --------------------------------------------------------------- palettes */
  // Each palette runs from dark to light by family; 16 colours at most unless noted.
  const PALETTES = {
    mediterranean: { label: 'Mediterranean', colors: ['#0b1026', '#1c2a4a', '#234f7a', '#2f7fa6', '#4fb3c8', '#a8e0e0', '#f4efe1', '#d9c6a0', '#a8875a', '#6b4a33', '#3b2a22', '#2e4a2b', '#5c7a3a', '#9bb05a', '#c0392b', '#e8b04a'] },
    gameboy: { label: 'Game Boy', colors: ['#0f380f', '#306230', '#8bac0f', '#9bbc0f'] },
    pico8: { label: 'PICO-8', colors: ['#000000', '#1d2b53', '#7e2553', '#008751', '#ab5236', '#5f574f', '#c2c3c7', '#fff1e8', '#ff004d', '#ffa300', '#ffec27', '#00e436', '#29adff', '#83769c', '#ff77a8', '#ffccaa'] },
    night: { label: 'Night', colors: ['#04050d', '#0b1029', '#141d45', '#1f2e63', '#2d4682', '#46659f', '#6e8fbf', '#a9c1de', '#e4ecf5', '#f7d98b', '#e8a33d', '#b8642b', '#6b2f2a', '#2a3b33', '#3f5c4b', '#7a8f6a'] },
    desert: { label: 'Desert', colors: ['#1b0f0b', '#3d2016', '#6b3a20', '#9c5a2c', '#c7833c', '#e2ac5a', '#f1cf8b', '#fbedc7', '#fffaf0', '#9cc3d5', '#5e8fae', '#35546f', '#6f7d3a', '#475226', '#a3402b', '#e06d3b'] },
    snow: { label: 'Snow', colors: ['#0a0f1a', '#17233a', '#2a3d5e', '#40618c', '#6589b5', '#94b4d6', '#c6daee', '#eef5fc', '#ffffff', '#3b2a20', '#6e4b32', '#a8794e', '#263d30', '#41614b', '#b23a32', '#e7b65a'] },
    ff: { label: 'Crystal (FF)', colors: ['#05051a', '#0d0f3a', '#18216b', '#2537a3', '#3a5ad1', '#6f8ff0', '#b6c9ff', '#ffffff', '#fff0a8', '#f2c14e', '#c47f2a', '#7a4219', '#3d1f12', '#8c1f3b', '#d64b6a', '#7fe0c4'] },
    cyberpunk: { label: 'Cyberpunk', colors: ['#06020d', '#120626', '#240b45', '#3d0f6b', '#6a148f', '#a41fb0', '#ff2bd6', '#ff8ae6', '#2bf5ff', '#0aa8d6', '#0b5e8a', '#142c57', '#f9f871', '#ff9d2b', '#ff3860', '#e8e8ff'] },
    autumn: { label: 'Autumn', colors: ['#140b07', '#2e1710', '#4f2614', '#7a3a17', '#a8541c', '#d0782a', '#eba443', '#f6d07c', '#fff3d6', '#5b6b2e', '#3a4720', '#8c8f3c', '#7d2f22', '#b5452d', '#566d8c', '#a7b9c9'] },
    spring: { label: 'Spring', colors: ['#1a1420', '#3a2a3e', '#5e4560', '#8c6d86', '#c49bb5', '#f2c4d6', '#ffe4ee', '#fffaf7', '#3e5c3a', '#5f8a4a', '#97bd6a', '#d4e59b', '#5b4636', '#8f6f52', '#6fa3c7', '#c7e2f0'] },
    abyss: { label: 'Abyss', colors: ['#01040d', '#021025', '#04203f', '#073059', '#0b4878', '#106a96', '#1a92b5', '#3fc0d0', '#8de8e0', '#e0fff8', '#ff7b5c', '#ff4d6d', '#ffd166', '#7b3fa0', '#2b8a5e', '#5fd38d'] },
    volcano: { label: 'Volcano', colors: ['#070302', '#1a0805', '#3a0f08', '#62160b', '#931f0d', '#c4320f', '#ec5a14', '#ff8c1a', '#ffc23d', '#fff07a', '#3d3d45', '#5c5a62', '#85828a', '#2d3b2a', '#4e6b3a', '#d8d2c8'] },
    aurora: { label: 'Aurora', colors: ['#02040a', '#061226', '#0b2340', '#123a5e', '#1b5c7d', '#20898f', '#35c495', '#8ff0a4', '#e3ffd6', '#ffffff', '#9a7bd6', '#5b3f9e', '#e86fb2', '#b6c7dd', '#6f86a6', '#3a4e6e'] },
    forest: { label: 'Enchanted forest', colors: ['#03080a', '#08161a', '#0f2622', '#183b2c', '#24543a', '#357046', '#4f8f52', '#7db35e', '#c1d97a', '#f0f5c4', '#2be0d0', '#a43ee0', '#ff7ad9', '#f5d76e', '#5a3b2e', '#8c6247'] },
    storm: { label: 'Storm', colors: ['#030507', '#0b1117', '#151f29', '#22303d', '#334555', '#4a5e70', '#67798a', '#8b9aa8', '#b8c3cc', '#e6ecf0', '#fff6b0', '#ffe14a', '#1d3b3a', '#2f5c58', '#a33a2a', '#d9822b'] },
    embers: { label: 'Embers', colors: ['#050202', '#170605', '#2e0b07', '#4d130a', '#75200c', '#a3300e', '#d1480f', '#f26b16', '#ff9a2e', '#ffc861', '#fff0a6', '#3b3533', '#5e5552', '#8a7d76', '#2a2f3d', '#495266'] },
    cga: { label: 'CGA', colors: ['#000000', '#55ffff', '#ff55ff', '#ffffff'] },
    macintosh: { label: '1 bit', colors: ['#101010', '#f4f1e8'] },
    steam: { label: 'Steam (sepia)', colors: ['#120c08', '#2a1d14', '#44301f', '#5f442b', '#7c5b39', '#9b7449', '#b98f5c', '#d4ad78', '#ead0a0', '#f8edd5', '#4c5a5c', '#6f8183', '#9fb0ad', '#7a2e22', '#b0543a', '#e0b04a'] },
    phosphor: { label: 'Green phosphor', colors: ['#000a02', '#012106', '#03390c', '#065215', '#0a6e1f', '#13912c', '#25b53b', '#4cd85a', '#8ff58e', '#d8ffd0'] },
    tropics: { label: 'Tropics', colors: ['#100a1f', '#2b1440', '#4f1d57', '#7d2861', '#b53a62', '#e2585b', '#f88a52', '#ffbf5e', '#ffe8a3', '#fff8e1', '#1f6f8b', '#2aa5b5', '#6fd6c8', '#1f4d3a', '#2f7a4a', '#5fb85e'] },
    jungle: { label: 'Jungle', colors: ['#030a05', '#0a1a0c', '#142e14', '#1f451c', '#2c5e25', '#3f7a2e', '#5b9937', '#86b842', '#bad35e', '#eef0a0', '#6b5a3a', '#968058', '#c2b08a', '#2b6f8c', '#e24a3b', '#f2c037'] },
    moon: { label: 'Moon', colors: ['#020204', '#0b0c12', '#181a24', '#2a2d3a', '#414553', '#5d6170', '#80848f', '#a8abb3', '#d2d4d8', '#f5f5f5', '#1d3f8c', '#3b74d6', '#7fb2ff', '#2f8a4f', '#ff5a3c', '#ffc845'] },
    paddy: { label: 'Rice paddy', colors: ['#0e0a08', '#2a1d12', '#4a3620', '#6d5230', '#94723d', '#bf9a4d', '#e6c46a', '#f9e8a8', '#fff8e0', '#2c4a2e', '#467045', '#6f9a55', '#a5c46a', '#5d8aa8', '#9cc4d6', '#d97a4a'] },
    funfair: { label: 'Funfair', colors: ['#05030b', '#130b26', '#24154a', '#3a2470', '#583a8f', '#2d6bd0', '#5fb7ff', '#c6ecff', '#fffbe8', '#ffe066', '#ffa23a', '#ff5c3a', '#e0245e', '#9c1f5f', '#3cd07a', '#1b7a4a'] },
    himalaya: { label: 'Himalaya', colors: ['#070a12', '#151d30', '#26334f', '#3b4d70', '#5a7096', '#8299bd', '#b4c6de', '#e8eff8', '#ffffff', '#8a2f2a', '#c9472f', '#e8a03a', '#f2d27a', '#3a5a3e', '#5f8458', '#6b4a35'] },
    steel: { label: 'Art deco steel', colors: ['#0a0b0f', '#1a1d26', '#2c313f', '#434b5e', '#5f6a80', '#8591a6', '#b3bccb', '#e1e5ec', '#fffdf6', '#4a3a1f', '#7d6233', '#b39047', '#e0c26a', '#a33b2b', '#3e6b8a', '#8fb7d1'] },
    swamp: { label: 'Swamp', colors: ['#04070a', '#0b1412', '#14231d', '#1f3528', '#2f4a33', '#466441', '#678252', '#94a366', '#c9c78a', '#f0e7b5', '#ffd56a', '#f59a3c', '#7a4a8c', '#3b2c4f', '#5b6d7d', '#a3b3b8'] },
    nile: { label: 'Nile', colors: ['#160c06', '#33200f', '#5a3a1a', '#875a26', '#b58038', '#d9a954', '#efcd85', '#fbecc2', '#2a6f8f', '#4aa3bf', '#9fd6de', '#2f5a2a', '#5a8a3a', '#9c2f24', '#2a2560', '#e8e0d0'] },
    tulips: { label: 'Tulips', colors: ['#0c1016', '#1f2b38', '#3a5068', '#5e7d99', '#93b3cc', '#d2e4f0', '#ffffff', '#2e4a24', '#4d7536', '#7eaa4a', '#c3dd7a', '#e8263b', '#ff7a3d', '#ffd23f', '#b8467c', '#6d4c3a'] },
    rain: { label: 'Rain (ame)', colors: ['#06080b', '#0e1519', '#18242a', '#24353b', '#344a4f', '#4b6466', '#6b8582', '#97aca4', '#cbd6cc', '#f3f1e6', '#ffd98a', '#f2a33c', '#d2622a', '#8f2f24', '#3b4f6b', '#6d86a8'] },
    ice: { label: 'Pack ice', colors: ['#06101c', '#0e2238', '#1b3d5e', '#2d5f88', '#4a86b3', '#78b0d6', '#aed6ef', '#dff0fb', '#ffffff', '#1a1a24', '#3c3f4f', '#6b6f80', '#e8743b', '#f2b33d', '#8f3b2f', '#3c8f8a'] },
    mist: { label: 'Morning mist', colors: ['#121820', '#232d38', '#38444f', '#4f5c66', '#6b7880', '#8b979c', '#adb7b8', '#cfd6d3', '#eef0ea', '#f4d9c6', '#e8b49a', '#c46a4f', '#9e3b2e', '#f2c94c', '#2f4a5c', '#5b7f8f'] },
    venice: { label: 'Venice', colors: ['#140c10', '#2b1a1f', '#4a2c2c', '#73423a', '#a35d45', '#cf8657', '#e8b77d', '#f6e3c2', '#fffaf0', '#123c40', '#1f6466', '#3d9690', '#8cc7b8', '#7a1f2e', '#c4a14a', '#3b3f6e'] },
    mine: { label: 'Dwarf mine', colors: ['#050406', '#120e10', '#221b1c', '#382d2a', '#54443a', '#76604c', '#9c8263', '#c9ab80', '#f0dcb0', '#ff6a1a', '#ffae3d', '#ffe38a', '#2bd4e0', '#1b7f9e', '#7a3fbf', '#3b5c3a'] },
    fjord: { label: 'Midnight sun', colors: ['#0a0f1a', '#16233a', '#24375a', '#3a4f7a', '#5c6f96', '#8d97b3', '#c3c3d3', '#f3ecec', '#ffd9a0', '#ffb070', '#f27f5b', '#c95a5a', '#1d4a48', '#2f7069', '#6a4a3a', '#e8c25a'] },
    greenhouse: { label: 'Greenhouse', colors: ['#08100c', '#102418', '#1b3a26', '#285536', '#3a7448', '#56955a', '#86ba6e', '#c4e09a', '#f2f8e8', '#a8dcd8', '#5fb5c0', '#e4e9ec', '#b85a3c', '#e07a9a', '#f2c94c', '#6a3f8c'] },
    champagne: { label: 'Champagne night', colors: ['#020308', '#070b17', '#0e1628', '#18233b', '#283650', '#3e4c66', '#5d3d1c', '#8f6428', '#c4913c', '#e8c070', '#f7e2ad', '#fffaf0', '#c23a52', '#f08aa0', '#3fb8a8', '#7fd6ff'] },
    tide: { label: 'Tide (cyan)', colors: ['#000203', '#010a0e', '#021619', '#032428', '#05373c', '#074e54', '#0a6b70', '#0f8c8f', '#19adad', '#2fcfcb', '#62e8e0', '#a6f6ef', '#e6fffb'] },
  };
  // Names used before 1.1.0, still accepted so older pages keep working.
  const RENAMED = { mediterranee: 'mediterranean', nuit: 'night', neige: 'snow', automne: 'autumn', printemps: 'spring',
    abysses: 'abyss', volcan: 'volcano', aurore: 'aurora', foret: 'forest', orage: 'storm', braise: 'embers', vapeur: 'steam',
    phosphore: 'phosphor', tropique: 'tropics', lune: 'moon', riziere: 'paddy', kermesse: 'funfair', acier: 'steel',
    marais: 'swamp', nil: 'nile', tulipes: 'tulips', pluie: 'rain', banquise: 'ice', brume: 'mist', venise: 'venice', serre: 'greenhouse' };
  const paletteCache = new Map();
  function addPalette(name, colors, label) {
    if (!name || !Array.isArray(colors) || colors.length < 2) throw new Error('Invalid palette: ' + name);
    if (colors.length > PAL_MAX) throw new Error('Palette too long (' + PAL_MAX + ' colours max): ' + name);
    PALETTES[name] = { label: label || name, colors: colors.slice() };
    paletteCache.delete(name);
    return palette(name);
  }
  function palette(p) {
    if (p && p.isPalette) return p;
    let name = 'custom', label = 'Custom', colors;
    if (typeof p === 'string') {
      if (!PALETTES[p] && RENAMED[p]) p = RENAMED[p];
      const def = PALETTES[p];
      if (!def) throw new Error('Unknown palette: ' + p + ' (known: ' + Object.keys(PALETTES).join(', ') + ')');
      if (paletteCache.has(p)) return paletteCache.get(p);
      name = p; label = def.label; colors = def.colors;
    } else if (Array.isArray(p)) {
      colors = p;
    } else if (p && Array.isArray(p.colors)) {
      colors = p.colors; name = p.name || name; label = p.label || label;
    } else {
      return palette('mediterranean');
    }
    if (colors.length < 2 || colors.length > PAL_MAX) throw new Error('A palette needs 2 to ' + PAL_MAX + ' colours');
    const rgb = colors.map(parseColor);
    const lab = rgb.map(srgbToOklab);
    const bytes = new Uint8Array(rgb.length * 3);
    rgb.forEach((c, i) => { bytes[i * 3] = Math.round(c[0] * 255); bytes[i * 3 + 1] = Math.round(c[1] * 255); bytes[i * 3 + 2] = Math.round(c[2] * 255); });
    let dark = 0, light = 0;
    lab.forEach((l, i) => { if (l[0] < lab[dark][0]) dark = i; if (l[0] > lab[light][0]) light = i; });
    const out = { isPalette: true, name, label, hex: rgb.map(toHex), rgb, lab, bytes, n: rgb.length, dark, light };
    out.color = (i) => out.hex[((i % out.n) + out.n) % out.n];
    if (typeof p === 'string') paletteCache.set(p, out);
    return out;
  }

  /* ----------------------------------------------------- dither thresholds */
  // Recursive Bayer: identical to the GLSL formula (finest bit = highest rank).
  function bayer2(x, y) { return (((x & 1) * 2 + (y & 1) * 3) % 4) / 4; }
  function bayerValue(n, x, y) {
    if (n <= 2) return bayer2(x, y);
    return bayerValue(n / 2, x >> 1, y >> 1) * 0.25 + bayer2(x, y);
  }
  const thresholdCache = new Map();
  function thresholdMap(kind) {
    if (thresholdCache.has(kind)) return thresholdCache.get(kind);
    let map;
    if (kind === 'bayer2' || kind === 'bayer4' || kind === 'bayer8') {
      const n = kind === 'bayer2' ? 2 : kind === 'bayer4' ? 4 : 8;
      const data = new Float32Array(n * n);
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) data[y * n + x] = bayerValue(n, x, y) + 0.5 / (n * n);
      map = { kind, size: n, data };
    } else if (kind === 'blue') {
      map = { kind, size: 64, data: blueNoise(64) };
    } else {
      map = { kind: 'none', size: 1, data: new Float32Array([0.5]) };
    }
    thresholdCache.set(kind, map);
    return map;
  }
  // Blue noise by "void and cluster" (Ulichney 1993), toroidal, deterministic.
  function blueNoise(size = 64, seed = 7) {
    const N = size * size;
    const sigma = 1.9, s2 = 2 * sigma * sigma;
    const K = new Float64Array(N);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const dx = Math.min(x, size - x), dy = Math.min(y, size - y);
      K[y * size + x] = Math.exp(-(dx * dx + dy * dy) / s2);
    }
    const E = new Float64Array(N);
    const bits = new Uint8Array(N);
    const splat = (p, sgn) => {
      const px = p % size, py = (p / size) | 0;
      for (let y = 0; y < size; y++) {
        const ky = ((y - py + size) % size) * size;
        const row = y * size;
        for (let x = 0; x < size; x++) E[row + x] += sgn * K[ky + ((x - px + size) % size)];
      }
    };
    const tightest = () => { let b = -1, bv = -Infinity; for (let i = 0; i < N; i++) if (bits[i] && E[i] > bv) { bv = E[i]; b = i; } return b; };
    const largestVoid = () => { let b = -1, bv = Infinity; for (let i = 0; i < N; i++) if (!bits[i] && E[i] < bv) { bv = E[i]; b = i; } return b; };
    const r = rng(seed);
    const ones0 = Math.floor(N / 10);
    let placed = 0;
    while (placed < ones0) { const p = Math.floor(r() * N); if (!bits[p]) { bits[p] = 1; splat(p, 1); placed++; } }
    for (let guard = 0; guard < N; guard++) {
      const c = tightest(); bits[c] = 0; splat(c, -1);
      const v = largestVoid();
      if (v === c) { bits[c] = 1; splat(c, 1); break; }
      bits[v] = 1; splat(v, 1);
    }
    const initBits = bits.slice(), initE = E.slice();
    const rank = new Int32Array(N);
    let rk = ones0 - 1;
    while (rk >= 0) { const c = tightest(); bits[c] = 0; splat(c, -1); rank[c] = rk--; }
    bits.set(initBits); E.set(initE);
    rk = ones0;
    while (rk < N) { const v = largestVoid(); bits[v] = 1; splat(v, 1); rank[v] = rk++; }
    const out = new Float32Array(N);
    for (let i = 0; i < N; i++) out[i] = (rank[i] + 0.5) / N;
    return out;
  }

  /* ------------------------------------------------- CPU dithering (15-bit LUT) */
  const PENALTY = 0.3;
  // Weight of chroma in the OKLab distance: prefer dithering between neighbouring hues
  // (light green / dark green) rather than between two colours of equal lightness but another hue.
  const CHROMA = 1.6;
  const matchLab = (l) => [l[0], l[1] * CHROMA, l[2] * CHROMA];
  // Hue guard: a saturated colour is never dithered with its complement
  // (blue + ochre = muddy grey). Chroma thresholds in weighted units.
  // A partner is refused if the hue gap exceeds ~70° (cos < HUE_COS).
  const HUE_TGT = 0.04, HUE_PAR = 0.064, HUE_COS = 0.35;
  const opposite = (c, p) => {
    const ct = Math.hypot(c[1], c[2]), cp = Math.hypot(p[1], p[2]);
    return ct > HUE_TGT && cp > HUE_PAR && c[1] * p[1] + c[2] * p[2] < HUE_COS * ct * cp;
  };
  // Same guard between the two colours of the pair, for near-grey targets
  // (the bluish shadow on marble): two saturated hues more than ~110° apart are not mixed.
  const HUE_OPP = -0.34;
  const clash = (a, p) => {
    const ca = Math.hypot(a[1], a[2]), cp = Math.hypot(p[1], p[2]);
    return ca > HUE_PAR && cp > HUE_PAR && a[1] * p[1] + a[2] * p[2] < HUE_OPP * ca * cp;
  };
  // Dither onset: between two shades of one hue (difference mostly in lightness,
  // hues less than ~40° apart) it starts with a few dots, which gives continuous gradients
  // without steps; otherwise it takes a real mix (no stray green dots on an ochre roof).
  const FADE = 0.5, FADE_L = 0.6, FADE_HUE = 0.77;
  function fadeIn(penalty, a, b) {
    const t0 = penalty / (1 + penalty);
    const d0 = b[0] - a[0], d1 = b[1] - a[1], d2 = b[2] - a[2];
    const dist = Math.sqrt(d0 * d0 + d1 * d1 + d2 * d2);
    if (Math.abs(d0) < FADE_L * dist) return t0;
    const ca = Math.hypot(a[1], a[2]), cb = Math.hypot(b[1], b[2]);
    if (ca > HUE_PAR && cb > HUE_PAR && a[1] * b[1] + a[2] * b[2] < FADE_HUE * ca * cb) return t0;
    return Math.min(t0, FADE * dist);
  }
  const lutCache = new Map();
  function paletteLUT(pal, penalty = PENALTY) {
    const key = pal.hex.join(',') + '|' + penalty;
    if (lutCache.has(key)) return lutCache.get(key);
    const n = 32768;
    const I = new Uint8Array(n), J = new Uint8Array(n), T = new Uint8Array(n);
    const L = pal.lab.map(matchLab), m = pal.n;
    for (let idx = 0; idx < n; idx++) {
      const r = ((idx >> 10) & 31) / 31, g = ((idx >> 5) & 31) / 31, b = (idx & 31) / 31;
      const c = matchLab(linToOklab(s2l(r), s2l(g), s2l(b)));
      let bi = 0, bd = Infinity;
      for (let i = 0; i < m; i++) {
        const d0 = c[0] - L[i][0], d1 = c[1] - L[i][1], d2 = c[2] - L[i][2];
        const d = d0 * d0 + d1 * d1 + d2 * d2;
        if (d < bd) { bd = d; bi = i; }
      }
      const a = L[bi];
      const da0 = c[0] - a[0], da1 = c[1] - a[1], da2 = c[2] - a[2];
      // Partner: the colour the target leans towards (projection > 0) that minimises
      // error + the pair's contrast penalty; then the dither onset threshold.
      let be = Infinity, bj = bi, bt = 0;
      for (let j = 0; j < m; j++) {
        if (j === bi || opposite(c, L[j]) || clash(a, L[j])) continue;
        const ab0 = L[j][0] - a[0], ab1 = L[j][1] - a[1], ab2 = L[j][2] - a[2];
        const L2 = Math.max(ab0 * ab0 + ab1 * ab1 + ab2 * ab2, 1e-6);
        const tr = (da0 * ab0 + da1 * ab1 + da2 * ab2) / L2;
        if (tr <= 0) continue;
        const tt = Math.min(tr, 1);
        const e0 = da0 - ab0 * tt, e1 = da1 - ab1 * tt, e2 = da2 - ab2 * tt;
        const e = e0 * e0 + e1 * e1 + e2 * e2 + penalty * L2 * tt * (1 - tt);
        if (e < be) { be = e; bj = j; bt = tt; }
      }
      if (bj !== bi && bt < fadeIn(penalty, a, L[bj])) { bj = bi; bt = 0; }
      I[idx] = bi; J[idx] = bj; T[idx] = Math.round(bt * 255);
    }
    const lut = { I, J, T };
    lutCache.set(key, lut);
    return lut;
  }
  const q5 = (v) => (v <= 0 ? 0 : v >= 1 ? 31 : (v * 31 + 0.5) | 0);
  const b8 = (v) => (v <= 0 ? 0 : v >= 1 ? 255 : (v * 255 + 0.5) | 0);
  // Exact palette colours (within 1/255) -> index. The table is quantised to 5 bits per
  // channel: without this shortcut, a flat area drawn in an exact colour would dither with its neighbour.
  const exactCache = new WeakMap();
  function exactIndex(P) {
    let m = exactCache.get(P);
    if (!m) {
      m = new Map();
      for (let i = P.n - 1; i >= 0; i--) m.set((P.bytes[i * 3] << 16) | (P.bytes[i * 3 + 1] << 8) | P.bytes[i * 3 + 2], i);
      exactCache.set(P, m);
    }
    return m;
  }
  // src: Float32Array RGB sRGB 0..1; out: Uint8ClampedArray RGBA.
  function ditherBuffer(src, w, h, pal, algo = 'bayer8', out, opts = {}) {
    const P = palette(pal);
    const dst = out || new Uint8ClampedArray(w * h * 4);
    const strength = opts.strength == null ? 1 : opts.strength;
    const ox = opts.offsetX | 0, oy = opts.offsetY | 0;
    if (algo === 'floyd' || algo === 'atkinson') return diffuse(src, w, h, P, algo, dst);
    const lut = paletteLUT(P, opts.penalty == null ? PENALTY : opts.penalty);
    const map = thresholdMap(algo === 'none' ? 'none' : algo);
    const S = map.size, M = map.data, B = P.bytes, EX = exactIndex(P);
    for (let y = 0; y < h; y++) {
      const my = (((y + oy) % S) + S) % S * S;
      for (let x = 0; x < w; x++) {
        const i = y * w + x, s = i * 3;
        const ex = EX.get((b8(src[s]) << 16) | (b8(src[s + 1]) << 8) | b8(src[s + 2]));
        let k;
        if (ex !== undefined) k = ex;
        else {
          const idx = (q5(src[s]) << 10) | (q5(src[s + 1]) << 5) | q5(src[s + 2]);
          k = lut.I[idx];
          if (algo !== 'none') {
            const thr = M[my + ((((x + ox) % S) + S) % S)];
            if (thr < (lut.T[idx] / 255) * strength) k = lut.J[idx];
          }
        }
        const o = i * 4;
        dst[o] = B[k * 3]; dst[o + 1] = B[k * 3 + 1]; dst[o + 2] = B[k * 3 + 2]; dst[o + 3] = 255;
      }
    }
    return dst;
  }
  // Error diffusion (sequential, so CPU). It crawls in animation: see pitfalls.md.
  function diffuse(src, w, h, P, algo, dst) {
    const lut = paletteLUT(P);
    const work = new Float32Array(src.length);
    work.set(src);
    const B = P.bytes, R = P.rgb, EX = exactIndex(P);
    const fs = algo === 'floyd';
    for (let y = 0; y < h; y++) {
      const ltr = !fs || (y & 1) === 0;
      for (let k = 0; k < w; k++) {
        const x = ltr ? k : w - 1 - k;
        const i = y * w + x, s = i * 3;
        const r = clamp(work[s]), g = clamp(work[s + 1]), b = clamp(work[s + 2]);
        const ex = EX.get((b8(r) << 16) | (b8(g) << 8) | b8(b));
        const ci = ex !== undefined ? ex : lut.I[(q5(r) << 10) | (q5(g) << 5) | q5(b)];
        const er = r - R[ci][0], eg = g - R[ci][1], eb = b - R[ci][2];
        const o = i * 4;
        dst[o] = B[ci * 3]; dst[o + 1] = B[ci * 3 + 1]; dst[o + 2] = B[ci * 3 + 2]; dst[o + 3] = 255;
        const add = (dx, dy, f) => {
          const xx = x + (ltr ? dx : -dx), yy = y + dy;
          if (xx < 0 || xx >= w || yy >= h) return;
          const q = (yy * w + xx) * 3;
          work[q] += er * f; work[q + 1] += eg * f; work[q + 2] += eb * f;
        };
        // Only 85 % of the error: fewer stray pixels with a small palette.
        if (fs) { add(1, 0, 0.85 * 7 / 16); add(-1, 1, 0.85 * 3 / 16); add(0, 1, 0.85 * 5 / 16); add(1, 1, 0.85 / 16); }
        else { add(1, 0, 0.125); add(2, 0, 0.125); add(-1, 1, 0.125); add(0, 1, 0.125); add(1, 1, 0.125); add(0, 2, 0.125); }
      }
    }
    return dst;
  }

  /* ---------------------------------------------------------- 5x7 bitmap font */
  // Each glyph: 7 rows of 5 bits (bit 4 = left column). Capitals only;
  // lower case and accented letters (French and others) are mapped onto these capitals.
  const GLYPHS = {
    'A': [14, 17, 17, 31, 17, 17, 17], 'B': [30, 17, 17, 30, 17, 17, 30], 'C': [14, 17, 16, 16, 16, 17, 14],
    'D': [28, 18, 17, 17, 17, 18, 28], 'E': [31, 16, 16, 30, 16, 16, 31], 'F': [31, 16, 16, 30, 16, 16, 16],
    'G': [14, 17, 16, 23, 17, 17, 15], 'H': [17, 17, 17, 31, 17, 17, 17], 'I': [14, 4, 4, 4, 4, 4, 14],
    'J': [7, 2, 2, 2, 2, 18, 12], 'K': [17, 18, 20, 24, 20, 18, 17], 'L': [16, 16, 16, 16, 16, 16, 31],
    'M': [17, 27, 21, 21, 17, 17, 17], 'N': [17, 17, 25, 21, 19, 17, 17], 'O': [14, 17, 17, 17, 17, 17, 14],
    'P': [30, 17, 17, 30, 16, 16, 16], 'Q': [14, 17, 17, 17, 21, 18, 13], 'R': [30, 17, 17, 30, 20, 18, 17],
    'S': [15, 16, 16, 14, 1, 1, 30], 'T': [31, 4, 4, 4, 4, 4, 4], 'U': [17, 17, 17, 17, 17, 17, 14],
    'V': [17, 17, 17, 17, 17, 10, 4], 'W': [17, 17, 17, 21, 21, 21, 10], 'X': [17, 17, 10, 4, 10, 17, 17],
    'Y': [17, 17, 17, 10, 4, 4, 4], 'Z': [31, 1, 2, 4, 8, 16, 31],
    '0': [14, 17, 19, 21, 25, 17, 14], '1': [4, 12, 4, 4, 4, 4, 14], '2': [14, 17, 1, 2, 4, 8, 31],
    '3': [31, 2, 4, 2, 1, 17, 14], '4': [2, 6, 10, 18, 31, 2, 2], '5': [31, 16, 30, 1, 1, 17, 14],
    '6': [6, 8, 16, 30, 17, 17, 14], '7': [31, 1, 2, 4, 8, 8, 8], '8': [14, 17, 17, 14, 17, 17, 14],
    '9': [14, 17, 17, 15, 1, 2, 12],
    ' ': [0, 0, 0, 0, 0, 0, 0], '.': [0, 0, 0, 0, 0, 12, 12], ',': [0, 0, 0, 0, 12, 4, 8],
    ':': [0, 12, 12, 0, 12, 12, 0], ';': [0, 12, 12, 0, 12, 4, 8], '!': [4, 4, 4, 4, 4, 0, 4],
    '?': [14, 17, 1, 2, 4, 0, 4], '-': [0, 0, 0, 31, 0, 0, 0], '+': [0, 4, 4, 31, 4, 4, 0],
    '=': [0, 0, 31, 0, 31, 0, 0], '*': [0, 4, 21, 14, 21, 4, 0], '/': [0, 1, 2, 4, 8, 16, 0],
    '\\': [0, 16, 8, 4, 2, 1, 0], '|': [4, 4, 4, 4, 4, 4, 4], '_': [0, 0, 0, 0, 0, 0, 31],
    '(': [2, 4, 8, 8, 8, 4, 2], ')': [8, 4, 2, 2, 2, 4, 8], '[': [14, 8, 8, 8, 8, 8, 14],
    ']': [14, 2, 2, 2, 2, 2, 14], '<': [2, 4, 8, 16, 8, 4, 2], '>': [8, 4, 2, 1, 2, 4, 8],
    "'": [12, 4, 8, 0, 0, 0, 0], '"': [10, 10, 10, 0, 0, 0, 0], '#': [10, 10, 31, 10, 31, 10, 10],
    '%': [24, 25, 2, 4, 8, 19, 3], '@': [14, 17, 1, 13, 21, 21, 14], '&': [12, 18, 20, 8, 21, 18, 13],
    '$': [4, 15, 20, 14, 5, 30, 4], '~': [0, 0, 8, 21, 2, 0, 0], '^': [4, 10, 17, 0, 0, 0, 0],
    'o': [0, 0, 14, 17, 17, 14, 0], '°': [12, 18, 18, 12, 0, 0, 0], '·': [0, 0, 0, 12, 12, 0, 0],
    '♥': [0, 10, 31, 31, 14, 4, 0], '★': [4, 4, 31, 14, 10, 17, 0], '▶': [8, 12, 14, 15, 14, 12, 8],
    '◀': [2, 6, 14, 30, 14, 6, 2], '▲': [0, 4, 4, 14, 14, 31, 0], '▼': [0, 31, 14, 14, 4, 4, 0],
    '■': [0, 31, 31, 31, 31, 31, 0], '█': [31, 31, 31, 31, 31, 31, 31], '❚': [27, 27, 27, 27, 27, 27, 27],
    '…': [0, 0, 0, 0, 0, 0, 21], '«': [0, 5, 10, 20, 10, 5, 0], '»': [0, 20, 10, 5, 10, 20, 0],
    '€': [7, 8, 30, 8, 30, 8, 7], '×': [0, 17, 10, 4, 10, 17, 0],
  };
  const ACCENTS = { acute: [2, 4], grave: [8, 4], circ: [4, 10], diaer: [0, 10] };
  const ACCENTED = {
    'É': ['E', 'acute'], 'È': ['E', 'grave'], 'Ê': ['E', 'circ'], 'Ë': ['E', 'diaer'], 'À': ['A', 'grave'],
    'Â': ['A', 'circ'], 'Ä': ['A', 'diaer'], 'Î': ['I', 'circ'], 'Ï': ['I', 'diaer'], 'Ô': ['O', 'circ'],
    'Ö': ['O', 'diaer'], 'Ù': ['U', 'grave'], 'Û': ['U', 'circ'], 'Ü': ['U', 'diaer'], 'Ç': ['C', 'cedilla'],
  };
  function glyphFor(ch) {
    let c = ch;
    if (!GLYPHS[c] && !ACCENTED[c]) c = ch.toUpperCase();
    if (c === 'Œ') return { rows: GLYPHS.O, accent: null, cedilla: false };
    if (ACCENTED[c]) {
      const [base, acc] = ACCENTED[c];
      return { rows: GLYPHS[base], accent: acc === 'cedilla' ? null : ACCENTS[acc], cedilla: acc === 'cedilla' };
    }
    return { rows: GLYPHS[c] || GLYPHS['?'], accent: null, cedilla: false };
  }
  const font = {
    width: 5, height: 7, advance: 6, lineHeight: 11,
    glyphs: GLYPHS,
    has: (ch) => !!(GLYPHS[ch] || GLYPHS[ch.toUpperCase()] || ACCENTED[ch] || ACCENTED[ch.toUpperCase()]),
    measure(str, scale = 1) { const n = [...String(str)].length; return n ? (n * 6 - 1) * scale : 0; },
    // plot(x, y) is called for each lit pixel (top-left corner coordinates of the "big pixel").
    draw(str, x, y, scale, plot) {
      let cx = x;
      for (const ch of String(str)) {
        const g = glyphFor(ch);
        const put = (row, bits, yy) => { for (let col = 0; col < 5; col++) if (bits & (16 >> col)) plot(cx + col * scale, yy, scale); };
        g.rows.forEach((bits, row) => put(row, bits, y + row * scale));
        if (g.accent) { put(-2, g.accent[0], y - 2 * scale); put(-1, g.accent[1], y - 1 * scale); }
        if (g.cedilla) put(7, 4, y + 7 * scale);
        cx += 6 * scale;
      }
      return cx - x;
    },
    // DOM canvas for a text in the pixel font (titles, buttons): no web font, no thin strokes.
    canvas(str, opts = {}) {
      if (!HAS_DOM) throw new Error('font.canvas needs a DOM');
      const scale = opts.scale || 2, pad = opts.pad == null ? 1 : opts.pad;
      const w = font.measure(str, scale) + pad * 2 * scale + (opts.shadow ? scale : 0);
      const h = 10 * scale + pad * 2 * scale + (opts.shadow ? scale : 0);
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, w); cv.height = Math.max(1, h);
      cv.style.width = cv.width + 'px'; cv.style.height = cv.height + 'px';
      cv.style.imageRendering = 'pixelated';
      const ctx = cv.getContext('2d');
      const draw = (col, dx, dy) => {
        ctx.fillStyle = col;
        font.draw(str, pad * scale + dx, (pad + 2) * scale + dy, scale, (px, py, s) => ctx.fillRect(px, py, s, s));
      };
      if (opts.shadow) draw(opts.shadow, scale, scale);
      draw(opts.color || '#ffffff', 0, 0);
      return cv;
    },
  };

  /* --------------------------------------------------------- CPU 2D framebuffer */
  class Raster {
    constructor(w, h) {
      this.w = w | 0; this.h = h | 0;
      this.buf = new Float32Array(this.w * this.h * 3);
      this.mode = 'normal';
    }
    resize(w, h) { if (w !== this.w || h !== this.h) { this.w = w | 0; this.h = h | 0; this.buf = new Float32Array(this.w * this.h * 3); } return this; }
    blend(mode) { this.mode = mode || 'normal'; return this; }
    _put(i, r, g, b, a) {
      const B = this.buf;
      if (a <= 0) return;
      switch (this.mode) {
        case 'add': B[i] += r * a; B[i + 1] += g * a; B[i + 2] += b * a; break;
        case 'multiply': B[i] *= 1 - a + r * a; B[i + 1] *= 1 - a + g * a; B[i + 2] *= 1 - a + b * a; break;
        case 'screen': B[i] = 1 - (1 - B[i]) * (1 - r * a); B[i + 1] = 1 - (1 - B[i + 1]) * (1 - g * a); B[i + 2] = 1 - (1 - B[i + 2]) * (1 - b * a); break;
        default:
          if (a >= 1) { B[i] = r; B[i + 1] = g; B[i + 2] = b; }
          else { B[i] += (r - B[i]) * a; B[i + 1] += (g - B[i + 1]) * a; B[i + 2] += (b - B[i + 2]) * a; }
      }
    }
    clear(c = '#000000') {
      const [r, g, b] = parseColor(c), B = this.buf;
      for (let i = 0; i < B.length; i += 3) { B[i] = r; B[i + 1] = g; B[i + 2] = b; }
      return this;
    }
    px(x, y, c, a = 1) {
      x = Math.floor(x); y = Math.floor(y);
      if (x < 0 || y < 0 || x >= this.w || y >= this.h) return this;
      const [r, g, b] = parseColor(c);
      this._put((y * this.w + x) * 3, r, g, b, a);
      return this;
    }
    get(x, y) {
      x = clamp(Math.floor(x), 0, this.w - 1); y = clamp(Math.floor(y), 0, this.h - 1);
      const i = (y * this.w + x) * 3;
      return [this.buf[i], this.buf[i + 1], this.buf[i + 2]];
    }
    rect(x, y, w, h, c, a = 1) {
      const x0 = Math.max(0, Math.floor(x)), y0 = Math.max(0, Math.floor(y));
      const x1 = Math.min(this.w, Math.floor(x + w)), y1 = Math.min(this.h, Math.floor(y + h));
      if (x1 <= x0 || y1 <= y0) return this;
      const [r, g, b] = parseColor(c);
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) this._put((yy * this.w + xx) * 3, r, g, b, a);
      return this;
    }
    hline(x0, x1, y, c, a = 1) { return this.rect(Math.min(x0, x1), y, Math.abs(x1 - x0) + 1, 1, c, a); }
    // Stepped vertical gradient: stops = [[0, '#hex'], [0.5, '#hex'], [1, '#hex']].
    vgrad(stops, y0 = 0, y1 = this.h, x0 = 0, x1 = this.w) {
      const S = stops.map(([p, c]) => [p, parseColor(c)]);
      const ya = Math.max(0, Math.floor(y0)), yb = Math.min(this.h, Math.ceil(y1));
      for (let y = ya; y < yb; y++) {
        const t = clamp((y + 0.5 - y0) / Math.max(1e-6, y1 - y0));
        let k = 0;
        while (k < S.length - 2 && t > S[k + 1][0]) k++;
        const [pa, ca] = S[k], [pb, cb] = S[Math.min(k + 1, S.length - 1)];
        const u = pb > pa ? clamp((t - pa) / (pb - pa)) : 0;
        const r = lerp(ca[0], cb[0], u), g = lerp(ca[1], cb[1], u), b = lerp(ca[2], cb[2], u);
        for (let x = Math.max(0, x0 | 0); x < Math.min(this.w, x1 | 0); x++) this._put((y * this.w + x) * 3, r, g, b, 1);
      }
      return this;
    }
    ellipse(cx, cy, rx, ry, c, a = 1) {
      if (rx <= 0 || ry <= 0) return this;
      const [r, g, b] = parseColor(c);
      const y0 = Math.max(0, Math.floor(cy - ry)), y1 = Math.min(this.h - 1, Math.ceil(cy + ry));
      for (let y = y0; y <= y1; y++) {
        const dy = (y + 0.5 - cy) / ry;
        if (dy * dy > 1) continue;
        const half = rx * Math.sqrt(1 - dy * dy);
        const xa = Math.max(0, Math.round(cx - half)), xb = Math.min(this.w, Math.round(cx + half));
        for (let x = xa; x < xb; x++) this._put((y * this.w + x) * 3, r, g, b, a);
      }
      return this;
    }
    circle(cx, cy, rad, c, a = 1) { return this.ellipse(cx, cy, rad, rad, c, a); }
    ring(cx, cy, rad, width, c, a = 1) {
      const [r, g, b] = parseColor(c);
      const ro = rad + width / 2, ri = Math.max(0, rad - width / 2);
      const y0 = Math.max(0, Math.floor(cy - ro)), y1 = Math.min(this.h - 1, Math.ceil(cy + ro));
      const x0 = Math.max(0, Math.floor(cx - ro)), x1 = Math.min(this.w - 1, Math.ceil(cx + ro));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        if (d <= ro && d >= ri) this._put((y * this.w + x) * 3, r, g, b, a);
      }
      return this;
    }
    // Soft additive glow (lights, embers, fireflies).
    glow(cx, cy, rad, c, k = 1) {
      const [r, g, b] = parseColor(c);
      const y0 = Math.max(0, Math.floor(cy - rad)), y1 = Math.min(this.h - 1, Math.ceil(cy + rad));
      const x0 = Math.max(0, Math.floor(cx - rad)), x1 = Math.min(this.w - 1, Math.ceil(cx + rad));
      const B = this.buf;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / rad;
        if (d >= 1) continue;
        const f = k * (1 - d) * (1 - d);
        const i = (y * this.w + x) * 3;
        B[i] += r * f; B[i + 1] += g * f; B[i + 2] += b * f;
      }
      return this;
    }
    // Light with a core and a halo: a bright disc of radius `core` that may go past 1 (it is
    // brought back by expose()), in a wide soft halo of radius `rad`. Meant for blend('add'):
    // where two lights overlap, they add up.
    halo(cx, cy, core, rad, c, k = 1) {
      const [r, g, b] = parseColor(c);
      const R = Math.max(rad, core * 3), B = this.buf;
      const y0 = Math.max(0, Math.floor(cy - R)), y1 = Math.min(this.h - 1, Math.ceil(cy + R));
      const x0 = Math.max(0, Math.floor(cx - R)), x1 = Math.min(this.w - 1, Math.ceil(cx + R));
      const ic = 1 / Math.max(1e-3, core * core), ir = 1 / Math.max(1e-3, rad);
      const add = this.mode === 'add';
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy, d2 = dx * dx + dy * dy;
        const h = 1 - Math.sqrt(d2) * ir;
        const f = k * (1.6 * Math.exp(-d2 * ic) + (h > 0 ? 0.5 * h * h : 0));
        if (f < 1e-3) continue;
        const i = (y * this.w + x) * 3;
        if (add) { B[i] += r * f; B[i + 1] += g * f; B[i + 2] += b * f; }
        else this._put(i, r, g, b, Math.min(1, f));
      }
      return this;
    }
    // Soft shoulder for added light: values under `knee` are kept, brighter ones are rolled
    // off towards 1 and, past 1, spill into the other channels, so that overlapping lights
    // burn to white instead of clipping to a flat saturated colour.
    expose(opts = {}) {
      const knee = clamp(opts.knee == null ? 0.8 : opts.knee, 0, 0.99), spill = clamp(opts.spill == null ? 0.85 : opts.spill);
      const span = 1 - knee, B = this.buf;
      for (let i = 0; i < B.length; i += 3) {
        const r = B[i], g = B[i + 1], b = B[i + 2];
        const m = r > g ? (r > b ? r : b) : (g > b ? g : b);
        if (m <= knee) continue;
        const f = knee + span * (1 - Math.exp(-(m - knee) / span));
        const w = m > 1 ? spill * (1 - Math.exp(-(m - 1) * 1.2)) : 0;
        const s = (f / m) * (1 - w), add = f * w;
        B[i] = Math.max(0, r) * s + add; B[i + 1] = Math.max(0, g) * s + add; B[i + 2] = Math.max(0, b) * s + add;
      }
      return this;
    }
    line(x0, y0, x1, y1, c, a = 1, width = 1) {
      const [r, g, b] = parseColor(c);
      const dx = x1 - x0, dy = y1 - y0;
      const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))));
      const hw = (width - 1) / 2;
      let lastX = null, lastY = null;
      for (let s = 0; s <= steps; s++) {
        const x = Math.floor(x0 + (dx * s) / steps), y = Math.floor(y0 + (dy * s) / steps);
        if (x === lastX && y === lastY) continue;
        lastX = x; lastY = y;
        if (width <= 1) { if (x >= 0 && y >= 0 && x < this.w && y < this.h) this._put((y * this.w + x) * 3, r, g, b, a); }
        else this.rect(x - hw, y - hw, width, width, c, a);
      }
      return this;
    }
    // Filled polygon (even-odd rule), pts = [x0, y0, x1, y1, ...].
    poly(pts, c, a = 1) {
      const [r, g, b] = parseColor(c);
      const n = pts.length / 2;
      if (n < 3) return this;
      let minY = Infinity, maxY = -Infinity;
      for (let i = 0; i < n; i++) { minY = Math.min(minY, pts[i * 2 + 1]); maxY = Math.max(maxY, pts[i * 2 + 1]); }
      const ya = Math.max(0, Math.floor(minY)), yb = Math.min(this.h - 1, Math.ceil(maxY));
      const xs = [];
      for (let y = ya; y <= yb; y++) {
        const sy = y + 0.5;
        xs.length = 0;
        for (let i = 0, j = n - 1; i < n; j = i++) {
          const xi = pts[i * 2], yi = pts[i * 2 + 1], xj = pts[j * 2], yj = pts[j * 2 + 1];
          if ((yi > sy) !== (yj > sy)) xs.push(xi + ((sy - yi) / (yj - yi)) * (xj - xi));
        }
        xs.sort((p, q) => p - q);
        for (let k = 0; k + 1 < xs.length; k += 2) {
          const xa = Math.max(0, Math.round(xs[k])), xb = Math.min(this.w, Math.round(xs[k + 1]));
          for (let x = xa; x < xb; x++) this._put((y * this.w + x) * 3, r, g, b, a);
        }
      }
      return this;
    }
    tri(x0, y0, x1, y1, x2, y2, c, a = 1) { return this.poly([x0, y0, x1, y1, x2, y2], c, a); }
    text(str, x, y, c, opts = {}) {
      const scale = opts.scale || 1;
      const wpx = font.measure(str, scale);
      let sx = x;
      if (opts.align === 'center') sx = Math.round(x - wpx / 2);
      else if (opts.align === 'right') sx = Math.round(x - wpx);
      const a = opts.alpha == null ? 1 : opts.alpha;
      if (opts.shadow) font.draw(str, sx + scale, y + scale, scale, (px, py, s) => this.rect(px, py, s, s, opts.shadow, a));
      if (opts.outline) {
        for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) font.draw(str, sx + ox * scale, y + oy * scale, scale, (px, py, s) => this.rect(px, py, s, s, opts.outline, a));
      }
      font.draw(str, sx, y, scale, (px, py, s) => this.rect(px, py, s, s, c, a));
      return wpx;
    }
    sprite(spr, x, y, opts = {}) {
      const sc = opts.scale || 1, a = opts.alpha == null ? 1 : opts.alpha;
      const tint = opts.tint ? parseColor(opts.tint) : null;
      const tk = opts.tintAmount == null ? 0.5 : opts.tintAmount;
      for (let sy = 0; sy < spr.h; sy++) for (let sx = 0; sx < spr.w; sx++) {
        const si = sy * spr.w + sx;
        if (!spr.mask[si]) continue;
        let r = spr.px[si * 3], g = spr.px[si * 3 + 1], b = spr.px[si * 3 + 2];
        if (tint) { r = lerp(r, tint[0], tk); g = lerp(g, tint[1], tk); b = lerp(b, tint[2], tk); }
        const dx = opts.flipX ? spr.w - 1 - sx : sx;
        const X = Math.floor(x + dx * sc), Y = Math.floor(y + sy * sc);
        for (let yy = 0; yy < sc; yy++) for (let xx = 0; xx < sc; xx++) {
          const px = X + xx, py = Y + yy;
          if (px >= 0 && py >= 0 && px < this.w && py < this.h) this._put((py * this.w + px) * 3, r, g, b, a);
        }
      }
      return this;
    }
  }
  // Pixel-art sprite from lines of text: '.' or ' ' = transparent.
  function sprite(rows, colors) {
    const h = rows.length, w = Math.max(...rows.map((r) => r.length));
    const px = new Float32Array(w * h * 3), mask = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const ch = rows[y][x];
      if (!ch || ch === '.' || ch === ' ') continue;
      const col = colors[ch];
      if (col == null) throw new Error('Sprite: no colour for "' + ch + '"');
      const c = parseColor(col);
      const i = y * w + x;
      px[i * 3] = c[0]; px[i * 3 + 1] = c[1]; px[i * 3 + 2] = c[2]; mask[i] = 1;
    }
    return { w, h, px, mask };
  }

  /* ------------------------------------------------------------------ GLSL */
  const GLSL_COMMON = `
#define PAL_MAX ${PAL_MAX}
uniform vec3 uPal[PAL_MAX];
uniform vec3 uPalLab[PAL_MAX];
uniform int uPalN;
uniform float uPenalty;
uniform float uStrength;
uniform float uExposure;
uniform float uContrast;
uniform float uSaturation;
uniform float uSoftClip;
uniform vec3 uDark;
float luma(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 lin2srgb(vec3 c){
  c = max(c, vec3(0.0));
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
}
vec3 srgb2lin(vec3 c){
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));
}
vec3 lin2lab(vec3 c){
  float l = 0.4122214708 * c.r + 0.5363325363 * c.g + 0.0514459929 * c.b;
  float m = 0.2119034982 * c.r + 0.6806995451 * c.g + 0.1073969566 * c.b;
  float s = 0.0883024619 * c.r + 0.2817188376 * c.g + 0.6299787005 * c.b;
  l = pow(max(l, 0.0), 1.0 / 3.0); m = pow(max(m, 0.0), 1.0 / 3.0); s = pow(max(s, 0.0), 1.0 / 3.0);
  return vec3(0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
              1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
              0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s);
}
float softClip1(float x){ return x < 0.8 ? x : 0.8 + 0.2 * (1.0 - exp(-(x - 0.8) / 0.2)); }
vec3 safeColor(vec3 c){
  if (any(isnan(c)) || any(isinf(c))) return vec3(0.0);
  return max(c, vec3(0.0));
}
vec3 grade(vec3 c){
  c = safeColor(c) * uExposure;
  if (uSoftClip > 0.5) c = vec3(softClip1(c.r), softClip1(c.g), softClip1(c.b));
  vec3 s = lin2srgb(clamp(c, 0.0, 1.0));
  s = (s - 0.5) * uContrast + 0.5;
  float l = dot(s, vec3(0.299, 0.587, 0.114));
  s = mix(vec3(l), s, uSaturation);
  return srgb2lin(clamp(s, 0.0, 1.0));
}
int palNearest(vec3 lab){
  int bi = 0; float bd = 1e9;
  for (int i = 0; i < PAL_MAX; i++){
    if (i >= uPalN) break;
    vec3 d = lab - uPalLab[i];
    float dd = dot(d, d);
    if (dd < bd){ bd = dd; bi = i; }
  }
  return bi;
}
// Pair dithering: nearest colour + best partner along the segment.
vec3 matchLab(vec3 lin){ vec3 l = lin2lab(lin); return vec3(l.x, l.yz * ${CHROMA.toFixed(3)}); }
vec3 palDither(vec3 lin, float thr){
  vec3 lab = matchLab(lin);
  int bi = palNearest(lab);
  vec3 a = uPalLab[bi];
  vec3 da = lab - a;
  float be = 1e9;
  int bj = bi; float bt = 0.0; float bl = 0.0;
  float ct = length(lab.yz);
  float cb = length(a.yz);
  for (int j = 0; j < PAL_MAX; j++){
    if (j >= uPalN) break;
    if (j == bi) continue;
    float cp = length(uPalLab[j].yz);
    if (ct > ${HUE_TGT.toFixed(3)} && cp > ${HUE_PAR.toFixed(3)} && dot(lab.yz, uPalLab[j].yz) < ${HUE_COS.toFixed(3)} * ct * cp) continue;
    if (cb > ${HUE_PAR.toFixed(3)} && cp > ${HUE_PAR.toFixed(3)} && dot(a.yz, uPalLab[j].yz) < ${HUE_OPP.toFixed(3)} * cb * cp) continue;
    vec3 ab = uPalLab[j] - a;
    float L2 = max(dot(ab, ab), 1e-6);
    float tr = dot(da, ab) / L2;
    if (tr <= 0.0) continue;
    float tt = min(tr, 1.0);
    vec3 d = da - ab * tt;
    float e = dot(d, d) + uPenalty * L2 * tt * (1.0 - tt);
    if (e < be){ be = e; bj = j; bt = tt; bl = L2; }
  }
  if (bj != bi){
    vec3 b = uPalLab[bj];
    float dist = sqrt(bl), t0 = uPenalty / (1.0 + uPenalty), cpb = length(b.yz);
    bool sameHue = cb <= ${HUE_PAR.toFixed(3)} || cpb <= ${HUE_PAR.toFixed(3)} || dot(a.yz, b.yz) >= ${FADE_HUE.toFixed(3)} * cb * cpb;
    if (sameHue && abs(b.x - a.x) >= ${FADE_L.toFixed(3)} * dist) t0 = min(t0, ${FADE.toFixed(3)} * dist);
    if (bt < t0) bt = 0.0;
  }
  return (thr < bt * uStrength) ? uPal[bj] : uPal[bi];
}
vec3 palQuant(vec3 lin){ return uPal[palNearest(matchLab(lin))]; }
`;
  const GLSL_VERT = `
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;
  const FRAG_TILT = `
uniform sampler2D tSrc;
uniform vec2 uSrcRes;
uniform float uFocus;
uniform float uBand;
uniform float uFalloff;
uniform float uBlur;
varying vec2 vUv;
void main(){
  float d = abs(vUv.y - uFocus);
  float r = uBlur * smoothstep(uBand, uBand + uFalloff, d);
  vec3 acc = texture2D(tSrc, vUv).rgb;
  float wsum = 1.0;
  if (r > 0.35) {
    for (int i = 1; i <= 28; i++) {
      float fi = float(i);
      float rr = sqrt(fi / 28.0) * r;
      float a = fi * 2.3999632;
      vec2 off = vec2(cos(a), sin(a)) * rr / uSrcRes;
      acc += texture2D(tSrc, vUv + off).rgb;
      wsum += 1.0;
    }
  }
  gl_FragColor = vec4(acc / wsum, 1.0);
}
`;
  const FRAG_DITHER = GLSL_COMMON + `
uniform sampler2D tSrc;
uniform sampler2D tThr;
uniform float uThrSize;
uniform vec2 uThrOffset;
uniform float uLod;
varying vec2 vUv;
void main(){
  vec3 c = grade(textureLod(tSrc, vUv, uLod).rgb);
  vec2 p = floor(gl_FragCoord.xy) + uThrOffset;
  float thr = texture2D(tThr, (p + 0.5) / uThrSize).r;
  gl_FragColor = vec4(palDither(c, thr), 1.0);
}
`;
  // Graded sRGB output without dithering: read back by the CPU for Floyd-Steinberg / Atkinson.
  const FRAG_GRADE = GLSL_COMMON + `
uniform sampler2D tSrc;
uniform float uLod;
varying vec2 vUv;
void main(){ gl_FragColor = vec4(lin2srgb(grade(textureLod(tSrc, vUv, uLod).rgb)), 1.0); }
`;
  const FRAG_HALFTONE = GLSL_COMMON + `
uniform sampler2D tSrc;
uniform vec2 uRes;
uniform float uCell;
uniform vec3 uPaper;
uniform float uLod;
varying vec2 vUv;
vec2 rot2(vec2 p, float a){ float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
float inkOf(vec3 s, int ch){
  float k = 1.0 - max(max(s.r, s.g), s.b);
  float ik = 1.0 / max(1.0 - k, 1e-4);
  if (ch == 0) return (1.0 - s.r - k) * ik;
  if (ch == 1) return (1.0 - s.g - k) * ik;
  if (ch == 2) return (1.0 - s.b - k) * ik;
  return k;
}
float screenDot(vec2 frag, float ang, int ch, vec2 shift){
  vec2 p = rot2(frag + shift, ang) / uCell;
  vec2 cc = floor(p) + 0.5;
  vec2 cFrag = rot2(cc * uCell, -ang) - shift;
  vec3 s = lin2srgb(grade(textureLod(tSrc, clamp(cFrag / uRes, 0.0, 1.0), uLod).rgb));
  float v = clamp(inkOf(s, ch), 0.0, 1.0);
  float r = sqrt(v) * 0.66;
  float d = length(p - cc);
  float aa = 1.0 / uCell;
  return 1.0 - smoothstep(r - aa, r + aa, d);
}
float grain(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  vec2 frag = gl_FragCoord.xy;
  float c = screenDot(frag, 0.2618, 0, vec2(0.0));
  float m = screenDot(frag, 1.3090, 1, vec2(0.6, -0.4));
  float y = screenDot(frag, 0.0, 2, vec2(-0.5, 0.3));
  float k = screenDot(frag, 0.7854, 3, vec2(0.0));
  vec3 col = uPaper * (0.965 + 0.035 * grain(floor(frag / 2.0)));
  col *= mix(vec3(1.0), vec3(0.0, 0.62, 0.88), c * 0.92);
  col *= mix(vec3(1.0), vec3(0.92, 0.13, 0.52), m * 0.92);
  col *= mix(vec3(1.0), vec3(1.0, 0.88, 0.06), y * 0.92);
  col *= mix(vec3(1.0), vec3(0.14, 0.12, 0.15), k * 0.96);
  gl_FragColor = vec4(col, 1.0);
}
`;
  // CRT glow: blur of the dithered image, at low resolution.
  const FRAG_BLOOM = `
uniform sampler2D tSrc;
uniform vec2 uSrcRes;
varying vec2 vUv;
vec3 s2l(vec3 c){ return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c)); }
void main(){
  vec3 acc = vec3(0.0); float ws = 0.0;
  for (int j = -3; j <= 3; j++) for (int i = -3; i <= 3; i++) {
    float w = exp(-float(i * i + j * j) / 6.0);
    acc += s2l(texture2D(tSrc, vUv + vec2(float(i), float(j)) / uSrcRes).rgb) * w;
    ws += w;
  }
  gl_FragColor = vec4(acc / ws, 1.0);
}
`;
  const FRAG_CRT = GLSL_COMMON + `
uniform sampler2D tSrc;
uniform sampler2D tBloom;
uniform vec2 uSrcRes;
uniform vec2 uRes;
uniform float uTime;
uniform float uCurve;
uniform float uScan;
uniform float uMaskStr;
uniform float uBloom;
uniform float uFlicker;
uniform float uTriad;
varying vec2 vUv;
vec3 texel(float x, float y){
  vec2 uv = (vec2(clamp(x, 0.0, uSrcRes.x - 1.0), clamp(y, 0.0, uSrcRes.y - 1.0)) + 0.5) / uSrcRes;
  return srgb2lin(texture2D(tSrc, uv).rgb);
}
void main(){
  vec2 c = vUv * 2.0 - 1.0;
  c *= vec2(1.0 + c.y * c.y * 0.045 * uCurve, 1.0 + c.x * c.x * 0.06 * uCurve);
  vec2 uv = c * 0.5 + 0.5;
  vec2 q = abs(c);
  float edge = smoothstep(1.0, 0.985, q.x) * smoothstep(1.0, 0.98, q.y);
  if (q.x > 1.0 || q.y > 1.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  vec2 sp = uv * uSrcRes;
  float row = floor(sp.y);
  float fy = sp.y - row - 0.5;
  float fx = sp.x - 0.5;
  float x0 = floor(fx);
  float tx = smoothstep(0.15, 0.85, fx - x0);
  vec3 a0 = mix(texel(x0, row), texel(x0 + 1.0, row), tx);
  float rowN = row + (fy > 0.0 ? 1.0 : -1.0);
  vec3 a1 = mix(texel(x0, rowN), texel(x0 + 1.0, rowN), tx);
  float w0 = mix(0.30, 0.46, clamp(luma(a0) * 1.4, 0.0, 1.0));
  float w1 = mix(0.30, 0.46, clamp(luma(a1) * 1.4, 0.0, 1.0));
  float d0 = abs(fy), d1 = 1.0 - d0;
  vec3 beam = a0 * exp(-d0 * d0 / (2.0 * w0 * w0)) + a1 * exp(-d1 * d1 / (2.0 * w1 * w1));
  vec3 col = mix(a0, beam * 1.22, uScan);
  vec3 bl = texture2D(tBloom, uv).rgb;
  col += bl * uBloom;
  float mx = mod(floor(gl_FragCoord.x / uTriad), 3.0);
  vec3 mask = vec3(1.0 - uMaskStr);
  if (mx < 0.5) mask.r = 1.0; else if (mx < 1.5) mask.g = 1.0; else mask.b = 1.0;
  col *= mask * (1.0 + uMaskStr * 0.85);
  col *= 1.0 + uFlicker * (0.6 * sin(uTime * 377.0) + 0.4 * sin(uTime * 61.0 + 1.3));
  vec2 vv = uv * (1.0 - uv);
  col *= pow(clamp(vv.x * vv.y * 16.0, 0.0, 1.0), 0.18) * edge;
  gl_FragColor = vec4(lin2srgb(col), 1.0);
}
`;
  const FRAG_BRAILLE = GLSL_COMMON + `
uniform sampler2D tSrc;
uniform sampler2D tThr;
uniform float uThrSize;
uniform vec2 uSrcRes;
uniform vec2 uRes;
uniform float uPitch;
uniform float uLod;
varying vec2 vUv;
void main(){
  vec2 frag = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 fd = frag / uPitch;
  vec2 dotc = floor(fd);
  vec2 local = fd - dotc - 0.5;
  vec2 cell = floor(dotc / vec2(2.0, 4.0));
  vec2 inCell = dotc - cell * vec2(2.0, 4.0);
  vec2 uvS = (vec2(dotc.x, uSrcRes.y - 1.0 - dotc.y) + 0.5) / uSrcRes;
  vec3 c = grade(textureLod(tSrc, uvS, uLod).rgb);
  float l = luma(lin2srgb(c));
  float thr = texture2D(tThr, (dotc + 0.5) / uThrSize).r;
  float on = step(thr, l * 1.08);
  vec3 fg = palQuant(c * 1.25 + 0.02);
  float rr = 0.34;
  float aa = 1.2 / uPitch;
  float m = 1.0 - smoothstep(rr - aa, rr + aa, length(local));
  // small gap between braille cells (2x4 dots): reads like a terminal
  float gap = (inCell.x > 0.5 && local.x > 0.42) || (inCell.y > 2.5 && local.y > 0.42) ? 0.0 : 1.0;
  vec3 col = mix(uDark, fg, on * m * gap);
  gl_FragColor = vec4(col, 1.0);
}
`;
  const FRAG_BLOCKS = GLSL_COMMON + `
uniform sampler2D tSrc;
uniform sampler2D tThr;
uniform float uThrSize;
uniform vec2 uSrcRes;
uniform vec2 uRes;
uniform float uBlock;
uniform float uGap;
uniform float uLod;
varying vec2 vUv;
void main(){
  vec2 frag = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 b = floor(frag / uBlock);
  vec2 uvS = (vec2(b.x, uSrcRes.y - 1.0 - b.y) + 0.5) / uSrcRes;
  vec3 c = grade(textureLod(tSrc, uvS, uLod).rgb);
  float thr = texture2D(tThr, (b + 0.5) / uThrSize).r;
  vec3 col = palDither(c, thr);
  vec2 inCell = frag - vec2(b.x, floor(b.y / 2.0) * 2.0) * uBlock;
  float sep = (inCell.x < uGap || inCell.y < uGap) ? 0.8 : 1.0;
  gl_FragColor = vec4(col * sep, 1.0);
}
`;
  const ASCII_RAMP = ' .-:+=o*%&@#';
  const ASCII_DIR = '-/|\\';
  const FRAG_ASCII = GLSL_COMMON + `
uniform sampler2D tSrc;
uniform sampler2D tThr;
uniform sampler2D tFont;
uniform float uThrSize;
uniform vec2 uSrcRes;
uniform vec2 uRes;
uniform vec2 uCell;
uniform float uScale;
uniform float uGlyphs;
uniform float uRamp;
uniform float uEdge;
uniform float uLod;
varying vec2 vUv;
float lumAt(vec2 uv){ return luma(lin2srgb(grade(textureLod(tSrc, uv, uLod).rgb))); }
void main(){
  vec2 frag = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 cell = floor(frag / uCell);
  vec2 uvS = (vec2(cell.x, uSrcRes.y - 1.0 - cell.y) + 0.5) / uSrcRes;
  vec3 c = grade(textureLod(tSrc, uvS, uLod).rgb);
  float l = luma(lin2srgb(c));
  vec2 px = 1.0 / uSrcRes;
  float gx = lumAt(uvS + vec2(px.x, 0.0)) - lumAt(uvS - vec2(px.x, 0.0));
  float gy = lumAt(uvS + vec2(0.0, px.y)) - lumAt(uvS - vec2(0.0, px.y));
  float gm = length(vec2(gx, gy));
  float thr = texture2D(tThr, (cell + 0.5) / uThrSize).r;
  float gi = clamp(floor(l * (uRamp - 1.0) + thr), 0.0, uRamp - 1.0);
  if (gm > uEdge && l > 0.12) {
    float a = mod(atan(gy, gx), 3.14159265);
    float sector = floor(mod(a / 0.78539816 + 0.5, 4.0));
    // horizontal gradient -> vertical stroke, etc.
    if (sector < 0.5) gi = uRamp + 2.0;
    else if (sector < 1.5) gi = uRamp + 3.0;
    else if (sector < 2.5) gi = uRamp + 0.0;
    else gi = uRamp + 1.0;
  }
  vec2 inCell = frag - cell * uCell;
  vec2 fp = floor(inCell / uScale);
  float on = 0.0;
  if (fp.x < 6.0 && fp.y < 8.0) on = texture2D(tFont, (vec2(gi * 6.0 + fp.x, fp.y) + 0.5) / vec2(uGlyphs * 6.0, 8.0)).r;
  vec3 fg = palQuant(c * 1.35 + 0.015);
  vec3 bg = palQuant(c * 0.2);
  gl_FragColor = vec4(mix(bg, fg, on), 1.0);
}
`;

  /* --------------------------------------------------------- WebGL pipeline */
  function makeDataTex(THREE, data, w, h, opts = {}) {
    const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
    tex.magFilter = opts.filter || THREE.NearestFilter;
    tex.minFilter = opts.minFilter || opts.filter || THREE.NearestFilter;
    tex.wrapS = tex.wrapT = opts.wrap || THREE.ClampToEdgeWrapping;
    tex.generateMipmaps = !!opts.mipmaps;
    tex.flipY = false;
    if (opts.srgb) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }
  function thresholdTexture(THREE, kind) {
    const map = thresholdMap(kind);
    const S = map.size, data = new Uint8Array(S * S * 4);
    for (let i = 0; i < S * S; i++) { const v = Math.round(map.data[i] * 255); data[i * 4] = v; data[i * 4 + 1] = v; data[i * 4 + 2] = v; data[i * 4 + 3] = 255; }
    return { tex: makeDataTex(THREE, data, S, S, { wrap: THREE.RepeatWrapping }), size: S };
  }
  function fontTexture(THREE) {
    const glyphs = ASCII_RAMP + ASCII_DIR;
    const n = glyphs.length, W = n * 6, H = 8;
    const data = new Uint8Array(W * H * 4);
    [...glyphs].forEach((ch, gi) => {
      const rows = (GLYPHS[ch] || GLYPHS['?']);
      rows.forEach((bits, ry) => {
        for (let cx = 0; cx < 5; cx++) if (bits & (16 >> cx)) {
          const o = (ry * W + gi * 6 + cx) * 4;
          data[o] = data[o + 1] = data[o + 2] = data[o + 3] = 255;
        }
      });
    });
    return { tex: makeDataTex(THREE, data, W, H), glyphs: n };
  }

  class Pipeline {
    constructor(THREE, canvas, opts) {
      this.THREE = THREE;
      this.opts = opts;
      const r = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: true, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
      r.setPixelRatio(1);
      r.outputColorSpace = THREE.SRGBColorSpace;
      r.shadowMap.enabled = !!opts.shadows;
      r.shadowMap.type = THREE.PCFSoftShadowMap;
      this.renderer = r;
      this.gl = r.getContext();
      this.fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      this.fsScene = new THREE.Scene();
      this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
      this.quad.frustumCulled = false;
      this.fsScene.add(this.quad);
      const V3 = () => new THREE.Vector3();
      this.common = {
        uPal: { value: Array.from({ length: PAL_MAX }, V3) },
        uPalLab: { value: Array.from({ length: PAL_MAX }, V3) },
        uPalN: { value: 2 },
        uPenalty: { value: opts.penalty == null ? PENALTY : opts.penalty },
        uStrength: { value: 1 },
        uExposure: { value: 1 },
        uContrast: { value: 1 },
        uSaturation: { value: 1 },
        uSoftClip: { value: opts.softClip === false ? 0 : 1 },
        uDark: { value: V3() },
      };
      const thr = thresholdTexture(THREE, 'bayer8');
      this.thr = { tex: thr.tex, size: thr.size, kind: 'bayer8' };
      const ft = fontTexture(THREE);
      const shared = {
        tThr: { value: this.thr.tex }, uThrSize: { value: this.thr.size }, uThrOffset: { value: new THREE.Vector2() },
        uLod: { value: 0 }, uSrcRes: { value: new THREE.Vector2(1, 1) }, uRes: { value: new THREE.Vector2(1, 1) }, uTime: { value: 0 },
      };
      this.shared = shared;
      const mk = (frag, extra) => new THREE.ShaderMaterial({
        vertexShader: GLSL_VERT, fragmentShader: frag, depthTest: false, depthWrite: false,
        uniforms: Object.assign({}, this.common, shared, extra || {}),
      });
      this.mats = {
        tilt: new THREE.ShaderMaterial({
          vertexShader: GLSL_VERT, fragmentShader: FRAG_TILT, depthTest: false, depthWrite: false,
          uniforms: { tSrc: { value: null }, uSrcRes: shared.uSrcRes, uFocus: { value: 0.5 }, uBand: { value: 0.16 }, uFalloff: { value: 0.22 }, uBlur: { value: 6 } },
        }),
        dither: mk(FRAG_DITHER, { tSrc: { value: null } }),
        grade: mk(FRAG_GRADE, { tSrc: { value: null } }),
        halftone: mk(FRAG_HALFTONE, { tSrc: { value: null }, uCell: { value: 8 }, uPaper: { value: new THREE.Vector3(0.96, 0.925, 0.84) } }),
        bloom: new THREE.ShaderMaterial({ vertexShader: GLSL_VERT, fragmentShader: FRAG_BLOOM, depthTest: false, depthWrite: false, uniforms: { tSrc: { value: null }, uSrcRes: shared.uSrcRes } }),
        crt: mk(FRAG_CRT, { tSrc: { value: null }, tBloom: { value: null }, uCurve: { value: 1 }, uScan: { value: 0.85 }, uMaskStr: { value: 0.32 }, uBloom: { value: 0.55 }, uFlicker: { value: 0.012 }, uTriad: { value: 1 } }),
        braille: mk(FRAG_BRAILLE, { tSrc: { value: null }, uPitch: { value: 6 } }),
        blocks: mk(FRAG_BLOCKS, { tSrc: { value: null }, uBlock: { value: 12 }, uGap: { value: 1 } }),
        ascii: mk(FRAG_ASCII, { tSrc: { value: null }, tFont: { value: ft.tex }, uCell: { value: new THREE.Vector2(12, 16) }, uScale: { value: 2 }, uGlyphs: { value: ft.glyphs }, uRamp: { value: ASCII_RAMP.length }, uEdge: { value: 0.22 } }),
      };
      this.rt = {};
      this.size = { srcW: 0, srcH: 0, outW: 0, outH: 0 };
    }
    setPalette(pal) {
      const P = palette(pal);
      for (let i = 0; i < PAL_MAX; i++) {
        const c = P.rgb[Math.min(i, P.n - 1)], l = matchLab(P.lab[Math.min(i, P.n - 1)]);
        this.common.uPal.value[i].set(c[0], c[1], c[2]);
        this.common.uPalLab.value[i].set(l[0], l[1], l[2]);
      }
      this.common.uPalN.value = P.n;
      const d = P.rgb[P.dark];
      this.common.uDark.value.set(d[0], d[1], d[2]);
      this.palette = P;
    }
    setThreshold(kind) {
      const k = (kind === 'bayer2' || kind === 'bayer4' || kind === 'bayer8' || kind === 'blue') ? kind : 'bayer8';
      if (this.thr.kind === k) return;
      const t = thresholdTexture(this.THREE, k);
      this.thr.tex.dispose();
      this.thr = { tex: t.tex, size: t.size, kind: k };
      this.shared.tThr.value = t.tex;
      this.shared.uThrSize.value = t.size;
    }
    setGrade(g = {}) {
      this.common.uExposure.value = g.exposure == null ? 1 : g.exposure;
      this.common.uContrast.value = g.contrast == null ? 1 : g.contrast;
      this.common.uSaturation.value = g.saturation == null ? 1 : g.saturation;
      this.common.uStrength.value = g.strength == null ? 1 : g.strength;
      if (g.penalty != null) this.common.uPenalty.value = g.penalty;
    }
    _rt(name, w, h, opts) {
      const THREE = this.THREE;
      const cur = this.rt[name];
      if (cur && cur.width === w && cur.height === h) return cur;
      if (cur) cur.dispose();
      const rt = new THREE.WebGLRenderTarget(w, h, Object.assign({
        type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false,
        minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false,
      }, opts));
      this.rt[name] = rt;
      return rt;
    }
    resize(srcW, srcH, outW, outH, msaa) {
      const THREE = this.THREE;
      this.size = { srcW, srcH, outW, outH };
      this.renderer.setSize(outW, outH, false);
      this._rt('scene', srcW, srcH, { depthBuffer: true, samples: msaa ? 4 : 0 });
      this._rt('tilt', srcW, srcH, {});
      this._rt('dither', srcW, srcH, { type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
      this._rt('bloom', Math.max(1, srcW >> 1), Math.max(1, srcH >> 1), {});
      this._rt('graded', srcW, srcH, { type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
      this.shared.uSrcRes.value.set(srcW, srcH);
      this.shared.uRes.value.set(outW, outH);
    }
    pass(mat, target) {
      this.quad.material = mat;
      this.renderer.setRenderTarget(target || null);
      this.renderer.render(this.fsScene, this.fsCam);
    }
    renderScene(scene, camera) {
      this.renderer.setRenderTarget(this.rt.scene);
      this.renderer.render(scene, camera);
      return this.rt.scene.texture;
    }
    tilt(srcTex, tilt) {
      const m = this.mats.tilt;
      m.uniforms.tSrc.value = srcTex;
      m.uniforms.uFocus.value = 1 - tilt.focus;
      m.uniforms.uBand.value = tilt.band;
      m.uniforms.uFalloff.value = tilt.falloff;
      m.uniforms.uBlur.value = tilt.blurSrc;
      this.pass(m, this.rt.tilt);
      return this.rt.tilt.texture;
    }
    // Final output for the mode. `params` holds the mode's own sizes.
    output(mode, srcTex, params) {
      const M = this.mats;
      this.shared.uLod.value = params.lod || 0;
      this.shared.uTime.value = params.time || 0;
      if (mode === 'dither') { M.dither.uniforms.tSrc.value = srcTex; this.pass(M.dither, null); return; }
      if (mode === 'crt') {
        let dithered = params.preDithered;
        if (!dithered) { M.dither.uniforms.tSrc.value = srcTex; this.pass(M.dither, this.rt.dither); dithered = this.rt.dither.texture; }
        M.bloom.uniforms.tSrc.value = dithered; this.pass(M.bloom, this.rt.bloom);
        M.crt.uniforms.tSrc.value = dithered; M.crt.uniforms.tBloom.value = this.rt.bloom.texture;
        M.crt.uniforms.uTriad.value = params.triad || 1;
        this.pass(M.crt, null);
        return;
      }
      if (mode === 'halftone') { M.halftone.uniforms.tSrc.value = srcTex; M.halftone.uniforms.uCell.value = params.cell; this.pass(M.halftone, null); return; }
      if (mode === 'braille') { M.braille.uniforms.tSrc.value = srcTex; M.braille.uniforms.uPitch.value = params.pitch; this.pass(M.braille, null); return; }
      if (mode === 'blocks') { M.blocks.uniforms.tSrc.value = srcTex; M.blocks.uniforms.uBlock.value = params.block; M.blocks.uniforms.uGap.value = params.gap; this.pass(M.blocks, null); return; }
      if (mode === 'ascii') {
        M.ascii.uniforms.tSrc.value = srcTex;
        M.ascii.uniforms.uCell.value.set(params.cellW, params.cellH);
        M.ascii.uniforms.uScale.value = params.scale;
        this.pass(M.ascii, null);
      }
    }
    // Graded image (sRGB) read back by the CPU for error diffusion.
    readGraded(srcTex, w, h, out) {
      this.shared.uLod.value = 0;
      this.mats.grade.uniforms.tSrc.value = srcTex;
      this.pass(this.mats.grade, this.rt.graded);
      const buf = out && out.length === w * h * 4 ? out : new Uint8Array(w * h * 4);
      this.renderer.readRenderTargetPixels(this.rt.graded, 0, 0, w, h, buf);
      return buf;
    }
    readOutput(w, h) {
      const gl = this.gl, buf = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      const row = w * 4, flipped = new Uint8Array(buf.length);
      for (let y = 0; y < h; y++) flipped.set(buf.subarray((h - 1 - y) * row, (h - y) * row), y * row);
      return flipped;
    }
    dispose() {
      Object.values(this.rt).forEach((t) => t.dispose());
      Object.values(this.mats).forEach((m) => m.dispose());
      this.thr.tex.dispose();
      this.renderer.dispose();
    }
  }

  /* --------------------------------------------------------- display geometry */
  // For a mode, works out the size of the source (scene or dither grid) and of the output.
  function layoutFor(mode, cssW, cssH, dpr, o) {
    const maxPx = o.maxPixels || 2400000;
    let d = Math.min(dpr, o.maxDpr || 2);
    if (cssW * cssH * d * d > maxPx) d = Math.sqrt(maxPx / (cssW * cssH));
    const outW = Math.max(1, Math.round(cssW * d)), outH = Math.max(1, Math.round(cssH * d));
    const scale = Math.max(1, Math.round(d));
    if (mode === 'dither') {
      const ps = Math.max(1, Math.round((o.pixelSize || 2) * dpr));
      const srcW = Math.max(1, Math.floor((cssW * dpr) / ps)), srcH = Math.max(1, Math.floor((cssH * dpr) / ps));
      return { srcW, srcH, outW: srcW, outH: srcH, cssW: (srcW * ps) / dpr, cssH: (srcH * ps) / dpr, devPx: ps };
    }
    if (mode === 'crt') {
      const unit = o.crtPixel || 3;
      return { srcW: Math.max(1, Math.floor(cssW / unit)), srcH: Math.max(1, Math.floor(cssH / unit)), outW, outH, cssW, cssH, triad: scale };
    }
    if (mode === 'halftone') {
      return { srcW: Math.max(1, Math.round(cssW / 2)), srcH: Math.max(1, Math.round(cssH / 2)), outW, outH, cssW, cssH, cell: (o.halftoneCell || 7) * d };
    }
    if (mode === 'braille') {
      const pitch = Math.max(2, Math.round((o.braillePitch || 3) * d));
      return { srcW: Math.max(1, Math.floor(outW / pitch)), srcH: Math.max(1, Math.floor(outH / pitch)), outW, outH, cssW, cssH, pitch };
    }
    if (mode === 'blocks') {
      const block = Math.max(2, Math.round((o.block || 6) * d));
      return { srcW: Math.max(1, Math.floor(outW / block)), srcH: Math.max(1, Math.floor(outH / block)), outW, outH, cssW, cssH, block, gap: Math.max(1, Math.round(d * 0.75)) };
    }
    const cellW = 6 * scale, cellH = 8 * scale;
    return { srcW: Math.max(1, Math.floor(outW / cellW)), srcH: Math.max(1, Math.floor(outH / cellH)), outW, outH, cssW, cssH, cellW, cellH, scale };
  }

  /* ----------------------------------------------------------- seekable clock */
  class Clock {
    constructor(period, speed = 1) { this.period = period > 0 ? period : 0; this.speed = speed; this.t = 0; this.last = null; this.playing = true; }
    tick(nowMs) {
      if (this.last == null || !this.playing) { this.last = nowMs; return this.t; }
      const dt = Math.min(0.1, Math.max(0, (nowMs - this.last) / 1000)) * this.speed;
      this.last = nowMs;
      this.t += dt;
      if (this.period > 0) this.t %= this.period;
      return this.t;
    }
    seek(t) { this.t = this.period > 0 ? ((t % this.period) + this.period) % this.period : Math.max(0, t); this.last = null; }
  }

  /* ---------------------------------------------------------------------- UI */
  const UI_CSS = `
.dk-root{position:relative;overflow:hidden;background:var(--dk-bg,#05060b)}
.dk-root.dk-full{position:fixed;inset:0}
.dk-root.dk-back{position:fixed;inset:0;z-index:-1;pointer-events:none}
.dk-root canvas.dk-cv{position:absolute;image-rendering:pixelated;image-rendering:crisp-edges;display:block}
.dk-ui{position:absolute;left:12px;bottom:12px;display:flex;flex-wrap:wrap;gap:4px;align-items:center;z-index:5;max-width:calc(100% - 24px)}
.dk-ui button{all:unset;cursor:pointer;background:rgba(6,7,14,.82);padding:3px;line-height:0;outline:2px solid rgba(255,255,255,.14)}
.dk-ui button[aria-pressed=true]{background:rgba(255,236,170,.95);outline-color:rgba(255,236,170,.95)}
.dk-ui button:focus-visible{outline:2px solid #ffe066}
.dk-ui .dk-sep{width:6px}
.dk-title{position:absolute;left:12px;top:12px;z-index:5;line-height:0;pointer-events:none}
.dk-err{position:absolute;left:12px;right:12px;top:50%;transform:translateY(-50%);z-index:6;line-height:0;text-align:center;pointer-events:none}
.dk-play{position:absolute;right:12px;bottom:12px;z-index:5}
.dk-play button{all:unset;cursor:pointer;background:rgba(6,7,14,.86);padding:4px;line-height:0;outline:2px solid rgba(255,224,102,.8)}
.dk-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.dk-px{display:inline-block;vertical-align:middle;image-rendering:pixelated}
`;
  function injectCSS() {
    if (!HAS_DOM || document.getElementById('dk-css')) return;
    const st = document.createElement('style');
    st.id = 'dk-css';
    st.textContent = UI_CSS;
    document.head.appendChild(st);
  }
  function pixelButton(label, onClick, title) {
    const b = document.createElement('button');
    b.type = 'button';
    b.title = title || label;
    b.setAttribute('aria-label', title || label);
    b._label = label;
    b._paint = (active) => {
      b.textContent = '';
      b.appendChild(font.canvas(label, { scale: 2, color: active ? '#14101e' : '#f4efe1', pad: 1 }));
      b.setAttribute('aria-pressed', active ? 'true' : 'false');
    };
    b._paint(false);
    b.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
    return b;
  }

  /* ------------------------------------------------------------ application */
  function queryFlags() {
    if (!HAS_DOM) return {};
    const q = new URLSearchParams(location.search);
    const flag = (k) => q.has(k) && q.get(k) !== '0' && q.get(k) !== 'false';
    return {
      capture: flag('capture'),
      ui: q.has('ui') ? flag('ui') : undefined,
      mode: q.get('mode') || undefined,
      algo: q.get('algo') || undefined,
      palette: q.get('palette') || undefined,
      t: q.has('t') ? parseFloat(q.get('t')) : undefined,
      intensity: q.has('intensity') ? parseFloat(q.get('intensity')) : q.has('intensite') ? parseFloat(q.get('intensite')) : undefined,
    };
  }
  function b64(bytes) {
    let s = '';
    const CH = 0x8000;
    for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    return btoa(s);
  }

  class App {
    constructor(spec, kind) {
      this.kind = kind;
      this.spec = spec;
      this.flags = queryFlags();
      this.period = spec.period > 0 ? spec.period : 12;
      this.L = makeLoop(this.period);
      this.mode = MODES.includes(this.flags.mode) ? this.flags.mode : (MODES.includes(spec.mode) ? spec.mode : 'dither');
      this.algo = ALGOS.includes(this.flags.algo) ? this.flags.algo : (ALGOS.includes(spec.dither) ? spec.dither : 'bayer8');
      this.paletteList = [spec.palette || 'mediterranean'].concat(Object.keys(PALETTES).filter((n) => n !== spec.palette));
      this.paletteName = this.flags.palette && PALETTES[this.flags.palette] ? this.flags.palette : null;
      this.pal = palette(this.paletteName || spec.palette || 'mediterranean');
      this.clock = new Clock(this.period, spec.speed || 1);
      this.frame = 0;
      this.dirty = true;
      this.visible = true;
      this.failed = null;
      this.pointer = { x: 0.5, y: 0.5, active: false, down: false, clicks: 0 };
      this.scroll = { y: 0, p: 0 };
      this.intensity = intensityOf(this.flags.intensity != null && !Number.isNaN(this.flags.intensity) ? this.flags.intensity : spec.intensity);
      this.reduced = HAS_DOM && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
      this.stillTime = spec.still != null ? spec.still : this.period * 0.3;
      this.uiEnabled = this.flags.capture ? false : (this.flags.ui != null ? this.flags.ui : spec.ui !== false && !spec.backdrop);
      this._mount();
    }
    _mount() {
      injectCSS();
      const s = this.spec;
      let host = typeof s.container === 'string' ? document.querySelector(s.container) : s.container;
      const root = document.createElement('div');
      root.className = 'dk-root';
      if (!host) {
        root.classList.add(s.backdrop ? 'dk-back' : 'dk-full');
        document.body.appendChild(root);
        if (!s.backdrop) { document.documentElement.style.background = '#05060b'; document.body.style.margin = '0'; }
      } else {
        root.style.width = '100%'; root.style.height = '100%';
        host.appendChild(root);
      }
      root.style.setProperty('--dk-bg', s.letterbox || this.pal.hex[this.pal.dark]);
      this.root = root;
      this.cv2d = document.createElement('canvas');
      this.cv2d.className = 'dk-cv';
      this.cvgl = document.createElement('canvas');
      this.cvgl.className = 'dk-cv';
      root.appendChild(this.cvgl);
      root.appendChild(this.cv2d);
      this.ctx2d = this.cv2d.getContext('2d');
      this.ro = new ResizeObserver(() => { this.dirtyLayout = true; this.dirty = true; });
      this.ro.observe(root);
      if ('IntersectionObserver' in window) {
        this.io = new IntersectionObserver((ents) => { this.visible = ents.some((e) => e.isIntersecting); });
        this.io.observe(root);
      }
      const updatePointer = (e, down) => {
        const r = this.displayRect || root.getBoundingClientRect();
        const b = root.getBoundingClientRect();
        this.pointer.x = clamp((e.clientX - b.left - (r.left || 0)) / (r.width || b.width));
        this.pointer.y = clamp((e.clientY - b.top - (r.top || 0)) / (r.height || b.height));
        this.pointer.active = true;
        if (down != null) this.pointer.down = down;
      };
      // Page background (backdrop) or pointer: 'window': the content on top keeps its clicks,
      // and the background still follows the pointer across the whole window.
      if (s.backdrop || s.pointer === 'window') {
        window.addEventListener('pointermove', (e) => updatePointer(e), { passive: true });
        window.addEventListener('pointerdown', (e) => { updatePointer(e, true); this.pointer.clicks++; }, { passive: true });
        window.addEventListener('pointerup', () => { this.pointer.down = false; });
        document.documentElement.addEventListener('pointerleave', () => { this.pointer.active = false; });
      } else {
        root.addEventListener('pointermove', (e) => updatePointer(e));
        root.addEventListener('pointerdown', (e) => { updatePointer(e, true); this.pointer.clicks++; });
        window.addEventListener('pointerup', () => { this.pointer.down = false; });
        root.addEventListener('pointerleave', () => { this.pointer.active = false; });
      }
      if (this.uiEnabled) this._ui();
      window.addEventListener('keydown', (e) => this._key(e));
      document.addEventListener('visibilitychange', () => { this.clock.last = null; });
      // Page scroll: k.scroll.y (px) and k.scroll.p (0 at the top, 1 at the bottom).
      const onScroll = () => {
        const de = document.documentElement || {}, max = Math.max(1, ((de.scrollHeight || 0) - (window.innerHeight || 0)) || 1);
        this.scroll.y = Number.isFinite(window.scrollY) ? window.scrollY : 0;
        this.scroll.p = clamp(this.scroll.y / max) || 0;
      };
      window.addEventListener('scroll', onScroll, { passive: true });
      onScroll();
      if (this.reduced) {
        const apply = () => { if (this.reduced.matches && !this.userPlay) this.pause(true); };
        apply();
        if (this.reduced.addEventListener) this.reduced.addEventListener('change', apply);
      }
      if (this.flags.t != null && !Number.isNaN(this.flags.t)) { this.clock.seek(this.flags.t); }
      this.dirtyLayout = true;
      this._hooks();
    }
    _ui() {
      const s = this.spec;
      if (s.title) {
        const t = document.createElement('div');
        t.className = 'dk-title';
        t.appendChild(font.canvas(String(s.title).toUpperCase(), { scale: 2, color: '#f4efe1', shadow: '#05060b', pad: 2 }));
        this.root.appendChild(t);
      }
      const bar = document.createElement('div');
      bar.className = 'dk-ui';
      bar.setAttribute('role', 'toolbar');
      bar.setAttribute('aria-label', 'Render mode');
      this.modeButtons = MODES.map((m, i) => {
        const b = pixelButton(MODE_LABELS[m], () => this.setMode(m), MODE_LABELS[m] + ' render (key ' + (i + 1) + ')');
        bar.appendChild(b);
        return b;
      });
      const sep = document.createElement('span'); sep.className = 'dk-sep'; bar.appendChild(sep);
      this.algoButton = pixelButton('ALGO', () => this.cycleAlgo(), 'Dither algorithm (key A)');
      this.palButton = pixelButton('PAL', () => this.cyclePalette(), 'Palette (key P)');
      this.pauseButton = pixelButton('❚❚', () => (this.playing() ? this.pause() : this.play()), 'Pause / play (space)');
      bar.appendChild(this.algoButton); bar.appendChild(this.palButton); bar.appendChild(this.pauseButton);
      this.root.appendChild(bar);
      this.bar = bar;
      const play = document.createElement('div');
      play.className = 'dk-play';
      play.appendChild(pixelButton('▶ PLAY', () => this.play(), 'Play the animation (reduced motion is on)'));
      play.style.display = 'none';
      this.root.appendChild(play);
      this.playBox = play;
      this._paintUI();
    }
    _paintUI() {
      if (!this.bar) return;
      this.modeButtons.forEach((b, i) => b._paint(MODES[i] === this.mode));
      const lbl = (b, text) => { b._label = text; b.textContent = ''; b.appendChild(font.canvas(text, { scale: 2, color: '#f4efe1', pad: 1 })); };
      lbl(this.algoButton, ALGO_LABELS[this.algo]);
      lbl(this.palButton, this.pal.label.toUpperCase());
      lbl(this.pauseButton, this.playing() ? '❚❚' : '▶');
      if (this.playBox) this.playBox.style.display = !this.playing() && this.reduced && this.reduced.matches ? '' : 'none';
    }
    _key(e) {
      if (e.target && /input|textarea|select/i.test(e.target.tagName)) return;
      if (e.key >= '1' && e.key <= '6') { this.setMode(MODES[+e.key - 1]); e.preventDefault(); }
      else if (e.key === ' ') { this.playing() ? this.pause() : this.play(); e.preventDefault(); }
      else if (e.key === 'a' || e.key === 'A') this.cycleAlgo();
      else if (e.key === 'p' || e.key === 'P') this.cyclePalette();
      else if ((e.key === 'h' || e.key === 'H') && this.bar) this.bar.style.display = this.bar.style.display === 'none' ? '' : 'none';
    }
    playing() { return this.clock.playing; }
    pause(fromReduced) {
      this.clock.playing = false;
      if (fromReduced) this.clock.seek(this.stillTime);
      this.dirty = true; this._paintUI();
    }
    play() { this.userPlay = true; this.clock.playing = true; this.clock.last = null; this.dirty = true; this._paintUI(); }
    setMode(m) { if (!MODES.includes(m)) return; this.mode = m; this.dirtyLayout = true; this.dirty = true; this._paintUI(); }
    setAlgo(a) { if (!ALGOS.includes(a)) return; this.algo = a; this.dirty = true; this._paintUI(); }
    cycleAlgo() { this.setAlgo(ALGOS[(ALGOS.indexOf(this.algo) + 1) % ALGOS.length]); }
    setPalette(p) { this.pal = palette(p); if (this.pipe) this.pipe.setPalette(this.pal); this.dirty = true; this._paintUI(); }
    setIntensity(v) { this.intensity = intensityOf(v); this.dirty = true; }
    cyclePalette() {
      const cur = this.paletteList.indexOf(this.pal.name);
      this.setPalette(this.paletteList[(cur + 1) % this.paletteList.length]);
    }
    fail(err) {
      if (this.failed) return;
      this.failed = err;
      console.error('[dither] ' + (err && err.stack ? err.stack : err));
      const box = document.createElement('div');
      box.className = 'dk-err';
      box.appendChild(font.canvas('ERROR: ' + String(err && err.message ? err.message : err).toUpperCase().slice(0, 60), { scale: 2, color: '#ffe066', shadow: '#000000', pad: 3 }));
      this.root.appendChild(box);
      if (root.__DK) root.__DK.error = String(err && err.message ? err.message : err);
    }
    _hooks() {
      const app = this;
      root.__DK = {
        ready: false, frame: 0, error: null, title: this.spec.title || '', kind: this.kind,
        get period() { return app.period; }, get mode() { return app.mode; }, modes: MODES.slice(), algos: ALGOS.slice(),
        get time() { return app.clock.t; }, get still() { return app.stillTime; },
        seek(t) { app.clock.seek(t); app.clock.playing = false; app.renderNow(); return app.clock.t; },
        play() { app.play(); }, pause() { app.pause(); },
        setMode(m) { app.setMode(m); app.renderNow(); }, setAlgo(a) { app.setAlgo(a); app.renderNow(); }, setPalette(p) { app.setPalette(p); app.renderNow(); },
        setIntensity(v) { app.setIntensity(v); app.renderNow(); }, get intensity() { return app.intensity; },
        grab() { app.renderNow(); return app.grab(); },
      };
    }
    _layout() {
      const b = this.root.getBoundingClientRect();
      let cssW = Math.max(1, b.width), cssH = Math.max(1, b.height);
      const dpr = window.devicePixelRatio || 1;
      let offX = 0, offY = 0;
      const fixed = this.fixedSize;
      if (fixed) {
        const ar = fixed[0] / fixed[1];
        let w = cssW, h = cssW / ar;
        if (h > cssH) { h = cssH; w = cssH * ar; }
        if (this.mode === 'dither') {
          const k = Math.floor(Math.min((cssW * dpr) / fixed[0], (cssH * dpr) / fixed[1]));
          if (k >= 1) { w = (fixed[0] * k) / dpr; h = (fixed[1] * k) / dpr; }
        }
        offX = (cssW - w) / 2; offY = (cssH - h) / 2; cssW = w; cssH = h;
      }
      const L = layoutFor(this.mode, cssW, cssH, dpr, this.spec);
      if (fixed && this.mode === 'dither') { L.srcW = fixed[0]; L.srcH = fixed[1]; L.outW = fixed[0]; L.outH = fixed[1]; L.cssW = cssW; L.cssH = cssH; }
      const left = Math.round((offX + (cssW - L.cssW) / 2) * dpr) / dpr;
      const top = Math.round((offY + (cssH - L.cssH) / 2) * dpr) / dpr;
      this.displayRect = { left, top, width: L.cssW, height: L.cssH };
      for (const cv of [this.cvgl, this.cv2d]) {
        cv.style.left = left + 'px'; cv.style.top = top + 'px';
        cv.style.width = L.cssW + 'px'; cv.style.height = L.cssH + 'px';
      }
      this.L2 = L;
      this.dirtyLayout = false;
      return L;
    }
    renderNow() { this.dirty = true; this._renderFrame(performance.now(), true); }
    start() {
      const step = (now) => {
        if (this.failed) return;
        requestAnimationFrame(step);
        if (!this.visible && !this.dirty) return;
        if (!this.clock.playing && !this.dirty) return;
        if (this.spec.fps) {
          const minDt = 1000 / this.spec.fps;
          if (this.lastDraw != null && now - this.lastDraw < minDt - 1) return;
          this.lastDraw = now;
        }
        this._renderFrame(now, false);
      };
      requestAnimationFrame(step);
    }
    _renderFrame(now, forced) {
      if (this.failed) return;
      try {
        if (this.dirtyLayout) this._applyLayout(this._layout());
        const t = forced ? this.clock.t : this.clock.tick(now);
        this.draw(t);
        this.frame++;
        this.dirty = false;
        if (root.__DK) { root.__DK.frame = this.frame; root.__DK.ready = true; }
      } catch (err) {
        this.fail(err);
      }
    }
  }

  /* ---------------------------------------------------------- diorama camera */
  function cameraSpec(c = {}) {
    return {
      type: c.type || (c.ortho ? 'ortho' : 'persp'),
      fov: c.fov || 24, target: c.target || [0, 0, 0], distance: c.distance || 60,
      pitch: c.pitch == null ? 38 : c.pitch, yaw: c.yaw == null ? 30 : c.yaw,
      sweep: c.sweep == null ? 8 : c.sweep, sweepCycles: c.sweepCycles || 1,
      push: c.push == null ? 0.03 : c.push, bob: c.bob || 0, height: c.height || 30,
      near: c.near || 0.5, far: c.far || 2000,
    };
  }
  function placeCamera(THREE, camera, cs, t, period, aspect) {
    const ph = period > 0 ? t / period : 0;
    const swing = Math.sin(TAU * cs.sweepCycles * ph);
    const yaw = (cs.yaw + cs.sweep * swing) * Math.PI / 180;
    const pitch = cs.pitch * Math.PI / 180;
    const breath = 1 - cs.push * (0.5 - 0.5 * Math.cos(TAU * ph));
    const dist = cs.distance * breath;
    const tx = cs.target[0], ty = cs.target[1] + cs.bob * Math.sin(TAU * 2 * ph), tz = cs.target[2];
    camera.position.set(tx + dist * Math.cos(pitch) * Math.sin(yaw), ty + dist * Math.sin(pitch), tz + dist * Math.cos(pitch) * Math.cos(yaw));
    camera.lookAt(tx, ty, tz);
    if (camera.isOrthographicCamera) {
      const hh = (cs.height / 2) * breath;
      camera.top = hh; camera.bottom = -hh; camera.left = -hh * aspect; camera.right = hh * aspect;
    } else {
      camera.aspect = aspect;
    }
    camera.updateProjectionMatrix();
  }
  // 3D world shared by the browser and headless mode (Node tests).
  function buildWorld(THREE, spec, aspect) {
    const scene = new THREE.Scene();
    const cs = cameraSpec(spec.camera);
    const camera = cs.type === 'ortho' ? new THREE.OrthographicCamera(-1, 1, 1, -1, cs.near, cs.far) : new THREE.PerspectiveCamera(cs.fov, aspect, cs.near, cs.far);
    const P = palette(spec.palette || 'mediterranean');
    const li = spec.light || {};
    const bg = spec.background != null && typeof spec.background !== 'boolean' ? spec.background : (spec.sky ? null : P.hex[P.dark]);
    if (bg) scene.background = new THREE.Color(bg);
    if (spec.fog) scene.fog = spec.fog.density ? new THREE.FogExp2(spec.fog.color, spec.fog.density) : new THREE.Fog(spec.fog.color, spec.fog.near || 40, spec.fog.far || 200);
    const hemiCfg = li.hemi === false ? null : Object.assign({ sky: '#dce6ec', ground: '#5b4a3a', intensity: 1.4 }, li.hemi || {});
    const hemi = hemiCfg ? new THREE.HemisphereLight(hemiCfg.sky, hemiCfg.ground, hemiCfg.intensity) : null;
    if (hemi) scene.add(hemi);
    const sunCfg = li.sun === false ? null : Object.assign({ color: '#fff1d6', intensity: 2.6, dir: [-0.6, 1, 0.45], shadow: true, area: 40, mapSize: 2048, bias: -0.0006 }, li.sun || {});
    let sun = null;
    if (sunCfg) {
      sun = new THREE.DirectionalLight(sunCfg.color, sunCfg.intensity);
      const d = new THREE.Vector3(...sunCfg.dir).normalize().multiplyScalar(120);
      const tgt = cs.target;
      sun.position.set(tgt[0] + d.x, tgt[1] + d.y, tgt[2] + d.z);
      sun.target.position.set(tgt[0], tgt[1], tgt[2]);
      scene.add(sun.target);
      if (sunCfg.shadow) {
        sun.castShadow = true;
        sun.shadow.mapSize.set(sunCfg.mapSize, sunCfg.mapSize);
        const a = sunCfg.area;
        Object.assign(sun.shadow.camera, { left: -a, right: a, top: a, bottom: -a, near: 1, far: 300 });
        sun.shadow.bias = sunCfg.bias;
        sun.shadow.normalBias = 0.02;
      }
      scene.add(sun);
    }
    if (spec.sky) scene.add(skyDome(THREE, spec.sky));
    const seeded = rng(spec.seed || 1);
    const k = {
      THREE, scene, camera, sun, hemi, palette: P, pal: P.color, period: spec.period > 0 ? spec.period : 12,
      L: makeLoop(spec.period > 0 ? spec.period : 12), rng: seeded, random: seeded, noise2, fbm2, loopNoise, ease, motion, clamp, lerp, smoothstep, fract, TAU,
      kit: api.kit, pointer: { x: 0.5, y: 0.5, active: false, down: false, clicks: 0 }, scroll: { y: 0, p: 0 }, aspect,
      add(...objs) { objs.forEach((o) => scene.add(o)); return objs[0]; },
      t: 0, phase: 0, state: {},
    };
    return { scene, camera, cs, k };
  }
  function skyDome(THREE, sky) {
    const geo = new THREE.SphereGeometry(900, 24, 16);
    const top = new THREE.Color(sky.top || '#7fb2e6'), mid = new THREE.Color(sky.horizon || sky.mid || '#e9e2c8'), bot = new THREE.Color(sky.bottom || sky.horizon || '#e9e2c8');
    const pos = geo.attributes.position, cols = new Float32Array(pos.count * 3), c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / 900;
      if (y >= 0) c.copy(mid).lerp(top, Math.pow(y, sky.curve || 0.6)); else c.copy(mid).lerp(bot, Math.min(1, -y * 3));
      cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
    m.renderOrder = -10;
    m.frustumCulled = false;
    return m;
  }
  function stepWorld(THREE, world, spec, t, aspect) {
    const k = world.k;
    k.t = t; k.phase = k.period > 0 ? t / k.period : 0;
    if (spec.camera !== false) placeCamera(THREE, world.camera, world.cs, t, k.period, aspect);
    if (typeof spec.update === 'function') spec.update(k, t, k.phase);
    if (k.cameraHook) k.cameraHook(world.camera, t);
  }

  class DioramaApp extends App {
    constructor(spec) {
      super(spec, 'diorama');
      const THREE = root.THREE;
      if (!THREE) throw new Error('THREE not found: load vendor/three.min.js before dither.js');
      this.THREE = THREE;
      this.tiltCfg = spec.tilt === false ? null : Object.assign({ focus: 0.5, band: 0.14, falloff: 0.24, blur: 9 }, spec.tilt || {});
      try {
        this.pipe = new Pipeline(THREE, this.cvgl, { shadows: spec.shadows !== false, penalty: spec.penalty, softClip: true });
      } catch (err) {
        this.fail(new Error('WebGL unavailable: ' + (err && err.message ? err.message : err)));
        return;
      }
      this.pipe.setPalette(this.pal);
      this.pipe.setGrade(spec.grade);
      const b = this.root.getBoundingClientRect();
      this.aspect = Math.max(0.2, b.width / Math.max(1, b.height));
      this.world = buildWorld(THREE, spec, this.aspect);
      this.world.k.pointer = this.pointer;
      this.world.k.scroll = this.scroll;
      this.world.k.renderer = this.pipe.renderer;
      try {
        if (typeof spec.build === 'function') spec.build(this.world.k);
      } catch (err) { this.fail(err); return; }
      this.start();
    }
    _applyLayout(L) {
      this.pipe.resize(L.srcW, L.srcH, L.outW, L.outH, this.spec.msaa !== false && L.srcW * L.srcH < 1600000);
      this.aspect = L.cssW / L.cssH;
      this.cv2d.width = L.srcW; this.cv2d.height = L.srcH;
      this.cvgl.style.imageRendering = this.mode === 'dither' ? 'pixelated' : 'auto';
    }
    draw(t) {
      const L = this.L2, THREE = this.THREE, pipe = this.pipe;
      stepWorld(THREE, this.world, this.spec, t, this.aspect);
      pipe.setThreshold(this.algo);
      pipe.common.uStrength.value = this.algo === 'none' ? 0 : (this.spec.grade && this.spec.grade.strength != null ? this.spec.grade.strength : 1);
      let tex = pipe.renderScene(this.world.scene, this.world.camera);
      if (this.tiltCfg) {
        const unit = L.cssW / L.srcW;
        tex = pipe.tilt(tex, Object.assign({}, this.tiltCfg, { blurSrc: this.tiltCfg.blur / Math.max(0.5, unit) }));
      }
      const cpu = this.mode === 'dither' && (this.algo === 'floyd' || this.algo === 'atkinson');
      this.cv2d.style.display = cpu ? 'block' : 'none';
      this.cvgl.style.display = cpu ? 'none' : 'block';
      if (cpu) {
        this.gradedBuf = pipe.readGraded(tex, L.srcW, L.srcH, this.gradedBuf);
        const n = L.srcW * L.srcH, G = this.gradedBuf;
        if (!this.cpuSrc || this.cpuSrc.length !== n * 3) this.cpuSrc = new Float32Array(n * 3);
        // readRenderTargetPixels reads bottom to top: rows are flipped during the conversion.
        for (let y = 0; y < L.srcH; y++) {
          const from = (L.srcH - 1 - y) * L.srcW, to = y * L.srcW;
          for (let x = 0; x < L.srcW; x++) {
            const a = (from + x) * 4, b = (to + x) * 3;
            this.cpuSrc[b] = G[a] / 255; this.cpuSrc[b + 1] = G[a + 1] / 255; this.cpuSrc[b + 2] = G[a + 2] / 255;
          }
        }
        if (!this.img || this.img.width !== L.srcW || this.img.height !== L.srcH) this.img = this.ctx2d.createImageData(L.srcW, L.srcH);
        ditherBuffer(this.cpuSrc, L.srcW, L.srcH, this.pal, this.algo, this.img.data);
        this.ctx2d.putImageData(this.img, 0, 0);
        this.lastOut = { kind: '2d' };
        return;
      }
      pipe.output(this.mode, tex, Object.assign({ time: t }, L));
      this.lastOut = { kind: 'gl' };
    }
    grab() {
      const L = this.L2;
      if (this.lastOut && this.lastOut.kind === '2d') {
        const d = this.ctx2d.getImageData(0, 0, L.srcW, L.srcH);
        return { w: L.srcW, h: L.srcH, data: b64(new Uint8Array(d.data.buffer)) };
      }
      const w = this.mode === 'dither' ? L.srcW : L.outW, h = this.mode === 'dither' ? L.srcH : L.outH;
      return { w, h, data: b64(this.pipe.readOutput(w, h)) };
    }
  }

  /* ---------------------------------------------------------- 2D scene (CPU) */
  class PixelsApp extends App {
    constructor(spec) {
      super(Object.assign({ pixelSize: 3 }, spec), 'pixels');
      this.fixedSize = Array.isArray(spec.size) ? [spec.size[0] | 0, spec.size[1] | 0] : null;
      const s0 = this.fixedSize || [320, 180];
      this.g = new Raster(s0[0], s0[1]);
      this.k = makePixelsContext(this.spec, this.g, this.pal);
      this.k.pointer = this.pointer;
      this.k.scroll = this.scroll;
      try { if (typeof this.spec.setup === 'function') this.spec.setup(this.g, this.k); } catch (err) { this.fail(err); return; }
      this.start();
    }
    _ensurePipe() {
      if (this.pipe || this.pipeFailed) return this.pipe;
      const THREE = root.THREE;
      if (!THREE) { this.pipeFailed = true; return null; }
      try {
        this.pipe = new Pipeline(THREE, this.cvgl, { shadows: false, penalty: this.spec.penalty, softClip: false });
        this.pipe.setPalette(this.pal);
        this.pipe.setGrade(this.spec.grade);
      } catch (err) {
        this.pipeFailed = true;
        console.error('[dither] WebGL unavailable, CPU rendering only: ' + (err && err.message ? err.message : err));
      }
      return this.pipe;
    }
    _applyLayout(L) {
      const fixed = this.fixedSize;
      let w, h;
      if (fixed) { w = fixed[0]; h = fixed[1]; }
      else if (this.mode === 'dither') { w = L.srcW; h = L.srcH; }
      else { const ps = this.spec.pixelSize; w = Math.max(1, Math.round(L.cssW / ps)); h = Math.max(1, Math.round(L.cssH / ps)); }
      this.g.resize(w, h);
      this.k.w = w; this.k.h = h;
      this.cv2d.width = w; this.cv2d.height = h;
      if (this.mode !== 'dither' && this._ensurePipe()) this.pipe.resize(L.srcW, L.srcH, L.outW, L.outH, false);
      this.cvgl.style.imageRendering = 'auto';
    }
    draw(t) {
      const g = this.g, k = this.k;
      k.t = t; k.phase = t / this.period;
      if (typeof this.spec.draw === 'function') this.spec.draw(g, t, k);
      fadeBuffer(g.buf, this.pal, this.intensity);
      const n = g.w * g.h;
      if (!this.img || this.img.width !== g.w || this.img.height !== g.h) this.img = this.ctx2d.createImageData(g.w, g.h);
      const useGL = this.mode !== 'dither' && this._ensurePipe();
      if (!useGL) {
        ditherBuffer(g.buf, g.w, g.h, this.pal, this.algo, this.img.data, { offsetX: k.ditherOffsetX | 0, offsetY: k.ditherOffsetY | 0 });
        this.ctx2d.putImageData(this.img, 0, 0);
        this.cv2d.style.display = 'block'; this.cvgl.style.display = 'none';
        this.lastOut = { kind: '2d' };
        return;
      }
      const THREE = root.THREE, L = this.L2, pipe = this.pipe;
      pipe.setThreshold(this.algo);
      pipe.common.uStrength.value = this.algo === 'none' ? 0 : 1;
      if (!this.srcBytes || this.srcBytes.length !== n * 4) {
        this.srcBytes = new Uint8Array(n * 4);
        if (this.srcTex) this.srcTex.dispose();
        this.srcTex = makeDataTex(THREE, this.srcBytes, g.w, g.h, { filter: THREE.LinearFilter, minFilter: THREE.LinearMipmapLinearFilter, mipmaps: true, srgb: true });
        this.dithTex && this.dithTex.dispose();
        this.dithBytes = new Uint8Array(n * 4);
        this.dithTex = makeDataTex(THREE, this.dithBytes, g.w, g.h, {});
      }
      const B = g.buf, S = this.srcBytes;
      for (let i = 0; i < n; i++) {
        S[i * 4] = clamp(B[i * 3]) * 255; S[i * 4 + 1] = clamp(B[i * 3 + 1]) * 255; S[i * 4 + 2] = clamp(B[i * 3 + 2]) * 255; S[i * 4 + 3] = 255;
      }
      // data textures are read with row 0 at the bottom: rows are flipped (flipY on the UV side)
      flipRowsInPlace(S, g.w, g.h);
      this.srcTex.needsUpdate = true;
      const lod = Math.max(0, Math.log2(Math.max(g.w / L.srcW, g.h / L.srcH)));
      let pre = null;
      if (this.mode === 'crt') {
        ditherBuffer(B, g.w, g.h, this.pal, this.algo, this.dithBytes, { offsetX: k.ditherOffsetX | 0, offsetY: k.ditherOffsetY | 0 });
        flipRowsInPlace(this.dithBytes, g.w, g.h);
        this.dithTex.needsUpdate = true;
        pre = this.dithTex;
        pipe.shared.uSrcRes.value.set(g.w, g.h);
      } else {
        pipe.shared.uSrcRes.value.set(L.srcW, L.srcH);
      }
      pipe.output(this.mode, this.srcTex, Object.assign({ time: t, lod, preDithered: pre }, L));
      this.cv2d.style.display = 'none'; this.cvgl.style.display = 'block';
      this.lastOut = { kind: 'gl' };
    }
    grab() {
      const L = this.L2;
      if (!this.lastOut || this.lastOut.kind === '2d') {
        const d = this.ctx2d.getImageData(0, 0, this.g.w, this.g.h);
        return { w: this.g.w, h: this.g.h, data: b64(new Uint8Array(d.data.buffer)) };
      }
      return { w: L.outW, h: L.outH, data: b64(this.pipe.readOutput(L.outW, L.outH)) };
    }
  }
  function flipRowsInPlace(bytes, w, h) {
    const row = w * 4, tmp = new Uint8Array(row);
    for (let y = 0; y < h >> 1; y++) {
      const a = y * row, b = (h - 1 - y) * row;
      tmp.set(bytes.subarray(a, a + row));
      bytes.copyWithin(a, b, b + row);
      bytes.set(tmp, b);
    }
  }
  function makePixelsContext(spec, g, P) {
    const period = spec.period > 0 ? spec.period : 12;
    const r = rng(spec.seed || 1);
    return {
      w: g.w, h: g.h, period, L: makeLoop(period), palette: P, pal: P.color, rng: r, random: r,
      noise2, fbm2, loopNoise, ease, motion, clamp, lerp, smoothstep, fract, TAU, font, sprite, mix: mixColor, hex: toHex,
      pointer: { x: 0.5, y: 0.5, active: false, down: false, clicks: 0 }, scroll: { y: 0, p: 0 }, state: {}, t: 0, phase: 0,
    };
  }
  /** Background intensity: 1 = image as is, 0 = everything faded into the darkest colour. */
  function intensityOf(v) { return v == null || !Number.isFinite(+v) ? 1 : clamp(+v); }
  /**
   * Pulls the whole image towards the palette's darkest colour (adjustable background contrast).
   * Applied before dithering, so the fade stays within the palette.
   */
  function fadeBuffer(buf, P, amount) {
    const a = intensityOf(amount);
    if (a >= 1) return buf;
    const d = P.rgb[P.dark];
    for (let i = 0; i < buf.length; i += 3) {
      buf[i] = d[0] + (buf[i] - d[0]) * a; buf[i + 1] = d[1] + (buf[i + 1] - d[1]) * a; buf[i + 2] = d[2] + (buf[i + 2] - d[2]) * a;
    }
    return buf;
  }

  /* ------------------------------------------------------------- entry point */
  /**
   * Replaces the text of HTML elements with the engine's pixel font (titles, buttons).
   * The text stays readable by screen readers. Attributes: data-scale, data-color, data-shadow.
   * @param {string|Element|Element[]} target
   * @param {{scale?:number,color?:string,shadow?:string}} [opts]
   */
  function pixelText(target, opts = {}) {
    if (!HAS_DOM) return [];
    injectCSS();
    const els = typeof target === 'string' ? Array.from(document.querySelectorAll(target)) : [].concat(target).filter(Boolean);
    return els.map((el) => {
      const text = (el.getAttribute('data-pixel') || el.textContent || '').trim();
      const scale = +(el.getAttribute('data-scale') || opts.scale || 3);
      const color = el.getAttribute('data-color') || opts.color || getComputedStyle(el).color || '#ffffff';
      const shadow = el.getAttribute('data-shadow') || opts.shadow;
      const cv = font.canvas(text.toUpperCase(), { scale, color, shadow, pad: 0 });
      cv.className = 'dk-px';
      cv.setAttribute('aria-hidden', 'true');
      const sr = document.createElement('span');
      sr.className = 'dk-sr';
      sr.textContent = text;
      el.textContent = '';
      el.appendChild(sr);
      el.appendChild(cv);
      return cv;
    });
  }

  const registry = [];
  function whenReady(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn, { once: true });
    else fn();
  }
  function launch(Kind, spec) {
    if (!spec || typeof spec !== 'object') throw new Error('Missing scene spec');
    if (HEADLESS) { registry.push({ kind: Kind === DioramaApp ? 'diorama' : 'pixels', spec }); return null; }
    let app = null;
    whenReady(() => {
      try { app = new Kind(spec); }
      catch (err) {
        console.error('[dither] ' + (err && err.stack ? err.stack : err));
        root.__DK = { ready: false, frame: 0, error: String(err && err.message ? err.message : err) };
      }
    });
    return { get app() { return app; } };
  }

  // Headless mode: builds and animates a scene outside the browser (tests, previews).
  const headless = {
    registry,
    reset() { registry.length = 0; },
    world(spec, aspect = 16 / 9) {
      const THREE = root.THREE;
      if (!THREE) throw new Error('THREE not found in headless mode');
      const w = buildWorld(THREE, spec, aspect);
      if (typeof spec.build === 'function') spec.build(w.k);
      return {
        scene: w.scene, camera: w.camera, k: w.k,
        step(t) { stepWorld(THREE, w, spec, t, aspect); w.scene.updateMatrixWorld(true); w.camera.updateMatrixWorld(true); return w; },
      };
    },
    pixels(spec, size) {
      const s = size || (Array.isArray(spec.size) ? spec.size : [320, 180]);
      const g = new Raster(s[0], s[1]);
      const P = palette(spec.palette || 'mediterranean');
      const k = makePixelsContext(spec, g, P);
      if (typeof spec.setup === 'function') spec.setup(g, k);
      return {
        g, k,
        render(t, algo) {
          k.t = t; k.phase = t / k.period;
          if (typeof spec.draw === 'function') spec.draw(g, t, k);
          fadeBuffer(g.buf, P, spec.intensity);
          return { w: g.w, h: g.h, rgba: ditherBuffer(g.buf, g.w, g.h, P, algo || spec.dither || 'bayer8', null, { offsetX: k.ditherOffsetX | 0, offsetY: k.ditherOffsetY | 0 }) };
        },
      };
    },
  };

  const api = {
    VERSION, MODES, ALGOS, PALETTES, TAU,
    diorama: (spec) => launch(DioramaApp, spec),
    pixels: (spec) => launch(PixelsApp, spec),
    palette, addPalette, parseColor, toHex, mixColor, srgbToOklab, linToOklab,
    thresholdMap, bayerValue, blueNoise, paletteLUT, ditherBuffer, fadeBuffer,
    font, Raster, sprite, pixelText,
    rng, hash2, noise2, fbm2, loopNoise, makeLoop, ease, motion, clamp, lerp, smoothstep, fract,
    cameraSpec, placeCamera, layoutFor,
    headless, kit: (root.Dither && root.Dither.kit) || {},
    glsl: { common: GLSL_COMMON, tilt: FRAG_TILT, dither: FRAG_DITHER, halftone: FRAG_HALFTONE, crt: FRAG_CRT, braille: FRAG_BRAILLE, blocks: FRAG_BLOCKS, ascii: FRAG_ASCII, bloom: FRAG_BLOOM, grade: FRAG_GRADE, vert: GLSL_VERT },
  };
  return api;
});
