#!/usr/bin/env node
// Compiles the engine's shader passes with a real GLSL compiler, without a browser.
// glslangValidator (Khronos, strict GLSL ES 3.00) if it is installed; otherwise, on macOS, the system's
// OpenGL (GLSL 4.10, a little more lenient). Exit code: 0 all compile, 1 error, 2 no compiler.
//
//   node scripts/check-shaders.mjs
//   node scripts/check-shaders.mjs --dump <dir>    also writes the assembled sources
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
    process.stdout.write('No GLSL compiler: install glslangValidator (Khronos), or run on macOS with clang.\n');
    process.exitCode = 2;
    return;
  }
  process.stdout.write(`compiler: ${compiler.label}\n`);
  const res = compileShaders(list, compiler);
  for (const r of res) {
    process.stdout.write(`${r.ok ? 'ok    ' : 'FAIL  '} ${r.name}.${r.stage}\n`);
    if (!r.ok && r.log) process.stdout.write(r.log.split('\n').map((l) => '         ' + l).join('\n') + '\n');
  }
  const bad = res.filter((r) => !r.ok).length;
  process.stdout.write(`${res.length - bad}/${res.length} stages compiled\n`);
  process.exitCode = bad ? 1 : 0;
}

main();
