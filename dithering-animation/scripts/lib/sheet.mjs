// Planche contact : vignettes RGBA en grille, légendes à la police bitmap du moteur.
import { loadEngine } from './engine.mjs';
import { upscale } from './png.mjs';

const BG = [11, 12, 18], INK = [244, 239, 225], DIM = [140, 146, 160];

function fillRect(img, W, x, y, w, h, c) {
  for (let yy = Math.max(0, y); yy < y + h; yy++) for (let xx = Math.max(0, x); xx < Math.min(W, x + w); xx++) {
    const o = (yy * W + xx) * 4;
    img[o] = c[0]; img[o + 1] = c[1]; img[o + 2] = c[2]; img[o + 3] = 255;
  }
}

/** Écrit un texte (majuscules conseillées) à la police 5x7 du moteur. */
export function drawText(img, W, H, str, x, y, scale, color) {
  const D = loadEngine();
  D.font.draw(String(str), x, y, scale, (px, py, s) => {
    if (px < 0 || py < 0 || px + s > W || py + s > H) return;
    fillRect(img, W, px, py, s, s, color);
  });
}

/**
 * @param {{w:number,h:number,rgba:Uint8Array|Uint8ClampedArray,label:string,sub?:string}[]} tiles
 * @param {{cols?:number,cell?:[number,number],title?:string}} [o] cell : taille des vignettes (recadrées/centrées)
 */
export function contactSheet(tiles, o = {}) {
  const cols = o.cols || 4;
  const [cw, ch] = o.cell || [Math.max(...tiles.map((t) => t.w)), Math.max(...tiles.map((t) => t.h))];
  const ls = cw >= 800 ? 3 : 2;
  const pad = 6 * ls, lab = 10 * ls + 10, head = o.title ? 14 * ls + 2 : 0;
  const rows = Math.ceil(tiles.length / cols);
  const W = pad + cols * (cw + pad), H = head + pad + rows * (ch + lab + pad);
  const img = new Uint8Array(W * H * 4);
  fillRect(img, W, 0, 0, W, H, BG);
  if (o.title) drawText(img, W, H, o.title.toUpperCase(), pad, 4 * ls + 2, ls + 1, INK);
  tiles.forEach((t, i) => {
    const cx = pad + (i % cols) * (cw + pad), cy = head + pad + Math.floor(i / cols) * (ch + lab + pad);
    const ox = Math.floor((cw - Math.min(cw, t.w)) / 2), oy = Math.floor((ch - Math.min(ch, t.h)) / 2);
    const sx = Math.max(0, Math.floor((t.w - cw) / 2)), sy = Math.max(0, Math.floor((t.h - ch) / 2));
    for (let y = 0; y < Math.min(ch, t.h); y++) {
      const src = ((sy + y) * t.w + sx) * 4, dst = ((cy + oy + y) * W + cx + ox) * 4;
      img.set(t.rgba.subarray(src, src + Math.min(cw, t.w) * 4), dst);
    }
    const subW = t.sub ? D_measure(t.sub) * (ls - 1) + 2 * ls : 0;
    const maxChars = Math.max(4, Math.floor((cw - subW) / (6 * ls)));
    const label = String(t.label).toUpperCase();
    drawText(img, W, H, label.length > maxChars ? label.slice(0, maxChars - 1) + '…' : label, cx, cy + ch + 4 + 2 * ls, ls, INK);
    if (t.sub) drawText(img, W, H, t.sub.toUpperCase(), cx + cw - D_measure(t.sub) * (ls - 1), cy + ch + 4 + 3 * ls, ls - 1, DIM);
  });
  return { w: W, h: H, rgba: img };
}

/** Réduction par moyenne de blocs d × d (images en couleurs continues : CRT, halftone…). */
export function boxDown(w, h, rgba, d) {
  if (d <= 1) return { w, h, rgba };
  const W = Math.floor(w / d), H = Math.floor(h / d), out = new Uint8Array(W * H * 4), n = d * d;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let r = 0, g = 0, b = 0;
    for (let j = 0; j < d; j++) for (let i = 0; i < d; i++) {
      const s = ((y * d + j) * w + x * d + i) * 4;
      r += rgba[s]; g += rgba[s + 1]; b += rgba[s + 2];
    }
    const o = (y * W + x) * 4;
    out[o] = Math.round(r / n); out[o + 1] = Math.round(g / n); out[o + 2] = Math.round(b / n); out[o + 3] = 255;
  }
  return { w: W, h: H, rgba: out };
}

/** Met une vignette à la taille d'une cellule par un facteur entier : ×k (pixels nets) ou ÷d (moyenne). */
export function fitTile(t, cw, ch) {
  const fit = Math.min(cw / t.w, ch / t.h);
  const r = fit >= 1 ? upscale(t.w, t.h, t.rgba, Math.floor(fit)) : boxDown(t.w, t.h, t.rgba, Math.ceil(1 / fit));
  return Object.assign({}, t, r);
}

/**
 * Planches de cols × rows vignettes, découpées en plusieurs fichiers au besoin.
 * @param {{w:number,h:number,rgba:Uint8Array,label:string,sub?:string}[]} tiles
 * @param {{cell?:[number,number],cols?:number,rows?:number,title?:string}} [o]
 * @returns {{w:number,h:number,rgba:Uint8Array}[]}
 */
export function contactSheets(tiles, o = {}) {
  const cell = o.cell || [960, 540], cols = o.cols || 4, per = cols * (o.rows || 4);
  const count = Math.ceil(tiles.length / per), out = [];
  for (let i = 0; i < tiles.length; i += per) {
    const part = tiles.slice(i, i + per).map((t) => fitTile(t, cell[0], cell[1]));
    const title = o.title && count > 1 ? `${o.title} · ${out.length + 1}/${count}` : o.title;
    out.push(contactSheet(part, { cols: Math.min(cols, tiles.length), cell, title }));
  }
  return out;
}

function D_measure(s) { return loadEngine().font.measure(String(s).toUpperCase(), 1); }
