/*!
 * glyphs.js 1.0.0 — glyph output for dither.js (load it after dither.js).
 * Turns a low-resolution image (one pixel per character cell) into characters of a ramp,
 * stamped in the engine's 5x7 pixel font into the scene raster, before dithering.
 * A mask per cell mixes glyphs and dithering by zone, or dissolves one into the other.
 * MIT licence.
 */
(function (root) {
  'use strict';
  const D = root.Dither;
  if (!D) throw new Error('glyphs.js: load engine/dither.js first');

  // Glyphs that only the ramps use (the shared font maps lower case onto capitals).
  const EXTRA = { x: [0, 0, 17, 10, 4, 10, 17] };
  // Preset ramps, from empty to dense (each step has at least as much ink as the one before).
  const RAMPS = {
    classic: ' .-:+=*%@#',
    waves: ' .~:+xo8@',
    sparks: ' .:+*#',
    dots: ' .·:o%@',
    blocks: ' .:░▒▓█',
  };
  const SHADES = { '░': [10, 0, 21, 0, 10, 0, 21], '▒': [10, 21, 10, 21, 10, 21, 10], '▓': [21, 31, 27, 31, 21, 31, 27] };

  /** Rows of a character (7 rows of 5 bits), or null if there is no glyph for it. */
  function glyphRows(ch) {
    return EXTRA[ch] || SHADES[ch] || D.font.glyphs[ch] || null;
  }
  const bits = (rows) => rows.reduce((n, r) => { let c = 0; for (let v = r; v; v >>= 1) c += v & 1; return n + c; }, 0);
  const rampCache = new Map();
  /**
   * A ramp of characters from empty to dense: a preset name or the characters themselves.
   * @param {string} spec
   * @returns {{chars:string, n:number, rows:number[][], ink:number[]}}
   */
  function ramp(spec) {
    if (spec && spec.isRamp) return spec;
    const chars = RAMPS[spec] || String(spec == null ? 'classic' : spec);
    if (rampCache.has(chars)) return rampCache.get(chars);
    const list = [...chars];
    // (a single character is accepted, to look at one glyph; a real ramp has two or more)
    if (!list.length) throw new Error('A ramp needs at least two characters: ' + JSON.stringify(spec));
    const rows = list.map((ch) => {
      const r = glyphRows(ch);
      if (!r) throw new Error('Ramp: no glyph for ' + JSON.stringify(ch) + ' (known: ' + Object.keys(RAMPS).join(', ') + ')');
      return r;
    });
    const out = { isRamp: true, chars, n: list.length, list, rows, ink: rows.map(bits) };
    rampCache.set(chars, out);
    return out;
  }

  // Ordered threshold per cell (Bayer 4): the order in which cells switch in a dissolve.
  const B4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  /** Threshold of a cell in (0, 1): a mask value above it turns the cell on. */
  function cellThreshold(cx, cy) { return (B4[((cy & 3) << 2) | (cx & 3)] + 0.5) / 16; }

  const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const q5 = (v) => (v <= 0 ? 0 : v >= 1 ? 31 : (v * 31 + 0.5) | 0);

  /**
   * A grid of character cells laid over a raster.
   * - `field`: a Raster with one pixel per cell; draw into it (or sample() a raster), its
   *   brightness picks the character, its colour the ink.
   * - `mask`: one value per cell, 0 to 1; a cell is stamped when the value passes its
   *   ordered threshold (1 = always, 0 = never, between = a dissolve, cell by cell).
   * Modes: 'over' (cell background + ink, hides what is under the cell), 'ink' (ink only,
   * the dithered image shows between the strokes), 'add' (ink added as light).
   */
  class GlyphLayer {
    constructor(opts = {}) {
      this.ramp = ramp(opts.ramp || 'classic');
      this.scale = Math.max(1, opts.scale | 0 || 1);
      this.mode = opts.mode || 'over';
      if (!['over', 'ink', 'add'].includes(this.mode)) throw new Error('Glyph mode: over, ink or add (got ' + this.mode + ')');
      this.palette = opts.palette ? D.palette(opts.palette) : null;
      this.color = opts.color && opts.color !== 'cell' ? D.parseColor(opts.color) : null;
      this.bg = opts.bg == null ? null : opts.bg === 'cell' ? 'cell' : D.parseColor(opts.bg);
      this.bgGain = opts.bgGain == null ? 0.18 : opts.bgGain;
      this.gain = opts.gain == null ? 1 : opts.gain;
      this.curve = opts.curve == null ? 1 : opts.curve;
      // 'luma' (perceived brightness) or 'max' (brightest channel: a saturated colour can still
      // reach the densest character, for a monochrome output in one hue).
      this.measure = opts.measure === 'max' ? 'max' : 'luma';
      this.dither = !!opts.dither;
      this.quantize = opts.quantize == null ? this.mode !== 'add' : !!opts.quantize;
      this.cols = 0; this.rows = 0; this.x0 = 0; this.y0 = 0;
      this.field = null; this.mask = null; this.chars = null;
      this._extra = [];          // glyphs placed with put(), outside the ramp
      this._extraIndex = new Map();
      this._offsets = this.ramp.rows.map((rows) => {
        const o = [];
        rows.forEach((r, y) => { for (let x = 0; x < 5; x++) if (r & (16 >> x)) o.push(x, y); });
        return o;
      });
    }
    get cellW() { return 6 * this.scale; }
    get cellH() { return 8 * this.scale; }
    /** Sizes the grid to a raster: as many whole cells as fit, centred. Cheap when nothing changed. */
    fit(g) {
      const cols = Math.max(1, Math.floor(g.w / this.cellW)), rows = Math.max(1, Math.floor(g.h / this.cellH));
      this.x0 = Math.floor((g.w - cols * this.cellW) / 2);
      this.y0 = Math.floor((g.h - rows * this.cellH) / 2);
      if (cols !== this.cols || rows !== this.rows || !this.field) {
        this.cols = cols; this.rows = rows;
        this.field = new D.Raster(cols, rows);
        this.mask = new Float32Array(cols * rows).fill(1);
        this.chars = new Int16Array(cols * rows).fill(-1);
      }
      return this;
    }
    /** Clears the field (default black: no character) and the characters placed with put(). */
    clear(c = '#000000') { this.field.clear(c); this.chars.fill(-1); return this; }
    /**
     * Places a given character in a cell, whatever its brightness (a bridge cable, a sign,
     * the "!" of a rising fuse). `color` is the ink; the cell still follows the mask and the mode.
     */
    put(cx, cy, ch, color) {
      cx = Math.floor(cx); cy = Math.floor(cy);
      if (cx < 0 || cy < 0 || cx >= this.cols || cy >= this.rows) return this;
      let k = this._extraIndex.get(ch);
      if (k === undefined) {
        const rows = glyphRows(ch);
        if (!rows) throw new Error('put: no glyph for ' + JSON.stringify(ch));
        const o = [];
        rows.forEach((r, y) => { for (let x = 0; x < 5; x++) if (r & (16 >> x)) o.push(x, y); });
        k = this._extra.length; this._extra.push(o); this._extraIndex.set(ch, k);
      }
      const i = cy * this.cols + cx, c = D.parseColor(color);
      this.chars[i] = k;
      this.field.buf[i * 3] = c[0]; this.field.buf[i * 3 + 1] = c[1]; this.field.buf[i * 3 + 2] = c[2];
      return this;
    }
    /** Fills the mask from fn(cx, cy, u, v), u and v the cell centre in 0..1. */
    fillMask(fn) {
      const { cols, rows, mask } = this;
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) mask[y * cols + x] = fn(x, y, (x + 0.5) / cols, (y + 0.5) / rows);
      return this;
    }
    /** Averages a raster over each cell into the field (the raster has the size given to fit). */
    sample(src) {
      const { cols, rows, field } = this, cw = this.cellW, ch = this.cellH, S = src.buf, F = field.buf, inv = 1 / (cw * ch);
      for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
        let r = 0, g = 0, b = 0;
        const sx = this.x0 + cx * cw, sy = this.y0 + cy * ch;
        for (let y = sy; y < sy + ch; y++) {
          let i = (y * src.w + sx) * 3;
          for (let x = 0; x < cw; x++, i += 3) { r += S[i]; g += S[i + 1]; b += S[i + 2]; }
        }
        const o = (cy * cols + cx) * 3;
        F[o] = r * inv; F[o + 1] = g * inv; F[o + 2] = b * inv;
      }
      return this;
    }
    /** Step of the ramp for a cell (0 = empty). */
    stepAt(cx, cy) {
      const i = (cy * this.cols + cx) * 3, F = this.field.buf;
      const r = F[i], g = F[i + 1], b = F[i + 2];
      let l = clamp01(this.measure === 'max' ? (r > g ? (r > b ? r : b) : (g > b ? g : b)) : luma(r, g, b));
      if (this.curve !== 1) l = Math.pow(l, this.curve);
      const n = this.ramp.n - 1;
      const k = this.dither ? Math.floor(l * n + cellThreshold(cx, cy)) : Math.round(l * n);
      return k < 0 ? 0 : k > n ? n : k;
    }
    /** Character chosen for a cell. */
    charAt(cx, cy) {
      const k = this.chars ? this.chars[cy * this.cols + cx] : -1;
      if (k >= 0) for (const [ch, j] of this._extraIndex) if (j === k) return ch;
      return this.ramp.list[this.stepAt(cx, cy)];
    }
    _quant(r, g, b, out) {
      if (!this.quantize || !this.palette) { out[0] = r; out[1] = g; out[2] = b; return out; }
      const P = this.palette, lut = D.paletteLUT(P);
      const c = P.rgb[lut.I[(q5(r) << 10) | (q5(g) << 5) | q5(b)]];
      out[0] = c[0]; out[1] = c[1]; out[2] = c[2];
      return out;
    }
    /**
     * Stamps the cells into the raster g (same size as given to fit). Returns the number
     * of cells stamped (cells whose mask passed, empty characters included).
     */
    stamp(g) {
      if (!this.field) this.fit(g);
      const { cols, rows, mask, mode } = this, F = this.field.buf, B = g.buf, W = g.w, s = this.scale;
      const cw = this.cellW, ch = this.cellH, ink = [0, 0, 0], bg = [0, 0, 0];
      const fixedBg = Array.isArray(this.bg) ? this._quant(this.bg[0], this.bg[1], this.bg[2], [0, 0, 0]) : null;
      const fixedInk = this.color ? this._quant(this.color[0], this.color[1], this.color[2], [0, 0, 0]) : null;
      let drawn = 0;
      for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
        const ci = cy * cols + cx, m = mask[ci];
        if (!(m > 0) || (m < 1 && m <= cellThreshold(cx, cy))) continue;
        drawn++;
        const fi = ci * 3, r = F[fi], gg = F[fi + 1], b = F[fi + 2];
        const px0 = this.x0 + cx * cw, py0 = this.y0 + cy * ch;
        if (mode === 'over' && this.bg) {
          const c = fixedBg || this._quant(clamp01(r * this.bgGain), clamp01(gg * this.bgGain), clamp01(b * this.bgGain), bg);
          for (let y = py0; y < py0 + ch; y++) for (let x = px0, i = (y * W + px0) * 3; x < px0 + cw; x++, i += 3) { B[i] = c[0]; B[i + 1] = c[1]; B[i + 2] = c[2]; }
        }
        const ov = this.chars[ci];
        const off = ov >= 0 ? this._extra[ov] : this._offsets[this.stepAt(cx, cy)];
        if (!off.length) continue;
        let c;
        if (fixedInk) c = fixedInk;
        else if (mode === 'add') { ink[0] = r * this.gain; ink[1] = gg * this.gain; ink[2] = b * this.gain; c = ink; }
        else c = this._quant(clamp01(r * this.gain), clamp01(gg * this.gain), clamp01(b * this.gain), ink);
        for (let j = 0; j < off.length; j += 2) {
          const X = px0 + off[j] * s, Y = py0 + off[j + 1] * s;
          for (let yy = 0; yy < s; yy++) {
            let i = ((Y + yy) * W + X) * 3;
            for (let xx = 0; xx < s; xx++, i += 3) {
              if (mode === 'add') { B[i] += c[0]; B[i + 1] += c[1]; B[i + 2] += c[2]; }
              else { B[i] = c[0]; B[i + 1] = c[1]; B[i + 2] = c[2]; }
            }
          }
        }
      }
      return drawn;
    }
  }

  /** @param {object} opts see GlyphLayer */
  function layer(opts) { return new GlyphLayer(opts); }

  D.glyphs = { VERSION: '1.0.0', RAMPS, ramp, glyphRows, layer, GlyphLayer, cellThreshold };
})(typeof globalThis !== 'undefined' ? globalThis : this);
