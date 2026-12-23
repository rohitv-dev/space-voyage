// Flies with real key presses and a mouse drag, to check that the controls work in the browser.
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const server = await createServer({ server: { port: 5196, strictPort: true }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('ERROR', e.message));
await page.goto('http://localhost:5196/?shot=tilted');
await page.waitForFunction(() => window.voyage || window.voyageError);
const distance = () => page.evaluate(() => window.voyage.distance());
console.log('start', (await distance()).toFixed(2));
await page.keyboard.down('KeyW'); await page.waitForTimeout(3000); await page.keyboard.up('KeyW');
console.log('after W', (await distance()).toFixed(2));
await page.mouse.move(640, 360); await page.mouse.down(); await page.mouse.move(760, 330, { steps: 8 }); await page.mouse.up();
await page.waitForTimeout(700);
await page.screenshot({ path: 'captures/fly.png' });
await page.keyboard.down('KeyS'); await page.waitForTimeout(1500); await page.keyboard.up('KeyS');
console.log('after S', (await distance()).toFixed(2));
await page.mouse.move(640, 360);
await page.evaluate(() => window.voyage.reset());
await page.keyboard.down('KeyW'); await page.keyboard.down('KeyD'); await page.waitForTimeout(1500);
await page.screenshot({ path: 'captures/fly-moving.png' });
await page.keyboard.up('KeyW'); await page.keyboard.up('KeyD');
console.log(await page.locator('#overlay').innerText());
await browser.close();
await server.close();
