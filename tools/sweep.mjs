// Times black hole views on the real GPU, slowest first.
// Usage: node tools/sweep.mjs [query] [distances] [elevations] [repeat]
// The pass is repeated within each frame: a lightly loaded card lowers its clock and gives
// timings that are far too high. Views run one at a time, since overlapping work spoils timings.
import { execFileSync } from 'node:child_process';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const [query = '', distances = '2,4,8,13,18,25', elevations = '1,6,20', repeat = '4'] = process.argv.slice(2);
const clock = () => Number(execFileSync('nvidia-smi', ['--query-gpu=clocks.gr', '--format=csv,noheader,nounits']));
const server = await createServer({ server: { port: 5198, strictPort: true }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const results = [];
for (const distance of distances.split(',')) for (const elevation of elevations.split(',')) {
  await page.goto(`http://localhost:5198/?width=1920&height=1080&shot=edge-on&fov=60&distance=${distance}&elevation=${elevation}&repeat=${repeat}&${query}`);
  await page.waitForFunction(() => window.voyage || window.voyageError, null, { timeout: 15000 });
  await page.waitForTimeout(500); // let the clock rise
  await page.evaluate(() => window.voyage.reset());
  await page.waitForFunction(() => window.voyage.report().samples >= 45, null, { timeout: 15000 });
  const passes = await page.evaluate(() => window.voyage.report().passes);
  const each = Object.entries(passes).map(([name, ms]) => [name, ms / Number(repeat)]);
  results.push({ distance, elevation, ms: each.reduce((sum, [, ms]) => sum + ms, 0), each, mhz: clock() });
}
results.sort((a, b) => b.ms - a.ms);
console.log(`${query || 'defaults'} (repeat ${repeat})`);
for (const r of results.slice(0, 5)) console.log(`  ${r.ms.toFixed(2)} ms at ${r.mhz} MHz, distance ${r.distance}, elevation ${r.elevation} (${r.each.map(([name, ms]) => `${name} ${ms.toFixed(2)}`).join(', ')})`);
await browser.close();
await server.close();
