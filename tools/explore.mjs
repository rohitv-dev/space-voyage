// Quickly renders many small views into one sheet, to choose camera positions.
// Usage: node tools/explore.mjs out.jpg "distance=2&elevation=20" "distance=3&elevation=5" ...
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const [out, ...views] = process.argv.slice(2);
mkdirSync('captures/explore', { recursive: true });
const server = await createServer({ server: { port: 5197, strictPort: true }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ channel: 'chrome' });
const context = await browser.newContext({ viewport: { width: 800, height: 450 } });
const names = [];
const queue = views.map((view, i) => [view, i]);
await Promise.all([0, 1, 2].map(async () => {
  const page = await context.newPage();
  page.on('console', (m) => { if (m.type() === 'error') console.log(m.text().slice(0, 800)); });
  for (let next; (next = queue.shift()); ) {
    const [view, i] = next;
    await page.goto(`http://localhost:5197/?width=800&height=450&scale=1&clean&${view.includes('time=') ? '' : 'time=20&'}${view.includes('shot=') ? '' : 'shot=skimming&'}${view}`);
    await page.waitForFunction(() => window.voyage || window.voyageError);
    await page.waitForTimeout(250);
    names[i] = `captures/explore/${i}.png`;
    await page.locator('canvas').screenshot({ path: names[i] });
  }
}));
await browser.close();
await server.close();
const labelled = names.flatMap((name, i) => ['-label', views[i].replaceAll('&', ' '), name]);
execFileSync('magick', ['montage', ...labelled, '-tile', '3x', '-geometry', '640x360+4+4', out]);
