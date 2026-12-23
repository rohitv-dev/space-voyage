// Plays the real game: flying, looking, taking back control, quality switching and window resizing.
import { fail, folder, withGame } from './browser.mjs';

const out = folder('play');
const expect = (what, ok, detail = '') => { if (ok) console.log(`ok ${what} ${detail}`); else fail(`${what} ${detail}`); };

await withGame(async (open) => {
  const page = await open('shot=tilted');
  const distance = () => page.evaluate(() => window.voyage.distance());
  const flying = () => page.evaluate(() => window.voyage.flyingThere());
  const quality = () => page.evaluate(() => window.voyage.quality());
  const hold = async (key, ms) => { await page.keyboard.down(key); await page.waitForTimeout(ms); await page.keyboard.up(key); };

  const start = await distance();
  await hold('KeyW', 1500);
  const near = await distance();
  expect('W flies closer', near < start - 1, `${start.toFixed(1)} to ${near.toFixed(1)}`);
  await page.waitForTimeout(1500); // coast to a stop
  const stopped = await distance();
  await hold('KeyS', 1500);
  expect('S flies back', await distance() > stopped + 1);

  await page.mouse.move(640, 360); await page.mouse.down(); await page.mouse.move(760, 330, { steps: 8 }); await page.mouse.up();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/looked-aside.png` });
  await page.mouse.move(760, 330); await page.mouse.down(); await page.mouse.move(640, 360, { steps: 8 }); await page.mouse.up();

  await page.keyboard.press('KeyF');
  await page.waitForTimeout(200);
  expect('F starts the automatic flight', await flying());
  await hold('KeyA', 100);
  expect('steering takes back control', !await flying());

  await page.keyboard.press('KeyM');
  expect('M opens the destinations', await page.locator('#destinations.open').isVisible());
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  expect('Enter flies to one, and closes the list', await flying() && !await page.locator('#destinations.open').count());
  await hold('KeyA', 100);
  const panel = page.locator('#overlay');
  const hidden = !await panel.isVisible();
  await page.keyboard.press('KeyP');
  expect('P shows the performance panel', hidden && await panel.isVisible());

  for (const name of ['high', 'medium', 'low']) {
    await page.keyboard.press('KeyG');
    await page.waitForTimeout(700);
    const { choice, width, height } = await quality();
    expect(`G picks ${name}`, choice === name, `${width}x${height}`);
    await page.screenshot({ path: `${out}/${name}.png` });
  }
  await page.keyboard.press('KeyG');
  await page.setViewportSize({ width: 1000, height: 900 });
  await page.waitForTimeout(800);
  const { choice, width, height } = await quality();
  expect('resizing follows the window', choice === 'auto' && Math.abs(width / height - 1000 / 900) < 0.01, `${width}x${height}`);
  await page.screenshot({ path: `${out}/resized.png` });
});
