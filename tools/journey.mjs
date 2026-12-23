// Flies to the hole with F and checks every frame for pops: changes much bigger than those just before and after.
// Saves a contact sheet to captures/journey.png.
// Usage: node tools/journey.mjs [width] [height]
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const [width = 1280, height = 720] = process.argv.slice(2).map(Number);
const server = await createServer({ server: { port: 5187, strictPort: true }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width, height } });
page.on('console', (m) => { if (m.type() === 'error') console.log(m.text().slice(0, 500)); });
await page.goto('http://localhost:5187/');
await page.waitForFunction(() => window.voyage || window.voyageError);
await page.waitForTimeout(1000);
await page.evaluate(() => {
  const [w, h] = [96, 54];
  const small = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
  const canvas = document.querySelector('canvas');
  window.log = [];
  window.pictures = [];
  let before, last = performance.now();
  const tick = (now) => {
    small.drawImage(canvas, 0, 0, w, h);
    const data = small.getImageData(0, 0, w, h).data;
    let change = 0, light = 0;
    for (let i = 0; i < data.length; i += 4) {
      light += data[i];
      if (before) change += Math.abs(data[i] - before[i]) + Math.abs(data[i + 2] - before[i + 2]);
    }
    before = data;
    window.log.push({ ms: now - last, change: change / (w * h), light: light / (w * h), distance: window.voyage.distance() });
    last = now;
    if (window.log.length % 55 === 1 && window.pictures.length < 18) {
      const full = new OffscreenCanvas(640, 360);
      full.getContext('2d').drawImage(canvas, 0, 0, 640, 360);
      window.pictures.push(full.convertToBlob().then(async (b) => btoa(Array.from(new Uint8Array(await b.arrayBuffer()), (x) => String.fromCharCode(x)).join(''))));
    }
    if (window.voyage.flyingThere() || window.log.length < 10) requestAnimationFrame(tick); else window.done = true;
  };
  requestAnimationFrame(tick);
});
await page.keyboard.press('KeyF');
await page.waitForFunction(() => window.done, null, { timeout: 45000 });
const log = await page.evaluate(() => window.log);
const pictures = await page.evaluate(() => Promise.all(window.pictures));
await browser.close();
await server.close();

let pops = 0;
for (let i = 4; i < log.length - 3; i++) {
  const near = [-3, -2, -1, 1, 2, 3].map((d) => log[i + d].change).sort((a, b) => a - b);
  // Camera speed varies with frame time, so compare change per millisecond.
  const usual = near[3] * Math.max(1, log[i].ms / 16.7);
  if (log[i].change > 2.5 * usual + 1) { pops++; console.log(`  pop at frame ${i}, distance ${log[i].distance.toFixed(0)}: change ${log[i].change.toFixed(2)}, usual ${usual.toFixed(2)}`); }
}
console.log(`${width}x${height}: ${log.length} frames, worst ${Math.max(...log.slice(3).map((f) => f.ms)).toFixed(1)} ms, ${pops} pops, slow frames (over 25 ms): ${log.slice(3).filter((f) => f.ms > 25).length}`);
mkdirSync('captures/journey', { recursive: true });
const files = pictures.map((p, i) => { const f = `captures/journey/${String(i).padStart(2, '0')}.png`; writeFileSync(f, Buffer.from(p, 'base64')); return f; });
execFileSync('magick', ['montage', ...files, '-tile', '3x', '-geometry', '640x360+3+3', 'PNG24:captures/journey.png']);
