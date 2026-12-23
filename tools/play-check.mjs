// Plays the real game: start-up test, the fly-to key, quality switching and window resizing.
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const server = await createServer({ server: { port: 5192, strictPort: true }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
page.on('console', (m) => { if (m.type() === 'error') console.log(m.text().slice(0, 500)); });
page.on('pageerror', (e) => console.log('ERROR', e.message));
const began = Date.now();
await page.goto('http://localhost:5192/');
await page.waitForFunction(() => window.voyage || window.voyageError);
console.log(`ready after ${((Date.now() - began) / 1000).toFixed(1)} s`, JSON.stringify(await page.evaluate(() => window.voyage.quality())));
await page.waitForTimeout(1200);
await page.evaluate(() => {
  window.frames = [];
  let last = performance.now();
  const tick = (now) => { window.frames.push([now - last, window.voyage.distance()]); last = now; requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
});
await page.keyboard.press('KeyF');
await page.waitForFunction(() => !window.voyage.flyingThere(), null, { timeout: 30000 });
const frames = (await page.evaluate(() => window.frames)).slice(1);
const slow = frames.filter(([ms]) => ms > 20);
console.log(`fly-to: ${(frames.reduce((s, [ms]) => s + ms, 0) / 1000).toFixed(1)} s, worst ${Math.max(...frames.map(([ms]) => ms)).toFixed(1)} ms, over 20 ms: ${slow.length}, ends at ${frames.at(-1)[1].toFixed(1)}`);
for (const [ms, d] of slow.slice(0, 6)) console.log(`  ${ms.toFixed(1)} ms at distance ${d.toFixed(0)}`);
await page.waitForTimeout(800);
await page.screenshot({ path: 'captures/play-arrived.png' });
console.log(await page.locator('#overlay').innerText());
for (const name of ['high', 'medium', 'low']) {
  await page.keyboard.press('KeyG');
  await page.waitForTimeout(900);
  console.log(name, JSON.stringify(await page.evaluate(() => window.voyage.quality())));
  await page.screenshot({ path: `captures/play-${name}.png` });
}
await page.keyboard.press('KeyG');
await page.setViewportSize({ width: 1000, height: 900 });
await page.waitForTimeout(1200);
console.log('resized', JSON.stringify(await page.evaluate(() => window.voyage.quality())));
await page.screenshot({ path: 'captures/play-resized.png' });
await browser.close();
await server.close();
