// Charge le moteur (three + dither.js + scene-kit.js) dans Node, en mode sans tête,
// et exécute le script inline d'un exemple pour récupérer sa spécification de scène.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

export const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const rel = (p) => path.join(SKILL_DIR, p);

let loaded = false;

/** @returns {any} l'API globale Dither */
export function loadEngine() {
  if (loaded) { globalThis.Dither.headless.reset(); return globalThis.Dither; }
  globalThis.DITHER_HEADLESS = true;
  if (!globalThis.THREE) {
    const three = fs.readFileSync(rel('engine/vendor/three.min.js'), 'utf8');
    vm.runInThisContext(three + '\n;globalThis.THREE = THREE;', { filename: 'three.min.js' });
  }
  vm.runInThisContext(fs.readFileSync(rel('engine/dither.js'), 'utf8'), { filename: 'dither.js' });
  const kit = rel('engine/scene-kit.js');
  if (fs.existsSync(kit)) vm.runInThisContext(fs.readFileSync(kit, 'utf8'), { filename: 'scene-kit.js' });
  loaded = true;
  return globalThis.Dither;
}

/** Scripts inline (sans attribut src) d'une page HTML. */
export function inlineScripts(html) {
  const out = [];
  const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) if (m[1].trim()) out.push(m[1]);
  return out;
}

/** Scripts externes (attribut src) d'une page HTML. */
export function externalScripts(html) {
  const out = [];
  const re = /<script[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi;
  let m;
  while ((m = re.exec(html))) out.push(m[1]);
  return out;
}

/**
 * Exécute un exemple en mode sans tête et renvoie les scènes déclarées.
 * @param {string} file chemin du .html
 * @returns {{kind: 'diorama'|'pixels', spec: any}[]}
 */
export function loadExample(file) {
  const D = loadEngine();
  D.headless.reset();
  const html = fs.readFileSync(file, 'utf8');
  for (const code of inlineScripts(html)) {
    // Portée propre à chaque exemple : évite les collisions de const entre fichiers.
    vm.runInThisContext('(function(){\n' + code + '\n})();', { filename: path.basename(file) });
  }
  return D.headless.registry.slice();
}
