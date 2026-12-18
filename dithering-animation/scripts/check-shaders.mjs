#!/usr/bin/env node
// Compile les shaders des passes du moteur avec un vrai compilateur GLSL, sans navigateur.
// glslangValidator (Khronos, GLSL ES 3.00 strict) s'il est installé ; sinon, sur macOS, l'OpenGL du
// système (GLSL 4.10, un peu plus permissif). Code de sortie : 0 tout compile, 1 erreur, 2 pas de compilateur.
//
//   node scripts/check-shaders.mjs
//   node scripts/check-shaders.mjs --dump <dossier>    écrit aussi les sources assemblées
import fs from 'node:fs';
import path from 'node:path';
import { extractShaders, findCompiler, compileShaders } from './lib/glsl.mjs';

function main() {
  const args = process.argv.slice(2);
  const dump = args[0] === '--dump' ? path.resolve(args[1] || 'shaders') : null;
  const list = extractShaders();
  if (dump) {
    fs.mkdirSync(dump, { recursive: true });
    for (const s of list) { fs.writeFileSync(path.join(dump, s.name + '.vert'), s.vert); fs.writeFileSync(path.join(dump, s.name + '.frag'), s.frag); }
    process.stdout.write(`sources -> ${dump}\n`);
  }
  const compiler = findCompiler();
  if (!compiler) {
    process.stdout.write('Aucun compilateur GLSL : installer glslangValidator (Khronos), ou lancer sur macOS avec clang.\n');
    process.exitCode = 2;
    return;
  }
  process.stdout.write(`compilateur : ${compiler.label}\n`);
  const res = compileShaders(list, compiler);
  for (const r of res) {
    process.stdout.write(`${r.ok ? 'ok    ' : 'ÉCHEC '} ${r.name}.${r.stage}\n`);
    if (!r.ok && r.log) process.stdout.write(r.log.split('\n').map((l) => '         ' + l).join('\n') + '\n');
  }
  const bad = res.filter((r) => !r.ok).length;
  process.stdout.write(`${res.length - bad}/${res.length} étapes compilées\n`);
  process.exitCode = bad ? 1 : 0;
}

main();
