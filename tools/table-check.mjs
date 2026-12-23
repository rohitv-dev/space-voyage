// Compares the light-bending table made by the graphics card with the exact one from src/physics.
import { fail, withGame } from './browser.mjs';

await withGame(async (open) => {
  const page = await open('clean');
  const worst = await page.evaluate(() => window.voyage.checkTable());
  console.log('largest differences:', JSON.stringify(worst));
  if (worst.angle > 0.01 || worst.end > 0.01 || worst.u > 0.002) fail('the table is not accurate enough');
});
