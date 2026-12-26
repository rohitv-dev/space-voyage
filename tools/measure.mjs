// Measures the time until the game is ready, then a view at rest: milliseconds and memory.
// Usage: node tools/measure.mjs start "shot=crab" ["beside=Andromeda&hole" ...]   "start" is the plain address.
// For each: ms until ready, ms of card time a frame (the overlay's passes added up, high on a lightly loaded card: judge
// budgets with sweep.mjs), the worst frame, megabytes of page memory, and how much more of the card's memory is in use
// than before the browser started (all programs count, so close others that use the card).
import { execFileSync } from 'node:child_process';
import { fail, withGame } from './browser.mjs';

const views = process.argv.slice(2);
if (!views.length) fail('Give "start" or page addresses');
const memory = () => Number(execFileSync('nvidia-smi', ['--query-gpu=memory.used', '--format=csv,noheader,nounits']));
const before = memory();

await withGame(async (open) => {
  await (await open('')).close(); // so that the server has prepared the packages
  // One at a time, since overlapping work spoils timings.
  for (const view of views) {
    const asked = Date.now();
    const page = await open(view === 'start' ? '' : view);
    const ready = Date.now() - asked;
    // The plain address is timed only while the panel is shown (main.ts).
    if (view === 'start') await page.keyboard.press('KeyP');
    await page.waitForTimeout(2500);
    await page.evaluate(() => {
      window.voyage.reset();
      window.log = [];
      let last = performance.now();
      const tick = (now) => { window.log.push(now - last); last = now; requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    });
    await page.waitForTimeout(2500);
    const { passes, heap, log } = await page.evaluate(() => ({
      passes: window.voyage.report().passes, heap: performance.memory?.usedJSHeapSize / 1e6, log: window.log.slice(5),
    }));
    const card = Object.values(passes).reduce((sum, ms) => sum + ms, 0);
    console.log(`${view}: ready ${ready} ms, card ${card.toFixed(1)} ms, worst ${Math.max(...log).toFixed(1)} ms, page ${heap.toFixed(0)} MB, card memory +${memory() - before} MB`);
    await page.close();
  }
});
