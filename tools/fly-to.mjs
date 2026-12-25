// Times flights from the start of the game to places by their names, as the list of destinations has them.
// Usage: node tools/fly-to.mjs "Cygnus X-1" ["PSR J0437-4715" ...]
// Prints each flight's length, its worst frame and how many took over 25 ms, and fails if any did or it never landed.
// For pops and set routes use journey.mjs.
import { fail, withGame } from './browser.mjs';

const names = process.argv.slice(2);
if (!names.length) fail('Name at least one place');
await withGame(async (open) => {
  // One at a time, since overlapping work spoils timings.
  for (const name of names) {
    const page = await open('');
    await page.waitForTimeout(1500);
    await page.evaluate(() => {
      window.log = [];
      let last = performance.now();
      const tick = (now) => { window.log.push(now - last); last = now; requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    });
    await page.waitForTimeout(300);
    await page.evaluate((to) => { window.voyage.flyTo(to); }, name);
    const started = Date.now();
    const flying = () => page.evaluate(() => window.voyage.flyingThere());
    await page.waitForTimeout(300);
    while (await flying() && Date.now() - started < 90000) await page.waitForTimeout(400);
    const seconds = (Date.now() - started) / 1000;
    // The first frames are the watching getting under way.
    const times = (await page.evaluate(() => window.log)).slice(10), slow = times.filter((ms) => ms > 25).length;
    console.log(`${name}: ${seconds.toFixed(1)} s, worst ${Math.max(...times).toFixed(1)} ms, ${slow} over 25 ms`);
    if (await flying()) fail(`${name} was not reached`);
    if (slow) fail(`${name} flight is not smooth`);
    await page.close();
  }
});
