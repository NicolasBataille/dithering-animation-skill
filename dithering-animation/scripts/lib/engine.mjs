// Loads the engine (three + dither.js + glyphs.js + scene-kit.js) into Node, in headless mode,
// and runs an example's inline script to get its scene spec.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

export const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const rel = (p) => path.join(SKILL_DIR, p);

let loaded = false;

/** @returns {any} the global Dither API */
export function loadEngine() {
  if (loaded) { globalThis.Dither.headless.reset(); return globalThis.Dither; }
  globalThis.DITHER_HEADLESS = true;
  if (!globalThis.THREE) {
    const three = fs.readFileSync(rel('engine/vendor/three.min.js'), 'utf8');
    vm.runInThisContext(three + '\n;globalThis.THREE = THREE;', { filename: 'three.min.js' });
  }
  vm.runInThisContext(fs.readFileSync(rel('engine/dither.js'), 'utf8'), { filename: 'dither.js' });
  const glyphs = rel('engine/glyphs.js');
  if (fs.existsSync(glyphs)) vm.runInThisContext(fs.readFileSync(glyphs, 'utf8'), { filename: 'glyphs.js' });
  const kit = rel('engine/scene-kit.js');
  if (fs.existsSync(kit)) vm.runInThisContext(fs.readFileSync(kit, 'utf8'), { filename: 'scene-kit.js' });
  loaded = true;
  return globalThis.Dither;
}

/** Inline scripts (no src attribute) of an HTML page. */
export function inlineScripts(html) {
  const out = [];
  const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) if (m[1].trim()) out.push(m[1]);
  return out;
}

/** External scripts (src attribute) of an HTML page. */
export function externalScripts(html) {
  const out = [];
  const re = /<script[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi;
  let m;
  while ((m = re.exec(html))) out.push(m[1]);
  return out;
}

/**
 * Runs an example in headless mode and returns the scenes it declares.
 * @param {string} file path of the .html
 * @returns {{kind: 'diorama'|'pixels', spec: any}[]}
 */
export function loadExample(file) {
  const D = loadEngine();
  D.headless.reset();
  const html = fs.readFileSync(file, 'utf8');
  for (const code of inlineScripts(html)) {
    // A scope per example: avoids const collisions between files.
    vm.runInThisContext('(function(){\n' + code + '\n})();', { filename: path.basename(file) });
  }
  return D.headless.registry.slice();
}
