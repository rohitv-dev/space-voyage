// Compares the fast picture with a slow, converged one at the same moment of a scripted camera move.
// Usage: node tools/truth.mjs out.jpg "shot=tilted&move=orbit" ...   Prints the error (PSNR, higher is better).
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const [out, ...views] = process.argv.slice(2);
const dir = 'captures/truth';
mkdirSync(dir, { recursive: true });
const server = await createServer({ server: { port: 5198, strictPort: true }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ channel: 'chrome' });
const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const queue = views.flatMap((view, i) => [['fast', 'scale=0.5'], ['truth', 'scale=1&steps=96&truth']].map((kind) => [view, i, ...kind]));
await Promise.all([0, 1, 2].map(async () => {
  for (let next; (next = queue.shift()); ) {
    const [view, i, kind, extra] = next;
    // A fresh page each time: a used one can keep the previous picture.
    const page = await context.newPage();
    page.on('console', (m) => { if (m.type() === 'error') console.log(m.text().slice(0, 600)); });
    await page.goto(`http://localhost:5198/?width=1280&height=720&clean&${view}&${extra}&frames=60&time=20`);
    await page.waitForFunction(() => window.voyage?.finished(), null, { timeout: 40000 });
    await page.locator('canvas').screenshot({ path: `${dir}/${i}-${kind}.png` });
    await page.close();
  }
}));
await browser.close();
await server.close();
const rows = views.map((view, i) => {
  const [fast, truth] = ['fast', 'truth'].map((kind) => `${dir}/${i}-${kind}.png`);
  const result = spawnSync('magick', ['compare', '-metric', 'PSNR', fast, truth, 'null:']);
  console.log(view.padEnd(50), String(result.stderr).split(' ')[0]);
  const difference = `${dir}/${i}-diff.png`;
  execFileSync('magick', [fast, truth, '-compose', 'difference', '-composite', '-evaluate', 'multiply', '3', difference]);
  return ['-label', `${view} fast`, fast, '-label', 'truth', truth, '-label', 'difference x3', difference];
});
execFileSync('magick', ['montage', ...rows.flat(), '-tile', '3x', '-geometry', '640x360+4+4', out]);
