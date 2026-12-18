// Encodeur / décodeur PNG minimal, sans dépendance (zlib de Node).
// Image indexée (PLTE) dès qu'il y a 256 couleurs ou moins : idéal pour les trames à palette.
import zlib from 'node:zlib';

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

/** Palette exacte si ≤ 256 couleurs, sinon null. */
export function exactPalette(rgba) {
  const map = new Map();
  for (let i = 0; i < rgba.length; i += 4) {
    const key = (rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2];
    if (!map.has(key)) {
      if (map.size >= 256) return null;
      map.set(key, map.size);
    }
  }
  return map;
}

/**
 * @param {number} w
 * @param {number} h
 * @param {Uint8Array|Uint8ClampedArray} rgba
 * @returns {Buffer}
 */
export function encodePNG(w, h, rgba) {
  if (!Number.isInteger(w) || !Number.isInteger(h) || w <= 0 || h <= 0) throw new Error(`PNG : taille invalide ${w}x${h}`);
  if (rgba.length !== w * h * 4) throw new Error(`PNG : ${rgba.length} octets pour ${w}x${h}`);
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  const pal = exactPalette(rgba);
  let raw, plte = null;
  if (pal) {
    ihdr[9] = 3;
    plte = Buffer.alloc(pal.size * 3);
    for (const [key, idx] of pal) { plte[idx * 3] = key >> 16; plte[idx * 3 + 1] = (key >> 8) & 255; plte[idx * 3 + 2] = key & 255; }
    raw = Buffer.alloc((w + 1) * h);
    for (let y = 0; y < h; y++) {
      raw[y * (w + 1)] = 0;
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        raw[y * (w + 1) + 1 + x] = pal.get((rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2]);
      }
    }
  } else {
    ihdr[9] = 2;
    raw = Buffer.alloc((w * 3 + 1) * h);
    for (let y = 0; y < h; y++) {
      raw[y * (w * 3 + 1)] = 0;
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4, o = y * (w * 3 + 1) + 1 + x * 3;
        raw[o] = rgba[i]; raw[o + 1] = rgba[i + 1]; raw[o + 2] = rgba[i + 2];
      }
    }
  }
  const parts = [sig, chunk('IHDR', ihdr)];
  if (plte) parts.push(chunk('PLTE', plte));
  parts.push(chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(parts);
}

/** Décode les PNG produits par encodePNG (filtre 0, indexé ou RVB 8 bits). Sert aux tests. */
export function decodePNG(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('PNG : signature invalide');
  let off = 8, w = 0, h = 0, type = 0, plte = null;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const t = buf.toString('latin1', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (t === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); type = data[9]; }
    else if (t === 'PLTE') plte = data;
    else if (t === 'IDAT') idat.push(data);
    off += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const out = new Uint8Array(w * h * 4);
  const bpp = type === 3 ? 1 : 3;
  for (let y = 0; y < h; y++) {
    if (raw[y * (w * bpp + 1)] !== 0) throw new Error('PNG : filtre non pris en charge');
    for (let x = 0; x < w; x++) {
      const s = y * (w * bpp + 1) + 1 + x * bpp, o = (y * w + x) * 4;
      if (type === 3) { const k = raw[s]; out[o] = plte[k * 3]; out[o + 1] = plte[k * 3 + 1]; out[o + 2] = plte[k * 3 + 2]; }
      else { out[o] = raw[s]; out[o + 1] = raw[s + 1]; out[o + 2] = raw[s + 2]; }
      out[o + 3] = 255;
    }
  }
  return { w, h, rgba: out };
}

/** Agrandissement au plus proche voisin (facteur entier) : garde les pixels nets. */
export function upscale(w, h, rgba, k) {
  if (k === 1) return { w, h, rgba };
  const W = w * k, H = h * k, out = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    const sy = (y / k) | 0;
    for (let x = 0; x < W; x++) {
      const si = (sy * w + ((x / k) | 0)) * 4, o = (y * W + x) * 4;
      out[o] = rgba[si]; out[o + 1] = rgba[si + 1]; out[o + 2] = rgba[si + 2]; out[o + 3] = 255;
    }
  }
  return { w: W, h: H, rgba: out };
}
