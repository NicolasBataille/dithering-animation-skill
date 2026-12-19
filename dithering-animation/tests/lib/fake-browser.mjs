// Simulated browser to run the engine's page path in Node: minimal DOM,
// in-memory 2D canvas, fake WebGL2 context (GL calls draw nothing, but
// Three.js and the engine run through all their code: setup, passes, read-backs).
// It is not a capture: it catches JS exceptions, not GPU rendering errors.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

/** Short message for an exception: text and first position (without copying a minified line). */
function brief(err) {
  if (!err || !err.stack) return String(err);
  const at = err.stack.split('\n').find((l) => /^\s+at /.test(l)) || '';
  return `${err.name}: ${err.message} ${at.trim().slice(0, 160)}`;
}

/** Fake WebGL2 context: numbered constants, silent functions, plausible answers. */
function fakeGL(canvas) {
  const consts = new Map();
  const K = (name) => { if (!consts.has(name)) consts.set(name, 0x1000 + consts.size); return consts.get(name); };
  const nameOf = (v) => { for (const [k, n] of consts) if (n === v) return k; return ''; };
  let id = 1;
  const fns = {
    // extensions common in a desktop browser; the others are absent (null)
    getExtension: (n) => (['EXT_color_buffer_float', 'EXT_color_buffer_half_float', 'OES_texture_float_linear', 'EXT_float_blend', 'WEBGL_debug_renderer_info'].includes(n) ? {} : n === 'EXT_texture_filter_anisotropic' ? { MAX_TEXTURE_MAX_ANISOTROPY_EXT: 0x84ff, TEXTURE_MAX_ANISOTROPY_EXT: 0x84fe } : null),
    getSupportedExtensions: () => [],
    getContextAttributes: () => ({ alpha: false, antialias: false, depth: true, stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: false }),
    getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
    getParameter: (p) => {
      const n = nameOf(p);
      if (n === 'VERSION') return 'WebGL 2.0';
      if (n === 'SHADING_LANGUAGE_VERSION') return 'WebGL GLSL ES 3.00';
      if (n === 'SCISSOR_BOX' || n === 'VIEWPORT') return new Int32Array([0, 0, canvas.width, canvas.height]);
      if (n.endsWith('_RANGE')) return new Float32Array([1, 1]);
      if (n === 'IMPLEMENTATION_COLOR_READ_FORMAT') return K('RGBA');
      if (n === 'IMPLEMENTATION_COLOR_READ_TYPE') return K('UNSIGNED_BYTE');
      if (n.startsWith('MAX_')) return 16384;
      if (n === 'SAMPLES') return 4;
      return 0;
    },
    getShaderParameter: () => true,
    getShaderInfoLog: () => '',
    getProgramParameter: (prog, p) => (nameOf(p) === 'LINK_STATUS' ? true : 0),
    getProgramInfoLog: () => '',
    getUniformLocation: () => ({}),
    getAttribLocation: () => -1,
    getActiveUniform: () => null,
    getActiveAttrib: () => null,
    checkFramebufferStatus: () => K('FRAMEBUFFER_COMPLETE'),
    isContextLost: () => false,
    readPixels: (x, y, w, h, f, t, buf) => { if (buf && buf.fill) buf.fill(96); },
    fenceSync: () => ({}),
    clientWaitSync: () => K('ALREADY_SIGNALED'),
    getError: () => 0,
  };
  return new Proxy({}, {
    get(_, k) {
      if (typeof k !== 'string') return undefined;
      if (k in fns) return fns[k];
      if (/^[A-Z0-9_]+$/.test(k)) return K(k);
      if (k === 'canvas') return canvas;
      if (k === 'drawingBufferWidth') return canvas.width;
      if (k === 'drawingBufferHeight') return canvas.height;
      if (k === 'drawingBufferColorSpace' || k === 'unpackColorSpace') return 'srgb';
      return (...a) => (k.startsWith('create') ? { id: id++ } : undefined);
    },
    set() { return true; },
  });
}

/** In-memory 2D context: real ImageData, everything else has no effect. */
function fake2D(canvas) {
  let last = null;
  const mk = (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
  const fns = {
    createImageData: (w, h) => mk(w, h),
    getImageData: (x, y, w, h) => (last && last.width === w && last.height === h ? last : mk(w, h)),
    putImageData: (img) => { last = img; },
    measureText: (s) => ({ width: String(s).length * 6 }),
  };
  return new Proxy({ canvas }, {
    get(o, k) { if (k in fns) return fns[k]; if (k in o) return o[k]; return () => undefined; },
    set(o, k, v) { o[k] = v; return true; },
  });
}

/** Elements of the page body (simple tags, no real nesting) for querySelector. */
function parseBody(html) {
  const body = (html.match(/<body[^>]*>([\s\S]*)<\/body>/i) || [, ''])[1].replace(/<script[\s\S]*?<\/script>/gi, '');
  const out = [];
  for (const m of body.matchAll(/<([a-z][a-z0-9]*)([^>]*)>([^<]*)/gi)) {
    const attrs = {};
    for (const a of m[2].matchAll(/([a-z-]+)="([^"]*)"/gi)) attrs[a[1]] = a[2];
    out.push({ tag: m[1], attrs, text: m[3].trim() });
  }
  return out;
}

/**
 * Creates a simulated browser.
 * @param {{width?:number,height?:number,reduced?:boolean,search?:string}} o
 */
export function makeBrowser(o = {}) {
  const W = o.width || 960, H = o.height || 540;
  const errors = [];
  let now = 0;
  let frames = [];

  class El {
    constructor(tag) {
      this.tagName = String(tag).toUpperCase();
      this.children = [];
      this.parentNode = null;
      this.attrs = {};
      this.listeners = {};
      this.className = '';
      this._text = '';
      const style = {};
      style.setProperty = (k, v) => { style[k] = v; };
      this.style = style;
    }
    get classList() {
      const el = this, list = () => el.className.split(/\s+/).filter(Boolean);
      return {
        add: (...c) => { el.className = [...new Set([...list(), ...c])].join(' '); },
        remove: (...c) => { el.className = list().filter((x) => !c.includes(x)).join(' '); },
        contains: (c) => list().includes(c),
        toggle: (c, on) => { const has = list().includes(c); if (on ?? !has) el.classList.add(c); else el.classList.remove(c); },
      };
    }
    get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
    set textContent(v) { this._text = String(v); this.children = []; }
    get id() { return this.attrs.id || ''; }
    set id(v) { this.attrs.id = String(v); }
    appendChild(c) { if (c.parentNode) c.parentNode.removeChild(c); this.children.push(c); c.parentNode = this; return c; }
    removeChild(c) { this.children = this.children.filter((x) => x !== c); c.parentNode = null; return c; }
    insertBefore(c) { return this.appendChild(c); }
    append(...cs) { for (const c of cs) this.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); }
    prepend(c) { if (c.parentNode) c.parentNode.removeChild(c); this.children.unshift(c); c.parentNode = this; return c; }
    replaceChildren(...cs) { for (const c of this.children) c.parentNode = null; this.children = []; this._text = ''; this.append(...cs); }
    // <dialog>
    showModal() { this.open = true; }
    close() { if (this.open) { this.open = false; this.dispatch('close'); } }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
    hasAttribute(k) { return k in this.attrs; }
    removeAttribute(k) { delete this.attrs[k]; }
    addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
    removeEventListener(type, fn) { this.listeners[type] = (this.listeners[type] || []).filter((f) => f !== fn); }
    dispatch(type, e = {}) {
      for (const fn of this.listeners[type] || []) fn(Object.assign({ type, target: this, preventDefault() {}, stopPropagation() {} }, e));
    }
    click() { this.dispatch('click'); }
    focus() {}
    getBoundingClientRect() { return { left: 0, top: 0, right: W, bottom: H, width: W, height: H, x: 0, y: 0 }; }
    *walk() { for (const c of this.children) { yield c; yield* c.walk(); } }
    matches(sel) {
      return sel.split(',').map((s) => s.trim()).some((s) => {
        const m = s.match(/^([a-z0-9]*)(?:#([\w-]+))?((?:\.[\w-]+)*)$/i);
        if (!m) return false;
        if (m[1] && m[1].toUpperCase() !== this.tagName) return false;
        if (m[2] && this.id !== m[2]) return false;
        const cls = m[3] ? m[3].slice(1).split('.') : [];
        return cls.every((c) => this.classList.contains(c));
      });
    }
    querySelectorAll(sel) { return [...this.walk()].filter((e) => e.matches(sel)); }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  }
  class Canvas extends El {
    constructor() { super('canvas'); this.width = 300; this.height = 150; this._ctx = {}; }
    getContext(type) {
      if (type === '2d') return (this._ctx['2d'] = this._ctx['2d'] || fake2D(this));
      if (/webgl/.test(type)) return (this._ctx.gl = this._ctx.gl || fakeGL(this));
      return null;
    }
    toDataURL() { return 'data:,'; }
  }

  const html = new El('html'), head = new El('head'), body = new El('body');
  html.appendChild(head); html.appendChild(body);
  const document = {
    readyState: 'complete',
    documentElement: html, head, body,
    listeners: {},
    createElement: (tag) => (String(tag).toLowerCase() === 'canvas' ? new Canvas() : new El(tag)),
    createElementNS: (ns, tag) => document.createElement(tag),
    createTextNode: (t) => { const e = new El('#text'); e.textContent = t; return e; },
    getElementById: (id) => html.querySelector('#' + id),
    querySelector: (s) => html.querySelector(s),
    querySelectorAll: (s) => html.querySelectorAll(s),
    addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); },
    removeEventListener() {},
    hidden: false,
    visibilityState: 'visible',
  };
  const observers = [];
  const media = { matches: !!o.reduced, media: '(prefers-reduced-motion: reduce)', listeners: [], addEventListener(t, fn) { this.listeners.push(fn); }, removeEventListener() {} };

  const g = {
    document,
    navigator: { userAgent: 'node-fake-browser', language: 'en' },
    location: { search: o.search || '', href: 'file:///fake/page.html', protocol: 'file:' },
    devicePixelRatio: 1,
    innerWidth: W, innerHeight: H,
    listeners: {},
    addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); },
    removeEventListener() {},
    matchMedia: () => media,
    getComputedStyle: () => ({ color: '', getPropertyValue: () => '' }),
    requestAnimationFrame: (fn) => { frames.push(fn); return frames.length; },
    cancelAnimationFrame: () => {},
    performance: { now: () => now },
    ResizeObserver: class { constructor(cb) { this.cb = cb; } observe() {} unobserve() {} disconnect() {} },
    // IntersectionObserver: records what it observes; a test calls b.intersect(el, true|false).
    IntersectionObserver: class {
      constructor(cb) { this.cb = cb; this.targets = new Set(); observers.push(this); }
      observe(el) { this.targets.add(el); }
      unobserve(el) { this.targets.delete(el); }
      disconnect() { this.targets.clear(); }
    },
    URLSearchParams,
    btoa: (s) => Buffer.from(String(s), 'latin1').toString('base64'),
    atob: (s) => Buffer.from(String(s), 'base64').toString('latin1'),
    TextDecoder, TextEncoder, AbortController, AbortSignal, EventTarget, Event, URL, Blob, structuredClone, queueMicrotask,
    CustomEvent: class extends Event { constructor(t, o = {}) { super(t); this.detail = o.detail; } },
    setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
    WebGL2RenderingContext: function WebGL2RenderingContext() {},
    HTMLCanvasElement: Canvas,
    // <img>: src can be read and written; the test fires onload / onerror itself.
    Image: class extends El { constructor() { super('img'); this.width = 0; this.height = 0; this.naturalWidth = 0; this.naturalHeight = 0; this.complete = false; } },
    console: {
      log() {}, info() {}, debug() {},
      warn: (...a) => { const s = a.join(' '); if (!/THREE\.|WebGL|extension/i.test(s)) errors.push('warn: ' + s); },
      error: (...a) => errors.push(a.map(String).join(' ')),
    },
  };
  g.window = g; g.self = g; g.globalThis = g;
  const ctx = vm.createContext(g);

  return {
    window: g, document, media, errors,
    /** Reports el entering (true) or leaving (false) the viewport to the observers watching it. */
    intersect(el, on) {
      for (const ob of observers) if (ob.targets.has(el)) ob.cb([{ target: el, isIntersecting: on }], ob);
    },
    get dk() { return g.__DK; },
    /** Evaluates an expression in the page and returns its value (JSON copy). */
    evaluate(src) { const v = vm.runInContext(src, ctx); return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); },
    /** Runs a script (source) in the page. */
    run(src, filename) {
      try { vm.runInContext(src, ctx, { filename }); }
      catch (err) { errors.push(`${filename}: ${brief(err)}`); }
    },
    /** Loads an HTML page: body (simple elements), external then inline scripts, in order. */
    load(file) {
      for (const e of parseBody(fs.readFileSync(file, 'utf8'))) {
        const el = document.createElement(e.tag);
        for (const [k, v] of Object.entries(e.attrs)) { if (k === 'class') el.className = v; else el.setAttribute(k, v); }
        if (e.text) el.textContent = e.text;
        body.appendChild(el);
      }
      const page = fs.readFileSync(file, 'utf8');
      for (const m of page.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/gi)) {
        const src = (m[1].match(/\bsrc="([^"]+)"/) || [])[1];
        if (src) {
          let code = fs.readFileSync(path.resolve(path.dirname(file), src), 'utf8');
          if (/three\.min\.js$/.test(src)) code += '\n;globalThis.THREE = THREE;';
          this.run(code, src);
        } else this.run(m[2], path.basename(file) + ' (inline)');
      }
    },
    /** Advances n frames (rAF) of dt milliseconds. */
    tick(n = 1, dt = 1000 / 60) {
      for (let i = 0; i < n; i++) {
        now += dt;
        const run = frames; frames = [];
        for (const fn of run) {
          try { fn(now); } catch (err) { errors.push('rAF: ' + brief(err)); }
        }
      }
    },
    key(k) { for (const fn of g.listeners.keydown || []) fn({ key: k, target: body, preventDefault() {} }); },
  };
}
