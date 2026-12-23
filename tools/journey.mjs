// Flies the real game and checks every frame for pops: changes much bigger than those just before and after.
// Saves contact sheets to captures/journey.
// Usage: node tools/journey.mjs [names] [width] [height]   Names are those of the flights below, joined by commas.
import { writeFileSync } from 'node:fs';
import { fail, folder, sheet, withGame } from './browser.mjs';

const [chosen, width = 1920, height = 1080] = process.argv.slice(2).map((x, i) => (i ? Number(x) : x));
const out = folder('journey');

/** Runs in the page: logs how much each frame differs from the last, and keeps a picture now and then. */
function watch(every) {
  const [w, h] = [96, 54];
  const small = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
  const canvas = document.querySelector('canvas');
  window.log = [];
  window.pictures = [];
  window.pictured = 0;
  window.every = every;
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
    window.log.push({ ms: now - last, change: change / (w * h), light: light / (w * h), where: window.voyage.place() });
    last = now;
    if (now - window.pictured > window.every && window.pictures.length < 24) {
      window.pictured = now;
      const full = new OffscreenCanvas(640, 360);
      full.getContext('2d').drawImage(canvas, 0, 0, 640, 360);
      window.pictures.push(full.convertToBlob().then(async (b) => btoa(Array.from(new Uint8Array(await b.arrayBuffer()), (x) => String.fromCharCode(x)).join(''))));
    }
    if (!window.landed) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

const press = (page, keys, seconds) => (async () => {
  for (const key of keys) await page.keyboard.down(key);
  await page.waitForTimeout(seconds * 1000);
  for (const key of keys) await page.keyboard.up(key);
})();
const landed = (page, seconds) => page.waitForFunction(() => !window.voyage.flyingThere(), null, { timeout: seconds * 1000 });
/** Turns the camera slowly, as a player would. */
const drag = async (page, dx, dy, steps) => {
  await page.mouse.move(960, 540); await page.mouse.down();
  for (let i = 1; i <= steps; i++) { await page.mouse.move(960 + (dx * i) / steps, 540 + (dy * i) / steps); await page.waitForTimeout(16); }
  await page.mouse.up();
};

const flights = {
  /** To the black hole from a light-year away, by itself. */
  hole: { query: 'shot=speck', fly: async (page) => {
    await page.evaluate(() => window.voyage.flyTo('Sagittarius A*'));
    await landed(page, 40);
  } },
  /** The same by hand. */
  steering: { query: 'shot=speck', fly: async (page) => {
    await page.keyboard.down('ShiftLeft'); await page.keyboard.down('KeyW');
    await page.waitForFunction(() => window.voyage.distance() < 25, null, { timeout: 30000 });
    await page.keyboard.up('KeyW'); await page.keyboard.up('ShiftLeft');
  } },
  /** From Earth to the Boötes Void, unbroken. */
  void: { query: '', least: 80, most: 100, fly: async (page) => {
    await page.evaluate(() => window.voyage.flyTo('The Boötes Void'));
    await landed(page, 120);
  } },
  /** Around Earth by hand. */
  earth: { query: '', fly: async (page) => {
    await press(page, ['KeyD'], 4);
    await drag(page, -300, 40, 60);
    await press(page, ['KeyW', 'KeyD'], 3);
    await press(page, ['KeyS'], 4);
  } },
  /** Out through the disc of the Milky Way by hand. */
  disc: { query: 'shot=milky-way-inside', fly: async (page) => {
    await press(page, ['ShiftLeft', 'KeyW'], 16);
    await drag(page, 250, -60, 60);
    await press(page, ['KeyW'], 4);
  } },
  /** Out of the galaxy by hand, away from the void. */
  away: { query: 'shot=milky-way&distance=1.2&elevation=-35&yaw=180', fly: async (page) => {
    await press(page, ['ShiftLeft', 'KeyW'], 14);
    await drag(page, 300, 80, 60);
    await press(page, ['KeyW'], 5);
  } },
};
const names = (chosen || Object.keys(flights).join(',')).split(',');

await withGame(async (open) => {
  for (const name of names) {
    const { query, fly, least = 0, most = Infinity } = flights[name];
    const page = await open(query, { width, height });
    await page.waitForTimeout(1000);
    await page.evaluate(watch, name === 'void' ? 4000 : 1000);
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
      if (log[i].change > 2.5 * usual + 1) { pops++; console.log(`  pop at frame ${i}, ${log[i].where.fromEarth.toExponential(1)} m from Earth: change ${log[i].change.toFixed(2)}, usual ${usual.toFixed(2)}`); }
    }
    const seconds = log.reduce((sum, frame) => sum + frame.ms, 0) / 1000;
    if (seconds < least || seconds > most) fail(`${name} took ${seconds.toFixed(1)} s`);
    log.forEach((frame, i) => { if (i > 2 && frame.ms > 25) console.log(`  slow frame ${i} of ${log.length}: ${frame.ms.toFixed(1)} ms, ${frame.where.fromEarth.toExponential(1)} m from Earth`); });
    const times = log.slice(3).map((frame) => frame.ms), slow = times.filter((ms) => ms > 25).length;
    console.log(`${name}: ${seconds.toFixed(1)} s, ${log.length} frames, ${pops} pops, worst ${Math.max(...times).toFixed(1)} ms, ${slow} over 25 ms`);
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
