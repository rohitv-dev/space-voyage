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
  expect('a movement key takes back control', !await flying());

  const soundButton = () => page.locator('#bar button[aria-keyshortcuts="V"]').getAttribute('aria-label');
  expect('sound is on at the start', await soundButton() === 'Mute');
  await page.keyboard.press('KeyV');
  await page.waitForTimeout(100);
  expect('V mutes', await soundButton() === 'Unmute');
  await page.locator('#bar button[aria-keyshortcuts="V"]').click();
  await page.waitForTimeout(100);
  expect('the button unmutes', await soundButton() === 'Mute');

  // Somewhere far, so that it cannot arrive while the view is being turned.
  const flyFar = () => page.evaluate(() => window.voyage.flyTo('Jupiter'));
  await flyFar();
  await page.mouse.move(640, 360); await page.mouse.down(); await page.mouse.move(820, 300, { steps: 8 }); await page.mouse.up();
  await page.waitForTimeout(200);
  expect('a drag looks around without stopping the flight', await flying());
  await page.keyboard.press('Escape');
  expect('Escape stops the flight', !await flying());
  await flyFar();
  await hold('KeyW', 100);
  expect('W takes over', !await flying());

  await page.keyboard.press('KeyM');
  expect('M opens the destinations', await page.locator('#destinations.open').isVisible());
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  expect('Enter flies to one, and closes the list', await flying() && !await page.locator('#destinations.open').count());
  await hold('KeyA', 100);

  const list = page.locator('#destinations.open'), box = page.locator('#destinations input'), results = page.locator('#destinations .results button:not(.jump, .warp)');
  const typed = async (text) => { await box.fill(''); await page.keyboard.type(text); };
  await page.keyboard.down('KeyW'); // still held, so it repeats, while the list opens
  await page.keyboard.press('KeyM');
  await page.keyboard.down('KeyW');
  await page.keyboard.up('KeyW');
  expect('nothing leaks into the box from opening', await box.inputValue() === '', `"${await box.inputValue()}"`);
  await typed('Saggitarius A*');
  expect('a misspelt name is found', (await results.first().innerText()).includes('Sagittarius A*'));
  await typed('mmm');
  expect('M is typed, and leaves the list open', await list.count() === 1 && await box.inputValue() === 'mmm');
  await typed('xqzvw');
  expect('a nonsense name shows a message', (await list.getByRole('status').innerText()).startsWith('Nothing found'));
  await page.keyboard.press('Escape');
  expect('Escape closes the list', await list.count() === 0);
  await page.getByRole('button', { name: 'Destinations', exact: true }).click();
  expect('the button opens the list', await list.count() === 1);
  await typed('jupitre');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  expect('Enter flies to the match, and closes the list', await flying() && await list.count() === 0);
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
  await page.close();

  // Beside a neutron star, and nowhere else, its field can be switched.
  const tilted = await open('shot=tilted');
  expect('no Field button far from a neutron star', !await tilted.getByRole('button', { name: 'Field', exact: true }).isVisible());
  await tilted.close();
  const magnetar = await open('shot=magnetar');
  const field = magnetar.getByRole('button', { name: 'Field', exact: true });
  expect('beside a neutron star the Field button shows, off', await field.isVisible() && await field.getAttribute('aria-pressed') === 'false');
  await magnetar.keyboard.press('KeyL');
  await magnetar.waitForTimeout(1500);
  expect('L switches the field on', await field.getAttribute('aria-pressed') === 'true');
  expect('the label says the lines are drawn', (await magnetar.locator('#label').innerText()).includes('drawn to show'));
  await magnetar.screenshot({ path: `${out}/field.png` });
  await field.click();
  await magnetar.waitForTimeout(200);
  expect('the button switches it off', await field.getAttribute('aria-pressed') === 'false');
  await magnetar.close();

  // A common small window: the black hole must be in the list without scrolling.
  const small = await open('shot=tilted', { width: 1280, height: 720 });
  await small.keyboard.press('KeyM');
  await small.waitForTimeout(400);
  const shown = await small.locator('#destinations .results').boundingBox();
  const row = await small.locator('#destinations .results button:not(.jump, .warp)', { hasText: 'Sagittarius A*' }).boundingBox();
  expect('at 720 px the list shows Sagittarius A* without scrolling', row.y >= shown.y && row.y + row.height <= shown.y + shown.height,
    `row ends at ${Math.round(row.y + row.height)}, list at ${Math.round(shown.y + shown.height)}`);
  await small.screenshot({ path: `${out}/list.png` });
  await small.close();

  // With no options in the address, as a player has it: jumping, and coming back after a refresh.
  const home = await open('');
  const ready = () => home.waitForFunction(() => window.voyage || window.voyageError, null, { timeout: 60000 });
  const place = () => home.evaluate(() => window.voyage.place());
  expect('a first visit asks where to go', await home.locator('#start').isVisible());
  const veiled = () => home.locator('#veil.on').count();
  const arrived = async () => {
    await home.waitForTimeout(600); // the fade, and the start of the jump
    await home.waitForFunction(() => !document.querySelector('#veil.on'), null, { timeout: 20000 });
    await home.waitForTimeout(600);
  };
  await home.keyboard.press('KeyM');
  await home.getByRole('button', { name: 'Jump to Saturn', exact: true }).click();
  expect('a jump fades to black', await veiled() === 1);
  await arrived();
  expect('a jump answers the first choice', !await home.locator('#start').isVisible());
  expect('Jump arrives at Saturn', (await place()).near === 'Saturn', (await place()).near);
  await home.screenshot({ path: `${out}/jumped-saturn.png` });
  await home.keyboard.press('KeyM');
  await home.keyboard.type('bootes');
  await home.keyboard.press('Shift+Enter');
  await arrived();
  const there = await place();
  expect('Shift+Enter jumps to the void', there.named === 'The Boötes Void', there.named);
  await home.screenshot({ path: `${out}/jumped-void.png` });
  await home.reload();
  await ready();
  await home.waitForTimeout(600);
  const back = await place();
  expect('a refresh comes back to the same place', back.named === there.named && Math.abs(back.fromEarth / there.fromEarth - 1) < 0.01,
    `${there.fromEarth.toPrecision(4)} to ${back.fromEarth.toPrecision(4)} m from Earth`);
  await home.keyboard.press('KeyV');
  await home.reload();
  await ready();
  await home.waitForTimeout(600);
  expect('a mute is remembered', await home.locator('#bar button[aria-keyshortcuts="V"]').getAttribute('aria-label') === 'Unmute');
  // Leaving the page saves it, so the broken data goes in as the next one starts.
  await home.addInitScript(() => sessionStorage.setItem('space-voyage-spot', '{"version":1,'));
  await home.reload();
  await ready();
  await home.waitForTimeout(600);
  expect('broken saved data starts above Earth', (await place()).near === 'Earth', (await place()).near);
  await home.close();

  // A parameter that is not the game's, as links add, still saves.
  const linked = await open('utm_source=x');
  await linked.waitForTimeout(2600);
  expect('an unknown parameter still saves', await linked.evaluate(() => !!sessionStorage.getItem('space-voyage-spot')));
  await linked.close();

  // Without the cell worker's file the game cannot start, and says so.
  const blocked = await open('', { failing: true, before: (page) => page.route(/cells\.worker\.ts\?.*worker_file/, (route) => route.abort()) });
  const said = await blocked.locator('#message').innerText();
  expect('a failed worker is explained', said === 'The stars could not be made. Refresh to try again.', said);
});
