/**
 * Checks every shader with naga, the shader compiler of wgpu, without a browser or a graphics card.
 * It is not Chrome's compiler, so this is quicker than a run of the game but does not replace one.
 * node tools/shader-check.mjs
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { nagaVersion, parseWgsl, validate } from 'naga-wasm';
import { runnerImport } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const { module } = await runnerImport('/tools/shader-capture.ts', { root, configFile: false, logLevel: 'error' });
// With and without 'float32-filterable', which many phones lack: some shaders differ (render/floatTables.ts).
const shaders = [];
for (const filtered of [true, false]) {
  const card = filtered ? '' : ' (unfiltered floats)';
  for (const shader of await module.captureShaders(filtered)) shaders.push({ ...shader, step: shader.step + card });
}

/** Every function written by hand in WGSL, and its file. All must turn up, or some shader was not checked. */
const written = new Map();
for (const file of readdirSync(`${root}/src`, { recursive: true })) {
  if (!file.endsWith('.ts')) continue;
  for (const [, name] of readFileSync(`${root}/src/${file}`, 'utf8').matchAll(/(?:^\s*|wgslFn\(\s*')fn\s+(\w+)\s*\(/gm)) {
    written.set(name, `src/${file.replaceAll('\\', '/')}`);
  }
}
const has = (code, name) => new RegExp(`\\bfn\\s+${name}\\s*\\(`).test(code);

let failed = 0;
for (const { step, stage, code } of shaders) {
  try {
    const parsed = parseWgsl(code);
    validate(parsed).free();
    parsed.free();
  } catch (error) {
    failed++;
    const inside = [...written.keys()].filter((name) => has(code, name));
    console.error(`\n${step}, ${stage} shader${inside.length ? ` with ${inside.join(', ')}` : ''}`);
    // naga's report shows the lines, numbered within the code that Three.js wrote.
    console.error(error.formatted ?? error);
  }
}

const missing = [...written].filter(([name]) => !shaders.some(({ code }) => has(code, name)));
for (const [name, file] of missing) console.error(`Not checked: ${name} in ${file} is in no shader that was built. Add it to tools/shader-capture.ts.`);

console.log(`naga ${nagaVersion}: ${shaders.length} shaders, ${written.size - missing.length} of ${written.size} WGSL functions, ${failed} with errors.`);
if (failed || missing.length || !written.size) process.exitCode = 1;
