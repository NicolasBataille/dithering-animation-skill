// Émulation CPU des rendus GPU du moteur pour les aperçus sans navigateur : HALFTONE, CRT,
// BRAILLE, BLOCS, ASCII. Mêmes tailles que la page (Dither.layoutFor) et mêmes formules que les
// shaders (FRAG_HALFTONE, FRAG_BLOOM + FRAG_CRT, FRAG_BRAILLE, FRAG_BLOCKS, FRAG_ASCII), aux
// approximations près : moyenne de blocs au lieu des mipmaps, grain et scintillement en double
// précision. La référence reste la capture dans un vrai navigateur.
import { loadEngine } from './engine.mjs';

const s2l = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const l2s = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
const c01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, x) => { const t = c01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const fract = (x) => x - Math.floor(x);
const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const CHROMA = 1.6;
const ASCII_RAMP = ' .-:+=o*%&@#', ASCII_DIR = '-/|\\';

/** grade() des shaders : linéaire -> linéaire étalonné. */
function makeGrade(o, softClip) {
  const ex = o.exposure == null ? 1 : o.exposure, con = o.contrast == null ? 1 : o.contrast, sat = o.saturation == null ? 1 : o.saturation;
  const sc = (x) => (x < 0.8 ? x : 0.8 + 0.2 * (1 - Math.exp(-(x - 0.8) / 0.2)));
  return (r, g, b) => {
    r = Math.max(0, r) * ex; g = Math.max(0, g) * ex; b = Math.max(0, b) * ex;
    if (!Number.isFinite(r + g + b)) { r = 0; g = 0; b = 0; }
    if (softClip) { r = sc(r); g = sc(g); b = sc(b); }
    let sr = (l2s(c01(r)) - 0.5) * con + 0.5, sg = (l2s(c01(g)) - 0.5) * con + 0.5, sb = (l2s(c01(b)) - 0.5) * con + 0.5;
    const l = 0.299 * sr + 0.587 * sg + 0.114 * sb;
    sr = l + (sr - l) * sat; sg = l + (sg - l) * sat; sb = l + (sb - l) * sat;
    return [s2l(c01(sr)), s2l(c01(sg)), s2l(c01(sb))];
  };
}

/** palQuant() : couleur de palette la plus proche (OKLab, chroma pondérée), en sRGB 0..1. */
function makeQuant(D, P) {
  const lab = P.lab.map((l) => [l[0], l[1] * CHROMA, l[2] * CHROMA]);
  return (r, g, b) => {
    const c = D.linToOklab(Math.max(0, r), Math.max(0, g), Math.max(0, b));
    const L0 = c[0], A = c[1] * CHROMA, B = c[2] * CHROMA;
    let bi = 0, bd = Infinity;
    for (let i = 0; i < lab.length; i++) {
      const d0 = L0 - lab[i][0], d1 = A - lab[i][1], d2 = B - lab[i][2], d = d0 * d0 + d1 * d1 + d2 * d2;
      if (d < bd) { bd = d; bi = i; }
    }
    return P.rgb[bi];
  };
}

/** Lecteur d'une image RVB (haut -> bas) avec bord étiré : pixel exact ou bilinéaire. */
function sampler(img, w, h) {
  const at = (x, y) => (Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))) * 3;
  return {
    px(x, y) { const i = at(x, y); return [img[i], img[i + 1], img[i + 2]]; },
    bilinear(fx, fy) {
      const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
      const a = at(x0, y0), b = at(x0 + 1, y0), c = at(x0, y0 + 1), d = at(x0 + 1, y0 + 1);
      const o = [0, 0, 0];
      for (let k = 0; k < 3; k++) o[k] = (img[a + k] * (1 - tx) + img[b + k] * tx) * (1 - ty) + (img[c + k] * (1 - tx) + img[d + k] * tx) * ty;
      return o;
    },
  };
}

function halftone(src, sw, sh, L, ctx) {
  const W = L.outW, H = L.outH, cell = L.cell, out = new Uint8Array(W * H * 4);
  const S = sampler(src, sw, sh);
  const ANG = [0.2618, 1.3090, 0.0, 0.7854], SH = [[0, 0], [0.6, -0.4], [-0.5, 0.3], [0, 0]];
  const INK = [[0.0, 0.62, 0.88], [0.92, 0.13, 0.52], [1.0, 0.88, 0.06], [0.14, 0.12, 0.15]], STR = [0.92, 0.92, 0.92, 0.96];
  const PAPER = [0.96, 0.925, 0.84];
  const cache = ANG.map(() => new Map());
  const inkAt = (ch, ix, iy) => {
    const key = (ix + 32768) * 65536 + (iy + 32768);
    let v = cache[ch].get(key);
    if (v !== undefined) return v;
    const a = ANG[ch], cxu = (ix + 0.5) * cell, cyu = (iy + 0.5) * cell;
    // rot2(cc * cell, -a) - shift, en coordonnées GL (y vers le haut)
    const fx = Math.cos(-a) * cxu - Math.sin(-a) * cyu - SH[ch][0], fy = Math.sin(-a) * cxu + Math.cos(-a) * cyu - SH[ch][1];
    const u = c01(fx / W), vv = c01(fy / H);
    const s = S.bilinear(u * sw - 0.5, (1 - vv) * sh - 0.5);
    const g = ctx.grade(s[0], s[1], s[2]).map(l2s);
    const k = 1 - Math.max(g[0], g[1], g[2]), ik = 1 / Math.max(1 - k, 1e-4);
    v = c01(ch === 3 ? k : (1 - g[ch] - k) * ik);
    cache[ch].set(key, v);
    return v;
  };
  for (let y = 0; y < H; y++) {
    const gy = H - y - 0.5;
    for (let x = 0; x < W; x++) {
      const gx = x + 0.5;
      const grain = fract(Math.sin(Math.floor(gx / 2) * 12.9898 + Math.floor(gy / 2) * 78.233) * 43758.5453);
      const p = 0.965 + 0.035 * grain;
      let r = PAPER[0] * p, g = PAPER[1] * p, b = PAPER[2] * p;
      for (let ch = 0; ch < 4; ch++) {
        const a = ANG[ch], qx = gx + SH[ch][0], qy = gy + SH[ch][1];
        const px = (Math.cos(a) * qx - Math.sin(a) * qy) / cell, py = (Math.sin(a) * qx + Math.cos(a) * qy) / cell;
        const ix = Math.floor(px), iy = Math.floor(py);
        const v = inkAt(ch, ix, iy);
        const rad = Math.sqrt(v) * 0.66, d = Math.hypot(px - ix - 0.5, py - iy - 0.5), aa = 1 / cell;
        const cov = (1 - smooth(rad - aa, rad + aa, d)) * STR[ch];
        r *= 1 + (INK[ch][0] - 1) * cov; g *= 1 + (INK[ch][1] - 1) * cov; b *= 1 + (INK[ch][2] - 1) * cov;
      }
      const o = (y * W + x) * 4;
      out[o] = Math.round(c01(r) * 255); out[o + 1] = Math.round(c01(g) * 255); out[o + 2] = Math.round(c01(b) * 255); out[o + 3] = 255;
    }
  }
  return out;
}

/** CRT : image déjà tramée (octets RGBA, dw×dh), halo à mi-résolution, faisceau, masque, courbure. */
function crt(dith, dw, dh, L, ctx) {
  const W = L.outW, H = L.outH, triad = L.triad || 1, out = new Uint8Array(W * H * 4);
  const lin = new Float32Array(dw * dh * 3);
  for (let i = 0; i < dw * dh; i++) { lin[i * 3] = s2l(dith[i * 4] / 255); lin[i * 3 + 1] = s2l(dith[i * 4 + 1] / 255); lin[i * 3 + 2] = s2l(dith[i * 4 + 2] / 255); }
  // texel(x, y) des shaders : y compté depuis le bas.
  const tex = (x, y) => { const xx = Math.min(dw - 1, Math.max(0, x)), yy = dh - 1 - Math.min(dh - 1, Math.max(0, y)); return (yy * dw + xx) * 3; };
  const bw = Math.max(1, L.srcW >> 1), bh = Math.max(1, L.srcH >> 1), bloom = new Float32Array(bw * bh * 3);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    const u = (bx + 0.5) / bw, v = (bh - by - 0.5) / bh;
    let r = 0, g = 0, b = 0, ws = 0;
    for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) {
      const w = Math.exp(-(i * i + j * j) / 6), t = tex(Math.floor(u * dw + i), Math.floor(v * dh + j));
      r += lin[t] * w; g += lin[t + 1] * w; b += lin[t + 2] * w; ws += w;
    }
    const o = (by * bw + bx) * 3;
    bloom[o] = r / ws; bloom[o + 1] = g / ws; bloom[o + 2] = b / ws;
  }
  const BL = sampler(bloom, bw, bh);
  const flick = 1 + 0.012 * (0.6 * Math.sin(ctx.t * 377) + 0.4 * Math.sin(ctx.t * 61 + 1.3));
  const MS = 0.32;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const o = (y * W + x) * 4;
    let cx = ((x + 0.5) / W) * 2 - 1, cy = ((H - y - 0.5) / H) * 2 - 1;
    const nx = cx * (1 + cy * cy * 0.045), ny = cy * (1 + cx * cx * 0.06);
    cx = nx; cy = ny;
    const qx = Math.abs(cx), qy = Math.abs(cy);
    if (qx > 1 || qy > 1) { out[o + 3] = 255; continue; }
    const edge = smooth(1, 0.985, qx) * smooth(1, 0.98, qy);
    const u = cx * 0.5 + 0.5, v = cy * 0.5 + 0.5;
    const spx = u * dw, spy = v * dh, row = Math.floor(spy), fy = spy - row - 0.5, fx = spx - 0.5, x0 = Math.floor(fx);
    const tx = smooth(0.15, 0.85, fx - x0);
    const mixT = (yy) => { const a = tex(x0, yy), b = tex(x0 + 1, yy); return [lin[a] + (lin[b] - lin[a]) * tx, lin[a + 1] + (lin[b + 1] - lin[a + 1]) * tx, lin[a + 2] + (lin[b + 2] - lin[a + 2]) * tx]; };
    const a0 = mixT(row), a1 = mixT(row + (fy > 0 ? 1 : -1));
    const w0 = 0.30 + 0.16 * c01(luma(a0[0], a0[1], a0[2]) * 1.4), w1 = 0.30 + 0.16 * c01(luma(a1[0], a1[1], a1[2]) * 1.4);
    const d0 = Math.abs(fy), d1 = 1 - d0;
    const e0 = Math.exp(-(d0 * d0) / (2 * w0 * w0)), e1 = Math.exp(-(d1 * d1) / (2 * w1 * w1));
    const bl = BL.bilinear(u * bw - 0.5, (1 - v) * bh - 0.5);
    const mx = Math.floor((x + 0.5) / triad) % 3;
    const vig = Math.pow(c01(u * (1 - u) * v * (1 - v) * 16), 0.18) * edge * flick * (1 + MS * 0.85);
    for (let k = 0; k < 3; k++) {
      const beam = a0[k] * e0 + a1[k] * e1;
      let c = a0[k] + (beam * 1.22 - a0[k]) * 0.85 + bl[k] * 0.55;
      c *= (k === mx ? 1 : 1 - MS) * vig;
      out[o + k] = Math.round(c01(l2s(Math.max(0, c))) * 255);
    }
    out[o + 3] = 255;
  }
  return out;
}

function braille(src, sw, sh, L, ctx) {
  const W = L.outW, H = L.outH, pitch = L.pitch, out = new Uint8Array(W * H * 4);
  const nx = Math.ceil(W / pitch), ny = Math.ceil(H / pitch);
  const on = new Uint8Array(nx * ny), fg = new Array(nx * ny);
  const S = sampler(src, sw, sh), M = ctx.thr;
  for (let dy = 0; dy < ny; dy++) for (let dx = 0; dx < nx; dx++) {
    const s = S.px(dx, dy), c = ctx.grade(s[0], s[1], s[2]);
    const l = luma(l2s(c[0]), l2s(c[1]), l2s(c[2]));
    on[dy * nx + dx] = l * 1.08 >= M.data[(dy % M.size) * M.size + (dx % M.size)] ? 1 : 0;
    fg[dy * nx + dx] = ctx.quant(c[0] * 1.25 + 0.02, c[1] * 1.25 + 0.02, c[2] * 1.25 + 0.02);
  }
  const dark = ctx.P.rgb[ctx.P.dark], rr = 0.34, aa = 1.2 / pitch;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const fx = (x + 0.5) / pitch, fy = (y + 0.5) / pitch, dx = Math.floor(fx), dy = Math.floor(fy);
    const lx = fx - dx - 0.5, ly = fy - dy - 0.5, i = dy * nx + dx;
    const m = 1 - smooth(rr - aa, rr + aa, Math.hypot(lx, ly));
    const gap = (dx % 2 === 1 && lx > 0.42) || (dy % 4 === 3 && ly > 0.42) ? 0 : 1;
    const a = on[i] * m * gap, f = fg[i], o = (y * W + x) * 4;
    for (let k = 0; k < 3; k++) out[o + k] = Math.round(c01(dark[k] + (f[k] - dark[k]) * a) * 255);
    out[o + 3] = 255;
  }
  return out;
}

function blocks(src, sw, sh, L, ctx) {
  const W = L.outW, H = L.outH, block = L.block, gap = L.gap, out = new Uint8Array(W * H * 4);
  const graded = new Float32Array(sw * sh * 3);
  for (let i = 0; i < sw * sh; i++) { const c = ctx.grade(src[i * 3], src[i * 3 + 1], src[i * 3 + 2]); graded[i * 3] = l2s(c[0]); graded[i * 3 + 1] = l2s(c[1]); graded[i * 3 + 2] = l2s(c[2]); }
  const d = ctx.D.ditherBuffer(graded, sw, sh, ctx.P, ctx.algo, null, { penalty: ctx.penalty });
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const bx = Math.floor((x + 0.5) / block), by = Math.floor((y + 0.5) / block);
    const ix = x + 0.5 - bx * block, iy = y + 0.5 - Math.floor(by / 2) * 2 * block;
    const sep = ix < gap || iy < gap ? 0.8 : 1;
    const s = (Math.min(sh - 1, by) * sw + Math.min(sw - 1, bx)) * 4, o = (y * W + x) * 4;
    out[o] = Math.round(d[s] * sep); out[o + 1] = Math.round(d[s + 1] * sep); out[o + 2] = Math.round(d[s + 2] * sep); out[o + 3] = 255;
  }
  return out;
}

function ascii(src, sw, sh, L, ctx) {
  const W = L.outW, H = L.outH, cw = L.cellW, ch = L.cellH, scale = L.scale, out = new Uint8Array(W * H * 4);
  const glyphs = ASCII_RAMP + ASCII_DIR, ramp = ASCII_RAMP.length;
  const rows = [...glyphs].map((g) => ctx.D.font.glyphs[g] || ctx.D.font.glyphs['?']);
  const nx = Math.ceil(W / cw), ny = Math.ceil(H / ch), M = ctx.thr;
  const S = sampler(src, sw, sh);
  const lumAt = (x, y) => { const s = S.px(x, y), c = ctx.grade(s[0], s[1], s[2]); return luma(l2s(c[0]), l2s(c[1]), l2s(c[2])); };
  const gi = new Uint8Array(nx * ny), fg = new Array(nx * ny), bg = new Array(nx * ny);
  for (let cy = 0; cy < ny; cy++) for (let cx = 0; cx < nx; cx++) {
    const s = S.px(cx, cy), c = ctx.grade(s[0], s[1], s[2]);
    const l = luma(l2s(c[0]), l2s(c[1]), l2s(c[2]));
    const gx = lumAt(cx + 1, cy) - lumAt(cx - 1, cy), gy = lumAt(cx, cy - 1) - lumAt(cx, cy + 1);
    const thr = M.data[(cy % M.size) * M.size + (cx % M.size)];
    let g = Math.min(ramp - 1, Math.max(0, Math.floor(l * (ramp - 1) + thr)));
    if (Math.hypot(gx, gy) > 0.22 && l > 0.12) {
      let a = Math.atan2(gy, gx);
      a -= Math.PI * Math.floor(a / Math.PI);
      const v = a / 0.78539816 + 0.5, sector = Math.floor(v - 4 * Math.floor(v / 4));
      g = ramp + [2, 3, 0, 1][sector];
    }
    const i = cy * nx + cx;
    gi[i] = g;
    fg[i] = ctx.quant(c[0] * 1.35 + 0.015, c[1] * 1.35 + 0.015, c[2] * 1.35 + 0.015);
    bg[i] = ctx.quant(c[0] * 0.2, c[1] * 0.2, c[2] * 0.2);
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const cx = Math.floor((x + 0.5) / cw), cy = Math.floor((y + 0.5) / ch), i = cy * nx + cx;
    const fpx = Math.floor((x + 0.5 - cx * cw) / scale), fpy = Math.floor((y + 0.5 - cy * ch) / scale);
    const lit = fpx < 5 && fpy < 7 && (rows[gi[i]][fpy] & (16 >> fpx));
    const c = lit ? fg[i] : bg[i], o = (y * W + x) * 4;
    out[o] = Math.round(c[0] * 255); out[o + 1] = Math.round(c[1] * 255); out[o + 2] = Math.round(c[2] * 255); out[o + 3] = 255;
  }
  return out;
}

/**
 * Rendu non tramé d'une image source.
 * @param {'halftone'|'crt'|'braille'|'blocks'|'ascii'} mode
 * @param {object} o
 * @param {Float32Array} o.lin image source linéaire (RVB, haut -> bas) de L.srcW × L.srcH
 * @param {object} o.L géométrie du rendu (Dither.layoutFor)
 * @param {Uint8Array} [o.dithered] CRT : image déjà tramée (RGBA) ; sinon tramée ici
 * @param {number} [o.dw] @param {number} [o.dh] taille de o.dithered
 * @returns {{w:number,h:number,rgba:Uint8Array}}
 */
export function emulateMode(mode, o) {
  const D = loadEngine();
  const P = D.palette(o.palette);
  const algo = ['bayer2', 'bayer4', 'bayer8', 'blue'].includes(o.algo) ? o.algo : 'bayer8';
  const ctx = { D, P, algo, penalty: o.penalty, t: o.t || 0, grade: makeGrade(o.grade || {}, o.softClip !== false), quant: makeQuant(D, P), thr: D.thresholdMap(algo) };
  const L = o.L, sw = L.srcW, sh = L.srcH;
  let rgba;
  if (mode === 'halftone') rgba = halftone(o.lin, sw, sh, L, ctx);
  else if (mode === 'braille') rgba = braille(o.lin, sw, sh, L, ctx);
  else if (mode === 'blocks') rgba = blocks(o.lin, sw, sh, L, ctx);
  else if (mode === 'ascii') rgba = ascii(o.lin, sw, sh, L, ctx);
  else if (mode === 'crt') {
    let dith = o.dithered, dw = o.dw, dh = o.dh;
    if (!dith) {
      const graded = new Float32Array(sw * sh * 3);
      for (let i = 0; i < sw * sh; i++) { const c = ctx.grade(o.lin[i * 3], o.lin[i * 3 + 1], o.lin[i * 3 + 2]); graded[i * 3] = l2s(c[0]); graded[i * 3 + 1] = l2s(c[1]); graded[i * 3 + 2] = l2s(c[2]); }
      dith = D.ditherBuffer(graded, sw, sh, P, algo, null, { penalty: o.penalty, strength: o.grade && o.grade.strength });
      dw = sw; dh = sh;
    }
    rgba = crt(dith, dw, dh, L, ctx);
  } else throw new Error('rendu non émulé : ' + mode);
  return { w: L.outW, h: L.outH, rgba };
}

/** Image sRGB 0..1 (raster 2D) -> image linéaire réduite par moyenne de blocs (≈ mipmaps). */
export function downsampleLinear(buf, w, h, W, H) {
  const out = new Float32Array(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const x0 = Math.floor((x * w) / W), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * w) / W));
    const y0 = Math.floor((y * h) / H), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * h) / H));
    let r = 0, g = 0, b = 0, n = 0;
    for (let yy = y0; yy < Math.min(h, y1); yy++) for (let xx = x0; xx < Math.min(w, x1); xx++) {
      const i = (yy * w + xx) * 3;
      r += s2l(c01(buf[i])); g += s2l(c01(buf[i + 1])); b += s2l(c01(buf[i + 2])); n++;
    }
    const o = (y * W + x) * 3;
    out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n;
  }
  return out;
}
