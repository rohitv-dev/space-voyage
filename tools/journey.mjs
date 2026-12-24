// Flies the real game, each route twice: once only to time every frame, and once to check every frame for pops: changes
// much bigger than those just before and after. Reading frames back causes delays of its own, so one flight cannot do both.
// Saves contact sheets to captures/journey.
// Usage: node tools/journey.mjs [names] [width] [height]   Names are those of the flights below, joined by commas.
import { writeFileSync } from 'node:fs';
import { fail, folder, sheet, withGame } from './browser.mjs';

const [chosen, width = 1920, height = 1080] = process.argv.slice(2).map((x, i) => (i ? Number(x) : x));
const out = folder('journey');

/** Frames to pass over while the watching itself gets going. */
const WARM_UP = 10;

/** Runs in the page: logs how long each frame takes, and nothing else. */
function time() {
  window.log = [];
  let last = performance.now();
  const tick = (now) => {
    window.log.push({ ms: now - last, where: window.voyage.place() });
    last = now;
    if (!window.landed) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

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
    window.log.push({ at: now, ms: now - last, change: change / (w * h), light: light / (w * h), where: window.voyage.place() });
    last = now;
    if (now - window.pictured > window.every && window.pictures.length < 24) {
      window.pictured = now;
      window.pictures.push(createImageBitmap(canvas, { resizeWidth: 640, resizeHeight: 360 })); // saved after landing, since saving takes time
    }
    if (!window.landed) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/** Runs in the page: turns the kept pictures into files. */
async function savePictures() {
  const saved = [];
  for (const picture of await Promise.all(window.pictures ?? [])) {
    const canvas = new OffscreenCanvas(640, 360);
    canvas.getContext('2d').drawImage(picture, 0, 0);
    const bytes = new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer());
    saved.push(btoa(Array.from(bytes, (x) => String.fromCharCode(x)).join('')));
  }
  return saved;
}

const press = (page, keys, seconds) => (async () => {
  for (const key of keys) await page.keyboard.down(key);
  await page.waitForTimeout(seconds * 1000);
  for (const key of keys) await page.keyboard.up(key);
})();
const landed = (page, seconds) => page.waitForFunction(() => !window.voyage.flyingThere(), null, { timeout: seconds * 1000 });
/** Turns the camera slowly, as a player would: a real mouse reports a move at least once per frame, unlike one driven from here. */
const drag = async (page, dx, dy, steps) => {
  await page.mouse.move(960, 540); await page.mouse.down();
  await page.evaluate(([x, y, count]) => new Promise((done) => {
    const canvas = document.querySelector('canvas');
    let i = 0;
    const step = () => {
      const ease = Math.sin((Math.PI * (i + 0.5)) / count) ** 2 * 2; // starts and stops gently
      canvas.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, movementX: (x / count) * ease, movementY: (y / count) * ease }));
      ++i < count ? requestAnimationFrame(step) : done();
    };
    requestAnimationFrame(step);
  }), [dx, dy, steps]);
  await page.mouse.up();
};

/** Runs before the page loads: counts the cells asked for, of the stars of each galaxy but the Milky Way. */
function count() {
  window.asked = {};
  const post = Worker.prototype.postMessage;
  Worker.prototype.postMessage = function (message, ...more) {
    const { recipe, cells } = message?.question ?? message ?? {};
    if (recipe?.kind === 'stars' && recipe.key) window.asked[recipe.key] = (window.asked[recipe.key] ?? 0) + cells.length;
    return post.call(this, message, ...more);
  };
}

const flights = {
  /** Into the disc of Andromeda by hand until among its stars, to one of them, and away. */
  'andromeda-stars': { query: 'beside=Andromeda', fly: async (page) => {
    await drag(page, 70, 0, 30); // past the middle, into the disc
    await press(page, ['KeyW'], 5.4); // into the disc
    await page.waitForTimeout(5000); // the stars come into view
    await page.keyboard.press('KeyF');
    await landed(page, 60);
    await page.waitForTimeout(2000);
    console.log(`  at ${await page.evaluate(() => `${window.voyage.place().named}: ${document.querySelector('#label').textContent}`)}`);
    await press(page, ['ShiftLeft', 'KeyS'], 8);
  } },
  /** Past Andromeda at speed, which asks for none of its stars. */
  passing: { query: 'beside=Andromeda&distance=4&yaw=22', fly: async (page) => {
    await press(page, ['ShiftLeft', 'KeyW'], 12);
  } },
  /** To the black hole from a light-year away, by itself. */
  hole: { query: 'shot=speck', fly: async (page) => {
    await page.evaluate(() => window.voyage.flyTo('Sagittarius A*'));
    await landed(page, 40);
  } },
  /** The same, taken over by hand near the end, looking about. */
  steering: { query: 'shot=speck', fly: async (page) => {
    await page.evaluate(() => window.voyage.flyTo('Sagittarius A*'));
    await page.waitForFunction(() => window.voyage.distance() < 200, null, { timeout: 40000 });
    await page.keyboard.down('KeyW');
    await drag(page, 60, -20, 60);
    await drag(page, -60, 20, 60);
    await page.waitForFunction(() => window.voyage.distance() < 40, null, { timeout: 30000 });
    await page.keyboard.up('KeyW');
  } },
  /** Looking backwards on the way there, then letting the view come round by itself. Half a turn is 1,257 pixels. */
  looking: { query: 'shot=speck', fly: async (page) => {
    await page.evaluate(() => window.voyage.flyTo('Sagittarius A*'));
    await page.waitForTimeout(1000);
    await drag(page, 1257, 0, 120);
    await landed(page, 60);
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
  /** From the runaway's trail by hand towards its tip, to the black hole, and a third of the way round it. */
  runaway: { query: 'shot=runaway-afar&distance=1.5&elevation=51.6', most: 60, fly: async (page) => {
    await press(page, ['KeyW'], 4); // down to the trail
    await drag(page, -560, 180, 90); // towards the tip
    await press(page, ['ShiftLeft', 'KeyW'], 5);
    await page.evaluate(() => window.voyage.flyTo('RBH-1'));
    await landed(page, 40);
    // Sideways while turning back towards it goes round: 0.45 of a radian a second, and 400 pixels to a radian.
    await page.mouse.move(960, 540); await page.mouse.down();
    const round = press(page, ['KeyD'], 5);
    await page.evaluate(() => new Promise((done) => {
      const canvas = document.querySelector('canvas');
      const from = performance.now();
      let last = from;
      const step = (now) => {
        const ms = now - last;
        last = now;
        canvas.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, movementX: -0.18 * ms, movementY: 0 }));
        now - from < 4650 ? requestAnimationFrame(step) : done();
      };
      requestAnimationFrame(step);
    }));
    await page.mouse.up();
    await round;
    await page.waitForTimeout(1000);
  } },
  /** From Earth to the Whirlpool, on to its companion, and back. */
  pair: { query: '', most: 150, fly: async (page) => {
    for (const goal of ['Whirlpool Galaxy', 'NGC 5195', 'Whirlpool Galaxy']) {
      await page.evaluate((to) => window.voyage.flyTo(to), goal);
      await landed(page, 90);
      await page.waitForTimeout(1500);
    }
  } },
  /** From Earth to TRAPPIST-1, and on to the fourth of its planets. */
  trappist: { query: '', most: 80, fly: async (page) => {
    for (const goal of ['TRAPPIST-1', 'TRAPPIST-1 e']) {
      await page.evaluate((to) => window.voyage.flyTo(to), goal);
      await landed(page, 60);
      await page.waitForTimeout(1000);
    }
  } },
  /** From Earth to the Moon, and on to Mars, as they move. */
  planets: { query: '', most: 80, fly: async (page) => {
    for (const goal of ['The Moon', 'Mars']) {
      await page.evaluate((to) => window.voyage.flyTo(to), goal);
      await landed(page, 60);
      await page.waitForTimeout(1000);
    }
  } },
  /** From Earth to Daphnis, and slowly by hand along its gap. */
  daphnis: { query: '', most: 80, fly: async (page) => {
    await page.evaluate(() => window.voyage.flyTo('Daphnis'));
    await landed(page, 60);
    await page.waitForTimeout(1000);
    await press(page, ['KeyD'], 4);
    await press(page, ['KeyA'], 6);
  } },
  /** To the Sombrero from the other side of it, coming round to the side its photos show. */
  'sombrero-round': { query: 'beside=Sombrero%20Galaxy&distance=7&elevation=-25&round=-60', fly: async (page) => {
    await page.evaluate(() => window.voyage.flyTo('Sombrero Galaxy'));
    await landed(page, 60);
    await page.waitForTimeout(2000);
  } },
  /** From Earth to real stars and galaxies, by themselves. */
  ...Object.fromEntries([['sirius', 'Sirius'], ['betelgeuse', 'Betelgeuse'], ['andromeda', 'Andromeda Galaxy'], ['whirlpool', 'Whirlpool Galaxy'], ['sombrero', 'Sombrero Galaxy'], ['cena', 'Centaurus A'], ['quasar', '3C 273']]
    .map(([name, goal]) => [name, { query: '', fly: async (page) => {
      await page.evaluate((to) => window.voyage.flyTo(to), goal);
      await landed(page, 120);
    } }])),
};
const names = (chosen || Object.keys(flights).join(',')).split(',');

await withGame(async (open) => {
  for (const name of names) {
    const { query, fly, least = 0, most = Infinity } = flights[name];
    /** Flies once, with a watcher in the page. Returns its log and pictures. */
    const run = async (watcher, setting) => {
      const page = await open(query, { width, height, before: (p) => p.addInitScript(count) });
      await page.waitForTimeout(1000);
      await page.evaluate(watcher, setting);
      await fly(page);
      await page.evaluate(() => { window.landed = true; });
      const result = [await page.evaluate(() => window.log), await page.evaluate(savePictures)];
      console.log(`  star cells asked of other galaxies: ${await page.evaluate(() => JSON.stringify(window.asked))}`);
      await page.close();
      return result;
    };
    const [timed] = await run(time);
    const [log, pictures] = await run(watch, name === 'void' ? 4000 : name === 'andromeda-stars' ? 2000 : name === 'runaway' || name === 'daphnis' ? 1800 : name === 'trappist' || name === 'planets' ? 2500 : name === 'sombrero' || name === 'cena' ? 3200 : 1000);

    let pops = 0;
    for (let i = 4; i < log.length - 3; i++) {
      const near = [-3, -2, -1, 1, 2, 3].map((d) => log[i + d].change).sort((a, b) => a - b);
      // The camera moves further in a longer frame, so compare change per millisecond.
      const usual = near[3] * Math.max(1, log[i].ms / 16.7);
      if (log[i].change > 2.5 * usual + 1) { pops++; console.log(`  pop at frame ${i}, ${log[i].where.fromEarth.toExponential(1)} m from Earth: change ${log[i].change.toFixed(2)}, usual ${usual.toFixed(2)}`); }
    }
    // How much the whole picture's light changes within about a second, at most.
    let jump = 0, when = 0, early = 0;
    for (let i = 0; i < log.length; i++) {
      while (log[i].at - log[early].at > 1000) early++;
      const by = Math.abs(log[i].light - log[early].light);
      if (by > jump) { jump = by; when = i; }
    }
    console.log(`  light ${log.map((frame) => frame.light).filter((_, i) => i % 60 === 0).map((x) => x.toFixed(1)).join(' ')}`);
    console.log(`  largest jump of light in a second: ${jump.toFixed(2)}, at second ${((log[when].at - log[0].at) / 1000).toFixed(1)}`);
    const seconds = timed.reduce((sum, frame) => sum + frame.ms, 0) / 1000;
    if (seconds < least || seconds > most) fail(`${name} took ${seconds.toFixed(1)} s`);
    timed.forEach((frame, i) => { if (i > WARM_UP && frame.ms > 25) console.log(`  slow frame ${i} of ${timed.length}: ${frame.ms.toFixed(1)} ms, ${frame.where.fromEarth.toExponential(1)} m from Earth`); });
    const times = timed.slice(WARM_UP + 1).map((frame) => frame.ms), slow = times.filter((ms) => ms > 25).length;
    console.log(`${name}: ${seconds.toFixed(1)} s, ${timed.length} frames, ${pops} pops, worst ${Math.max(...times).toFixed(1)} ms, ${slow} over 25 ms`);
    if (log.length < 200 || timed.length < 200) fail(`${name} flight was not recorded`);
    if (pops || slow) fail(`${name} flight is not smooth`);
    const files = pictures.map((picture, i) => {
      const file = `${out}/${name}-${String(i).padStart(2, '0')}.png`;
      writeFileSync(file, Buffer.from(picture, 'base64'));
      return file;
    });
    sheet(files, 3, `PNG24:${out}/${name}.png`);
  }
});
