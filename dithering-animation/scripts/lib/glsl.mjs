// Sources GLSL finales des passes du moteur, telles que Three.js r180 les assemble pour WebGL2
// (contexte simulé, rien n'est dessiné), puis compilation par un vrai compilateur :
// glslangValidator (référence Khronos, GLSL ES 3.00 strict) s'il est installé, sinon l'OpenGL
// de macOS (GLSL 4.10 : n'attrape pas les conversions implicites int -> float interdites en ES).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadEngine } from './engine.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** Contexte WebGL2 simulé qui enregistre les programmes liés. */
function recordingContext() {
  const shaders = [], consts = new Map();
  let idc = 1;
  const nameOf = (v) => { for (const [k, x] of consts) if (x === v) return k; return ''; };
  const fns = {
    getExtension: () => ({}),
    getSupportedExtensions: () => [],
    getContextAttributes: () => ({ alpha: false, antialias: false, depth: true, stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: false }),
    getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
    getParameter: (p) => {
      const name = nameOf(p);
      if (name === 'VERSION') return 'WebGL 2.0';
      if (name === 'SHADING_LANGUAGE_VERSION') return 'WebGL GLSL ES 3.00';
      if (name === 'SCISSOR_BOX' || name === 'VIEWPORT') return new Int32Array([0, 0, 300, 150]);
      if (name.startsWith('MAX_')) return 16384;
      if (name === 'SAMPLES') return 4;
      return 0;
    },
    createShader: (type) => ({ id: idc++, type }),
    shaderSource: (s, src) => { s.src = src; },
    getShaderParameter: () => true,
    getShaderInfoLog: () => '',
    getProgramParameter: (p, k) => nameOf(k) === 'LINK_STATUS',
    getProgramInfoLog: () => '',
    attachShader: (p, s) => { (p.sh = p.sh || []).push(s); },
    linkProgram: (p) => {
      const vs = p.sh.find((s) => s.type === consts.get('VERTEX_SHADER')), fsh = p.sh.find((s) => s.type === consts.get('FRAGMENT_SHADER'));
      shaders.push({ vert: vs.src, frag: fsh.src });
    },
    createProgram: () => ({ id: idc++ }),
    getUniformLocation: () => ({}), getAttribLocation: () => -1, getActiveUniform: () => null, getActiveAttrib: () => null,
    checkFramebufferStatus: () => consts.get('FRAMEBUFFER_COMPLETE'),
    isContextLost: () => false,
  };
  const canvas = { width: 300, height: 150, style: {}, addEventListener() {}, removeEventListener() {} };
  const gl = new Proxy({}, {
    get(t, k) {
      if (typeof k !== 'string') return undefined;
      if (k in fns) return fns[k];
      if (/^[A-Z0-9_]+$/.test(k)) { if (!consts.has(k)) consts.set(k, 0x1000 + consts.size); return consts.get(k); }
      if (k === 'canvas') return canvas;
      if (k === 'drawingBufferWidth' || k === 'drawingBufferHeight') return 300;
      return () => (k.startsWith('create') ? { id: idc++ } : undefined);
    },
  });
  canvas.getContext = () => gl;
  return { gl, canvas, shaders };
}

/**
 * Les passes plein écran du moteur (tilt-shift, étalonnage, trame, halftone, CRT, braille, blocs, ASCII, halo).
 * @returns {{name:string, vert:string, frag:string}[]}
 */
export function extractShaders() {
  const D = loadEngine(), THREE = globalThis.THREE;
  const { gl, canvas, shaders } = recordingContext();
  const hadCtor = 'WebGL2RenderingContext' in globalThis;
  if (!hadCtor) globalThis.WebGL2RenderingContext = function WebGL2RenderingContext() {};
  try {
    const renderer = new THREE.WebGLRenderer({ canvas, context: gl });
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const V3 = () => new THREE.Vector3();
    const uniforms = {
      uPal: { value: Array.from({ length: 32 }, V3) }, uPalLab: { value: Array.from({ length: 32 }, V3) }, uPalN: { value: 2 },
      uPenalty: { value: 0.3 }, uStrength: { value: 1 }, uExposure: { value: 1 }, uContrast: { value: 1 }, uSaturation: { value: 1 },
      uSoftClip: { value: 1 }, uDark: { value: V3() },
    };
    const out = [];
    for (const name of Object.keys(D.glsl).filter((n) => n !== 'common' && n !== 'vert')) {
      const scene = new THREE.Scene();
      scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ vertexShader: D.glsl.vert, fragmentShader: D.glsl[name], uniforms })));
      const before = shaders.length;
      renderer.compile(scene, cam);
      if (shaders.length === before) throw new Error('aucun programme assemblé pour la passe ' + name);
      out.push({ name, ...shaders[shaders.length - 1] });
    }
    return out;
  } finally {
    if (!hadCtor) delete globalThis.WebGL2RenderingContext;
  }
}

/** GLSL ES 3.00 -> GLSL 4.10 (cœur macOS) : en-tête de version, précisions retirées. */
export function toDesktop(src) {
  return src.replace(/^#version 300 es/m, '#version 410').replace(/^\s*precision\s+\w+\s+\w+\s*;\s*$/gm, '');
}

const has = (bin, args) => { const r = spawnSync(bin, args, { encoding: 'utf8' }); return !r.error && r.status === 0; };

/** Compilateur disponible : glslangValidator, ou l'OpenGL de macOS via un petit outil C compilé une fois. */
export function findCompiler() {
  if (has('glslangValidator', ['--version'])) return { kind: 'glslang', bin: 'glslangValidator', label: 'glslangValidator (GLSL ES 3.00 strict)' };
  if (process.platform === 'darwin' && has('clang', ['--version'])) {
    const src = path.join(HERE, 'glcompile.c');
    const sum = crypto.createHash('sha1').update(fs.readFileSync(src)).digest('hex').slice(0, 10);
    const bin = path.join(os.tmpdir(), `dk-glcompile-${sum}`);
    if (!fs.existsSync(bin)) execFileSync('clang', ['-O1', '-o', bin, src, '-framework', 'OpenGL'], { stdio: 'pipe' });
    return { kind: 'cgl', bin, label: 'OpenGL macOS (GLSL 4.10)' };
  }
  return null;
}

/**
 * Compile chaque étape ; renvoie une ligne par étape.
 * @returns {{name:string, stage:'vert'|'frag', ok:boolean, log:string}[]}
 */
export function compileShaders(list, compiler) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dk-glsl-'));
  try {
    const files = [];
    for (const s of list) for (const stage of ['vert', 'frag']) {
      const file = path.join(dir, `${s.name}.${stage}`);
      fs.writeFileSync(file, compiler.kind === 'cgl' ? toDesktop(s[stage]) : s[stage]);
      files.push({ name: s.name, stage, file });
    }
    if (compiler.kind === 'glslang') {
      return files.map((f) => {
        const r = spawnSync(compiler.bin, [f.file], { encoding: 'utf8' });
        return { name: f.name, stage: f.stage, ok: r.status === 0, log: (r.stdout + r.stderr).replace(f.file, '').trim() };
      });
    }
    const r = spawnSync(compiler.bin, files.map((f) => f.file), { encoding: 'utf8' });
    if (r.error || (r.status !== 0 && r.status !== 1)) throw new Error('compilateur OpenGL : ' + (r.stderr || (r.error && r.error.message) || 'échec').trim());
    const lines = r.stdout.split('\n');
    return files.map((f) => {
      const i = lines.findIndex((l) => l.endsWith(' ' + f.file));
      if (i < 0) return { name: f.name, stage: f.stage, ok: false, log: 'pas de résultat' };
      const log = [];
      for (let j = i + 1; j < lines.length && !/^(OK|FAIL) /.test(lines[j]); j++) if (lines[j].trim()) log.push(lines[j].trim());
      return { name: f.name, stage: f.stage, ok: lines[i].startsWith('OK'), log: log.join('\n') };
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
