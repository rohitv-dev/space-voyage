// Builds the sound sample page into one file that opens by itself: node tools/sound-sample.mjs <out.html>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const out = process.argv[2];
if (!out) throw new Error('Say where to write the page: node tools/sound-sample.mjs <out.html>');
const from = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));

const built = await build({
  configFile: false, publicDir: false, logLevel: 'error',
  build: { write: false, target: 'es2022', modulePreload: false, lib: { entry: from('src/sound/sample.ts'), formats: ['iife'], name: 'sample' } },
});
const chunks = [built].flat()[0].output;
if (chunks.length !== 1) throw new Error(`Expected one script, got ${chunks.map((c) => c.fileName)}`);
const script = chunks[0].code.replaceAll('</script', '<\\/script');
const page = readFileSync(from('src/sound/sample.html'), 'utf8').replace('<!--script-->', () => `<script>\n${script}</script>`);
mkdirSync(dirname(resolve(out)), { recursive: true });
writeFileSync(out, page);
console.log(`${resolve(out)}: ${Math.round(page.length / 1024)} kB`);
