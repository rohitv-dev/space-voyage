// Drags the camera in the real game and looks at every frame for areas that go black for a moment.
// Usage: node tools/flicker-check.mjs [query ...]   Saves the worst frames to captures/flicker.
import { writeFileSync } from 'node:fs';
import { fail, folder, withGame } from './browser.mjs';

const views = process.argv.length > 2 ? process.argv.slice(2) : ['shot=edge-on', 'shot=tilted', 'shot=skimming', 'shot=inside-disc', 'shot=earth', 'shot=milky-way-inside', 'shot=milky-way'];
const out = folder('flicker');
await withGame(async (open) => { for (const [v, view] of views.entries()) {
  const page = await open(view, { width: 1280, height: 720 });
  await page.waitForTimeout(700);
  await page.evaluate(() => {
    const [w, h] = [64, 36];
    const small = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
    const canvas = document.querySelector('canvas');
    const kept = [];
    window.found = [];
    window.seen = window.most = 0;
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
        window.most = Math.max(window.most, count);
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
  if (found.length || exposure.some(Number.isNaN)) fail(`${view} has dark flashes or invalid light`);
  console.log(view.padEnd(34), `${seen} frames, ${found.length} blanked, largest change ${most} of 2304 cells`, found.slice(0, 6).map((f) => `${f.frame}:${f.count}`).join(' '), `exposure ${exposure.map((x) => x.toFixed(3)).join(' ')}`);
  found.forEach((f, i) => { if (f.png) writeFileSync(`${out}/${v}-${i}.png`, Buffer.from(f.png, 'base64')); });
  await page.screenshot({ path: `${out}/${v}-end.png` });
  await page.close();
} });
