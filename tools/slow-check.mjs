// Slows the page down on purpose, to see automatic quality drop in the real game and then recover.
import { withGame } from './browser.mjs';

await withGame(async (open) => {
  const page = await open('shot=tilted');
  await page.evaluate(() => {
    window.delay = 30;
    const wait = () => { const end = performance.now() + window.delay; while (performance.now() < end); requestAnimationFrame(wait); };
    requestAnimationFrame(wait);
  });
  await page.waitForFunction(() => window.voyage.quality().level === 0, null, { timeout: 15000 });
  console.log('ok detail drops when slow');
  await page.evaluate(() => { window.delay = 0; });
  await page.waitForFunction(() => window.voyage.quality().level === 1, null, { timeout: 45000 });
  console.log('ok detail returns when fast again');
});
