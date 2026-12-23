// Flies in from a light-year away and checks every frame for pops: changes much bigger than those just before and after.
// Does it twice, with the F key and by hand. Saves contact sheets to captures/journey.
// Usage: node tools/journey.mjs [width] [height]
import { writeFileSync } from 'node:fs';
import { fail, folder, sheet, withGame } from './browser.mjs';

const [width = 1920, height = 1080] = process.argv.slice(2).map(Number);
const out = folder('journey');

/** Runs in the page: logs how much each frame differs from the last, and keeps a picture now and then. */
function watch() {
  const [w, h] = [96, 54];
  const small = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
  const canvas = document.querySelector('canvas');
  window.log = [];
  window.pictures = [];
  let before, last = performance.now();
  const tick = (now) => {
    small.drawImage(canvas, 0, 0, w, h);
    const data = small.getImageData(0, 0, w, h).data;
    let change = 0, light = 0;
    for (let i = 0; i < data.length; i += 4) {
      light += data[i];
      if (before) change += Math.abs(data[i] - before[i]) + Math.abs(data[i + 2] - before[i + 2]);
    }
    before = data;
    window.log.push({ ms: now - last, change: change / (w * h), light: light / (w * h), distance: window.voyage.distance() });
    last = now;
    if (window.log.length % 55 === 1 && window.pictures.length < 18) {
      const full = new OffscreenCanvas(640, 360);
      full.getContext('2d').drawImage(canvas, 0, 0, 640, 360);
      window.pictures.push(full.convertToBlob().then(async (b) => btoa(Array.from(new Uint8Array(await b.arrayBuffer()), (x) => String.fromCharCode(x)).join(''))));
    }
    if (!window.landed) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

const flights = {
  automatic: async (page) => {
    await page.keyboard.press('KeyF');
    await page.waitForTimeout(200);
    await page.waitForFunction(() => !window.voyage.flyingThere(), null, { timeout: 40000 });
  },
  manual: async (page) => {
    await page.keyboard.down('ShiftLeft'); await page.keyboard.down('KeyW');
    await page.waitForFunction(() => window.voyage.distance() < 25, null, { timeout: 30000 });
    await page.keyboard.up('KeyW'); await page.keyboard.up('ShiftLeft');
  },
};

await withGame(async (open) => {
  for (const [name, fly] of Object.entries(flights)) {
    const page = await open('', { width, height });
    await page.waitForTimeout(1000);
    await page.evaluate(watch);
    await fly(page);
    await page.evaluate(() => { window.landed = true; });
    const log = await page.evaluate(() => window.log);
    const pictures = await page.evaluate(() => Promise.all(window.pictures));
    await page.close();

    let pops = 0;
    for (let i = 4; i < log.length - 3; i++) {
      const near = [-3, -2, -1, 1, 2, 3].map((d) => log[i + d].change).sort((a, b) => a - b);
      // The camera moves further in a longer frame, so compare change per millisecond.
      const usual = near[3] * Math.max(1, log[i].ms / 16.7);
      if (log[i].change > 2.5 * usual + 1) { pops++; console.log(`  pop at frame ${i}, distance ${log[i].distance.toFixed(0)}: change ${log[i].change.toFixed(2)}, usual ${usual.toFixed(2)}`); }
    }
    const times = log.slice(3).map((frame) => frame.ms), slow = times.filter((ms) => ms > 25).length;
    console.log(`${name}: ${log.length} frames, ${pops} pops, worst ${Math.max(...times).toFixed(1)} ms, ${slow} over 25 ms`);
    if (log.length < 200) fail(`${name} flight was not recorded`);
    if (pops || slow) fail(`${name} flight is not smooth`);
    const files = pictures.map((picture, i) => {
      const file = `${out}/${name}-${String(i).padStart(2, '0')}.png`;
      writeFileSync(file, Buffer.from(picture, 'base64'));
      return file;
    });
    sheet(files, 3, `PNG24:${out}/${name}.png`);
  }
});
