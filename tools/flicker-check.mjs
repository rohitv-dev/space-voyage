// Drags the camera in the real game and looks at every frame for areas that go black for a moment.
// Usage: node tools/flicker-check.mjs [query ...]   Saves the worst frames to captures/flicker.
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const views = process.argv.length > 2 ? process.argv.slice(2) : ['shot=edge-on', 'shot=tilted', 'shot=skimming', 'shot=inside-disc'];
mkdirSync('captures/flicker', { recursive: true });
const server = await createServer({ server: { port: 5190, strictPort: true }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ channel: 'chrome' });
let bad = 0;
for (const [v, view] of views.entries()) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('console', (m) => { if (m.type() === 'error') console.log(m.text().slice(0, 500)); });
  await page.goto(`http://localhost:5190/?${view}`);
  await page.waitForFunction(() => window.voyage || window.voyageError);
  await page.waitForTimeout(700);
  await page.evaluate(() => {
    const [w, h] = [64, 36];
    const small = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
    const canvas = document.querySelector('canvas');
    const kept = [];
    window.found = [];
    window.seen = 0;
    const tick = () => {
      small.drawImage(canvas, 0, 0, w, h);
      const data = small.getImageData(0, 0, w, h).data;
      const light = new Float32Array(w * h).map((_, i) => data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2]);
      kept.push({ light, picture: createImageBitmap(canvas) });
      window.seen++;
      if (kept.length > 3) kept.shift().picture.then((p) => p.close());
      if (kept.length === 3) {
        // One invalid pixel, spread by the glow, blanks a large area completely for a frame.
        // Stars and streaks passing by also darken spots, up to about 250 cells. A fault blanks about 1000.
        const [a, b, c] = kept;
        let count = 0;
        for (let i = 0; i < w * h; i++) if (b.light[i] === 0 && (a.light[i] > 3 || c.light[i] > 3)) count++;
        window.most = Math.max(window.most ?? 0, count);
        if (count > 400) {
          const entry = { frame: window.seen, count };
          window.found.push(entry);
          if (window.found.length <= 3) b.picture.then(async (p) => {
            const full = new OffscreenCanvas(canvas.width, canvas.height);
            full.getContext('2d').drawImage(p, 0, 0);
            const bytes = new Uint8Array(await (await full.convertToBlob()).arrayBuffer());
            entry.png = btoa(Array.from(bytes, (x) => String.fromCharCode(x)).join(''));
          }).catch(() => {});
        }
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.mouse.move(640, 360);
  await page.mouse.down();
  for (let i = 0; i < 260; i++) await page.mouse.move(640 + 230 * Math.sin(i / 16), 360 + 110 * Math.sin(i / 9));
  await page.mouse.up();
  await page.waitForTimeout(400);
  const { found, seen, exposure, most } = await page.evaluate(async () => ({ found: window.found, seen: window.seen, exposure: await window.voyage.exposure(), most: window.most }));
  bad += found.length + (exposure.some(Number.isNaN) ? 1 : 0);
  console.log(view.padEnd(34), `${seen} frames, ${found.length} blanked, largest change ${most} of 2304 cells`, found.slice(0, 6).map((f) => `${f.frame}:${f.count}`).join(' '), `exposure ${exposure.map((x) => x.toFixed(3)).join(' ')}`);
  found.forEach((f, i) => { if (f.png) writeFileSync(`captures/flicker/${v}-${i}.png`, Buffer.from(f.png, 'base64')); });
  await page.screenshot({ path: `captures/flicker/${v}-end.png` });
  await page.close();
}
await browser.close();
await server.close();
console.log(bad ? `FOUND ${bad} dark frames` : 'No dark flashes.');
