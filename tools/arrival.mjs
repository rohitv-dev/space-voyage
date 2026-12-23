// Flies in from one light-year with real key presses, saving pictures and every frame's duration.
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const server = await createServer({ server: { port: 5194, strictPort: true }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
page.on('console', (m) => { if (m.type() === 'error') console.log(m.text().slice(0, 400)); });
await page.goto('http://localhost:5194/');
await page.waitForFunction(() => window.voyage || window.voyageError);
await page.waitForTimeout(1500);
await page.evaluate(() => {
  window.frames = [];
  let last = performance.now();
  const tick = (now) => { window.frames.push([now - last, window.voyage.distance()]); last = now; requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
});
await page.keyboard.down('ShiftLeft'); await page.keyboard.down('KeyW');
await page.waitForFunction(() => window.voyage.distance() < 25, null, { timeout: 30000 });
await page.keyboard.up('KeyW'); await page.keyboard.up('ShiftLeft');
const frames = (await page.evaluate(() => window.frames)).slice(1);
const slow = frames.filter(([ms]) => ms > 20);
console.log(`${frames.length} frames in ${(frames.reduce((s, [ms]) => s + ms, 0) / 1000).toFixed(1)} s, worst ${Math.max(...frames.map(([ms]) => ms)).toFixed(1)} ms, over 20 ms: ${slow.length}`);
for (const [ms, d] of slow.slice(0, 8)) console.log(`  ${ms.toFixed(1)} ms at distance ${d.toFixed(0)}`);
await page.waitForTimeout(700);
await page.screenshot({ path: 'captures/arrival.png' });
await browser.close();
await server.close();
