// Captures views at an exact moment, so pictures can be compared between versions.
// Usage: node tools/still.mjs folder name="query" ...   Pictures go to captures/folder/name.png at 1080p.
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const [folder, ...views] = process.argv.slice(2);
mkdirSync(`captures/${folder}`, { recursive: true });
const server = await createServer({ server: { port: 5188, strictPort: true }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ channel: 'chrome' });
const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
for (const view of views) {
  const [, name, query] = view.match(/^([^=]+)=(.*)$/);
  const page = await context.newPage();
  page.on('console', (m) => { if (m.type() === 'error') console.log(name, m.text().slice(0, 600)); });
  await page.goto(`http://localhost:5188/?clean&frames=40&time=20&${query}`);
  await page.waitForFunction(() => window.voyageError || window.voyage?.finished(), null, { timeout: 25000 });
  await page.locator('canvas').screenshot({ path: `captures/${folder}/${name}.png` });
  await page.close();
}
await browser.close();
await server.close();
