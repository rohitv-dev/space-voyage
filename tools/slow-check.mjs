// Slows the page down on purpose, to see automatic quality drop in the real game and then recover.
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const server = await createServer({ server: { port: 5191, strictPort: true }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
page.on('console', (m) => { if (m.type() === 'error') console.log(m.text().slice(0, 500)); });
await page.goto('http://localhost:5191/?shot=tilted');
await page.waitForFunction(() => window.voyage || window.voyageError);
const level = () => page.evaluate(() => window.voyage.quality().level);
await page.evaluate(() => {
  window.delay = 30;
  const wait = () => { const end = performance.now() + window.delay; while (performance.now() < end); requestAnimationFrame(wait); };
  requestAnimationFrame(wait);
});
await page.waitForFunction(() => window.voyage.quality().level === 0, null, { timeout: 15000 });
await page.waitForTimeout(500);
console.log('slowed: detail', await level());
await page.screenshot({ path: 'captures/slow-least.png' });
await page.evaluate(() => { window.delay = 0; });
await page.waitForFunction(() => window.voyage.quality().level === 1, null, { timeout: 45000 });
console.log('fast again: detail', await level());
await page.screenshot({ path: 'captures/slow-recovered.png' });
await browser.close();
await server.close();
