// Encodeur GIF89a animé, sans dépendance. Palette globale exacte si les images ont ≤ 256
// couleurs (cas des trames à palette) ; sinon quantification par popularité (sorties CRT, halftone).

function buildPalette(frames) {
  const exact = new Map();
  let overflow = false;
  for (const f of frames) {
    for (let i = 0; i < f.length; i += 4) {
      const key = (f[i] << 16) | (f[i + 1] << 8) | f[i + 2];
      if (!exact.has(key)) {
        if (exact.size >= 256) { overflow = true; break; }
        exact.set(key, exact.size);
      }
    }
    if (overflow) break;
  }
  if (!overflow) {
    const colors = [...exact.keys()];
    return { colors, index: (key) => exact.get(key) };
  }
  // Popularité sur 15 bits puis plus proche voisin mis en cache.
  const hist = new Map();
  for (const f of frames) for (let i = 0; i < f.length; i += 4) {
    const k5 = ((f[i] >> 3) << 10) | ((f[i + 1] >> 3) << 5) | (f[i + 2] >> 3);
    hist.set(k5, (hist.get(k5) || 0) + 1);
  }
  const top = [...hist.entries()].sort((a, b) => b[1] - a[1]).slice(0, 256).map(([k5]) => {
    const r = ((k5 >> 10) & 31) * 8 + 4, g = ((k5 >> 5) & 31) * 8 + 4, b = (k5 & 31) * 8 + 4;
    return (r << 16) | (g << 8) | b;
  });
  const cache = new Map();
  const index = (key) => {
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    const r = key >> 16, g = (key >> 8) & 255, b = key & 255;
    let best = 0, bd = Infinity;
    for (let i = 0; i < top.length; i++) {
      const c = top[i], dr = (c >> 16) - r, dg = ((c >> 8) & 255) - g, db = (c & 255) - b;
      const d = 2 * dr * dr + 4 * dg * dg + 3 * db * db;
      if (d < bd) { bd = d; best = i; }
    }
    cache.set(key, best);
    return best;
  };
  return { colors: top, index };
}

// LZW du GIF, calqué sur omggif (encodeur éprouvé).
function lzw(indices, minCodeSize) {
  const out = [];
  const clear = 1 << minCodeSize, eoi = clear + 1;
  let next = eoi + 1, size = minCodeSize + 1, cur = 0, shift = 0;
  const emit = (code) => {
    cur |= code << shift;
    shift += size;
    while (shift >= 8) { out.push(cur & 0xff); cur >>>= 8; shift -= 8; }
  };
  emit(clear);
  let table = new Map();
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    const code = table.get(key);
    if (code === undefined) {
      emit(prefix);
      if (next === 4096) {
        emit(clear);
        next = eoi + 1; size = minCodeSize + 1; table = new Map();
      } else {
        if (next >= (1 << size)) size++;
        table.set(key, next++);
      }
      prefix = k;
    } else {
      prefix = code;
    }
  }
  emit(prefix);
  emit(eoi);
  if (shift > 0) out.push(cur & 0xff);
  return out;
}

/**
 * GIF89a animé. Par défaut, chaque image après la première ne code que le rectangle qui a changé,
 * les pixels inchangés y étant transparents : une scène dont seule une partie bouge pèse peu.
 * @param {number} w
 * @param {number} h
 * @param {Array<Uint8Array>} frames RGBA de w*h*4 octets chacun
 * @param {{delay?: number, loop?: number, diff?: boolean, scale?: number}} opts delay en secondes
 *   par image ; scale : agrandissement entier à l'encodage (images fournies à leur taille native)
 * @returns {Buffer}
 */
export function encodeGIF(w, h, frames, opts = {}) {
  if (!frames.length) throw new Error('GIF : aucune image');
  for (const f of frames) if (f.length !== w * h * 4) throw new Error('GIF : taille d\'image incohérente');
  const s = Math.max(1, Math.floor(opts.scale || 1));
  const { colors, index } = buildPalette(frames);
  const diff = opts.diff !== false;
  // Index transparent libre : seulement si la palette exacte laisse une place.
  const T = diff && colors.length < 256 ? colors.length : -1;
  let bits = 1;
  while ((1 << bits) < Math.max(2, colors.length + (T >= 0 ? 1 : 0))) bits++;
  const tableSize = 1 << bits;
  const bytes = [];
  const u16 = (v) => { bytes.push(v & 255, (v >> 8) & 255); };
  for (const c of 'GIF89a') bytes.push(c.charCodeAt(0));
  u16(w * s); u16(h * s);
  bytes.push(0x80 | 0x70 | (bits - 1), 0, 0);
  for (let i = 0; i < tableSize; i++) {
    const c = i < colors.length ? colors[i] : 0;
    bytes.push(c >> 16, (c >> 8) & 255, c & 255);
  }
  bytes.push(0x21, 0xff, 0x0b);
  for (const c of 'NETSCAPE2.0') bytes.push(c.charCodeAt(0));
  bytes.push(0x03, 0x01);
  u16(opts.loop == null ? 0 : opts.loop);
  bytes.push(0x00);
  const delayCs = Math.max(2, Math.round((opts.delay == null ? 0.08 : opts.delay) * 100));
  const minCode = Math.max(2, bits);
  const same = (a, b, i) => a[i] === b[i] && a[i + 1] === b[i + 1] && a[i + 2] === b[i + 2];
  let prev = null;
  for (const f of frames) {
    let x0 = 0, y0 = 0, x1 = w - 1, y1 = h - 1;
    const box = !!prev && diff;
    if (box) {
      x0 = w; y0 = h; x1 = -1; y1 = -1;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (same(f, prev, (y * w + x) * 4)) continue;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
      if (x1 < 0) { x0 = 0; y0 = 0; x1 = 0; y1 = 0; }
    }
    const useT = box && T >= 0;
    const bw = (x1 - x0 + 1) * s, bh = (y1 - y0 + 1) * s;
    // Extension de contrôle : disposition 1 (laisser l'image en place), transparence éventuelle.
    bytes.push(0x21, 0xf9, 0x04, 0x04 | (useT ? 1 : 0));
    u16(delayCs);
    bytes.push(useT ? T : 0, 0x00);
    bytes.push(0x2c);
    u16(x0 * s); u16(y0 * s); u16(bw); u16(bh);
    bytes.push(0x00);
    const idx = new Uint8Array(bw * bh);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      const i = ((y0 + Math.floor(y / s)) * w + x0 + Math.floor(x / s)) * 4;
      idx[y * bw + x] = useT && same(f, prev, i) ? T : index((f[i] << 16) | (f[i + 1] << 8) | f[i + 2]);
    }
    const data = lzw(idx, minCode);
    bytes.push(minCode);
    for (let i = 0; i < data.length; i += 255) {
      const n = Math.min(255, data.length - i);
      bytes.push(n);
      for (let j = 0; j < n; j++) bytes.push(data[i + j]);
    }
    bytes.push(0x00);
    prev = f;
  }
  bytes.push(0x3b);
  return Buffer.from(bytes);
}

function lzwDecode(data, minCode, count) {
  const clear = 1 << minCode, eoi = clear + 1;
  let size = minCode + 1, dict = [], bitPos = 0, prev = null;
  const reset = () => { dict = []; for (let i = 0; i < clear; i++) dict[i] = [i]; dict[clear] = []; dict[eoi] = null; size = minCode + 1; prev = null; };
  reset();
  const out = new Uint8Array(count);
  let n = 0;
  const read = () => {
    let v = 0;
    for (let i = 0; i < size; i++) { const byte = data[(bitPos + i) >> 3]; if ((byte >> ((bitPos + i) & 7)) & 1) v |= 1 << i; }
    bitPos += size;
    return v;
  };
  while (bitPos < data.length * 8) {
    const code = read();
    if (code === clear) { reset(); continue; }
    if (code === eoi) break;
    let entry;
    if (code < dict.length && dict[code]) entry = dict[code];
    else if (prev) entry = prev.concat(prev[0]);
    else throw new Error('GIF : code invalide');
    for (const v of entry) if (n < count) out[n++] = v;
    if (prev) { dict.push(prev.concat(entry[0])); if (dict.length === (1 << size) && size < 12) size++; }
    prev = entry;
  }
  if (n !== count) throw new Error('GIF : image tronquée (' + n + '/' + count + ')');
  return out;
}

/**
 * Décodeur GIF (tests) : toutes les images, composées comme un navigateur (rectangles partiels,
 * transparence, disposition 0 ou 1).
 * @returns {{w:number,h:number,delays:number[],frames:Uint8Array[]}}
 */
export function decodeGIF(buf) {
  if (buf.toString('latin1', 0, 6) !== 'GIF89a' && buf.toString('latin1', 0, 6) !== 'GIF87a') throw new Error('GIF : en-tête invalide');
  let p = 6;
  const w = buf.readUInt16LE(p), h = buf.readUInt16LE(p + 2);
  const packed = buf[p + 4];
  p += 7;
  const gctSize = packed & 0x80 ? 3 * (1 << ((packed & 7) + 1)) : 0;
  const gct = buf.subarray(p, p + gctSize);
  p += gctSize;
  const canvas = new Uint8Array(w * h * 4);
  const frames = [], delays = [];
  let gce = { transparent: -1, disposal: 0, delay: 0 };
  while (p < buf.length) {
    const b = buf[p];
    if (b === 0x3b) break;
    if (b === 0x21) {
      if (buf[p + 1] === 0xf9) {
        const pk = buf[p + 3];
        gce = { disposal: (pk >> 2) & 7, transparent: pk & 1 ? buf[p + 6] : -1, delay: buf.readUInt16LE(p + 4) };
        if (gce.disposal > 1) throw new Error('GIF : disposition ' + gce.disposal + ' non gérée');
      }
      p += 2;
      while (buf[p] !== 0) p += buf[p] + 1;
      p++;
      continue;
    }
    if (b !== 0x2c) throw new Error('GIF : bloc inattendu ' + b);
    const x0 = buf.readUInt16LE(p + 1), y0 = buf.readUInt16LE(p + 3), bw = buf.readUInt16LE(p + 5), bh = buf.readUInt16LE(p + 7);
    const ipk = buf[p + 9];
    p += 10;
    let table = gct;
    if (ipk & 0x80) { const n = 3 * (1 << ((ipk & 7) + 1)); table = buf.subarray(p, p + n); p += n; }
    if (ipk & 0x40) throw new Error('GIF : entrelacement non géré');
    const minCode = buf[p++];
    const chunks = [];
    while (buf[p] !== 0) { chunks.push(buf.subarray(p + 1, p + 1 + buf[p])); p += buf[p] + 1; }
    p++;
    const idx = lzwDecode(Buffer.concat(chunks), minCode, bw * bh);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      const v = idx[y * bw + x];
      if (v === gce.transparent) continue;
      const o = ((y0 + y) * w + x0 + x) * 4;
      canvas[o] = table[v * 3]; canvas[o + 1] = table[v * 3 + 1]; canvas[o + 2] = table[v * 3 + 2]; canvas[o + 3] = 255;
    }
    frames.push(canvas.slice());
    delays.push(gce.delay);
    gce = { transparent: -1, disposal: 0, delay: 0 };
  }
  return { w, h, delays, frames };
}

/** Première image d'un GIF (compatibilité). */
export function decodeFirstFrame(buf) {
  const g = decodeGIF(buf);
  return { w: g.w, h: g.h, rgba: g.frames[0] };
}
