// Captures fixed shots and GPU timings in the installed Chrome, on the real graphics card.
// Usage: node tools/capture.mjs [--shots=a,b] [--query="flat&steps=48"] [--out=name] [--check]
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split(/=(.*)/s)));
const shots = (args.shots ?? 'speck,first-shape,edge-on,tilted,lensed-stars,skimming,inside-disc,side-on').split(',');
const out = `captures/${args.out ?? 'latest'}`;
mkdirSync(out, { recursive: true });

const server = await createServer({ server: { port: 5199, strictPort: true }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-webgpu', '--force-high-performance-gpu'] });
let failed = false;
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log(`[${m.type()}] ${m.text().slice(0, 1500)}`); });
  for (const shot of shots) {
    await page.goto(`http://localhost:5199/?width=1920&height=1080&shot=${shot}&${args.query ?? ''}`);
    await page.waitForFunction(() => window.voyage || window.voyageError, null, { timeout: 30000 });
    const error = await page.evaluate(() => window.voyageError);
    if (error) throw new Error(error);
    const gpu = await page.evaluate(() => window.voyage.gpuName);
    if (/swiftshader|llvmpipe|basic render|software/i.test(gpu)) throw new Error(`Software renderer: ${gpu}`);
    await page.waitForFunction(() => window.voyage.report().samples >= 60, null, { timeout: 20000 }).catch(() => console.log('  no GPU timings'));
    const { passes } = await page.evaluate(() => window.voyage.report());
    console.log(shot.padEnd(14), gpu, Object.entries(passes).map(([k, v]) => `${k} ${v.toFixed(2)} ms`).join(', '));
    await page.screenshot({ path: `${out}/${shot}.png` });
    if ('check' in args) { console.log('table error', await page.evaluate(() => window.voyage.checkTable())); delete args.check; }
  }
} catch (error) { failed = true; console.error(String(error)); }
await browser.close();
await server.close();
process.exit(failed ? 1 : 0);
