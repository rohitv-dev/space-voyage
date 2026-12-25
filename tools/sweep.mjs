// Times the heaviest views on the real GPU, slowest first. Close other programs that use the graphics card.
// Usage: node tools/sweep.mjs [query] [distances] [elevations] [shots]
import { execFileSync } from 'node:child_process';
import { fail, withGame } from './browser.mjs';

const [query = '', distances = '2,4,8,13,18,25', elevations = '1,6,20', shots = 'tilted,lensed-stars,skimming,inside-disc,side-on,earth,earth&distance=1.15,moon&distance=1.03,moon-low,moon-low&ground=0,moon-low&ground=0.5,io-low,mercury-low,mercury-low&ground=0,mercury-low&ground=0.5,saturn&distance=2,sun&distance=4,milky-way-inside,milky-way,milky-way&distance=1,milky-way&distance=0.4,void,eta-carinae,eta-carinae-inside,red-rectangle,red-rectangle-inside,apep,apep-inside,glimpse,glimpse-inside,glimpse-hole,pds-70,pds-70-inside,wasp-12b,wasp-12b-planet,pillars,pillars-inside,perseus-a,perseus-a-inside'] = process.argv.slice(2);
const BUDGET = 12; // ms
// Each pass is repeated within a frame: a lightly loaded card lowers its clock and gives timings that are far too high.
const REPEAT = 4;
const split = (list) => list.split(',').filter(Boolean);
const ask = (field) => Number(execFileSync('nvidia-smi', [`--query-gpu=${field}`, '--format=csv,noheader,nounits']));

const busy = ask('utilization.gpu');
if (busy > 20) console.log(`WARNING: something else is using ${busy}% of the graphics card, so these timings are too high.`);
const views = [
  ...split(distances).flatMap((d) => split(elevations).map((e) => `shot=edge-on&fov=60&distance=${d}&elevation=${e}`)),
  ...split(shots).map((shot) => `shot=${shot}`),
];
const results = [];
await withGame(async (open) => {
  // One at a time, since overlapping work spoils timings.
  for (const view of views) {
    const page = await open(`${view}&repeat=${REPEAT}&${query}`);
    await page.waitForTimeout(500); // let the clock rise
    await page.evaluate(() => window.voyage.reset());
    // A sky that is drawn over several frames and then rests would never count enough: start over until it is done.
    await page.waitForFunction(() => {
      const { passes, samples } = window.voyage.report();
      if ('hole sky' in passes) window.voyage.reset();
      return samples >= 45;
    }, null, { timeout: 30000 });
    const { passes } = await page.evaluate(() => window.voyage.report());
    const each = Object.entries(passes).map(([name, ms]) => [name, ms / REPEAT]);
    results.push({ view, ms: each.reduce((sum, [, ms]) => sum + ms, 0), each, mhz: ask('clocks.gr') });
    await page.close();
  }
});
results.sort((a, b) => b.ms - a.ms);
for (const r of results.slice(0, 6)) console.log(`${r.ms.toFixed(2)} ms at ${r.mhz} MHz  ${r.view}  (${r.each.map(([name, ms]) => `${name} ${ms.toFixed(2)}`).join(', ')})`);
if (results[0]?.ms > BUDGET) fail(`the slowest view is over the ${BUDGET} ms budget`);
