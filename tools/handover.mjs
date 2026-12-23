// Shows the change from point to disc, magnified, at 1080p. Usage: node tools/handover.mjs out.png [distances]
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const [out, list = '6000,4000,3200,2600,2100,1700,1400,1200,1000'] = process.argv.slice(2);
mkdirSync('captures/handover', { recursive: true });
const server = await createServer({ server: { port: 5195, strictPort: true }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ channel: 'chrome' });
const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
const distances = list.split(','), queue = [...distances];
await Promise.all([0, 1, 2].map(async () => {
  for (let d; (d = queue.shift()); ) {
    const page = await context.newPage();
    page.on('console', (m) => { if (m.type() === 'error') console.log(m.text().slice(0, 600)); });
    await page.goto(`http://localhost:5195/?shot=speck&distance=${d}&clean&time=20&frames=40`);
    await page.waitForFunction(() => window.voyage?.finished(), null, { timeout: 20000 });
    await page.locator('canvas').screenshot({ path: `captures/handover/${d}.png` });
    await page.close();
  }
}));
await browser.close();
await server.close();
const tiles = distances.flatMap((d) => ['-label', d, `captures/handover/${d}.png`]);
execFileSync('magick', ['montage', ...tiles, '-crop', '160x90+880+495', '+repage', '-scale', '400%', '-tile', '3x', '-geometry', '+4+4', out]);
