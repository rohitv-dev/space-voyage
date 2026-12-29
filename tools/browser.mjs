// Shared by every tool: runs the game in the installed Chrome on the real graphics card.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

/**
 * Starts the game's server and a browser, runs the tool, then closes both. The tool gets open(query, size), which
 * returns a page once the game is ready. Any error, in the tool or in the game, makes the command fail. size may also
 * say failing: true, when the game is meant not to start, and before: what to do with the page before it loads.
 */
export async function withGame(tool) {
  // Moves to the next port when one is taken, so tools can run side by side.
  // Edits made meanwhile must not reload the game.
  const server = await createServer({ server: { port: 5180, strictPort: false, hmr: false, watch: null }, logLevel: 'error' });
  await server.listen();
  const browser = await chromium.launch({ channel: 'chrome' });
  const open = async (query = '', { width = 1920, height = 1080, failing = false, before } = {}) => {
    const page = await browser.newPage({ viewport: { width, height } });
    const report = (text) => { fail(`${query || 'game'}: ${text.slice(0, 1500)}`); };
    if (!failing) {
      page.on('console', (m) => { if (m.type() === 'error') report(m.text()); });
      page.on('pageerror', (e) => report(e.message));
    }
    // The tools time and picture every refresh, so the frame cap is off (ui/FrameChoice.ts).
    await page.addInitScript(() => localStorage.setItem('space-voyage-frame-rate', 'screen'));
    await before?.(page);
    await page.goto(`${server.resolvedUrls.local[0]}?${query}`);
    await page.waitForFunction(() => window.voyage || window.voyageError, null, { timeout: 30000 });
    if (failing) return page;
    const { error, gpu } = await page.evaluate(() => ({ error: window.voyageError, gpu: window.voyage?.gpuName }));
    if (error) throw new Error(error);
    if (/swiftshader|llvmpipe|basic render|software/i.test(gpu)) throw new Error(`Software renderer: ${gpu}`);
    return page;
  };
  try { await tool(open); } catch (error) { fail(String(error)); }
  await browser.close();
  await server.close();
}

/** Reports a problem and makes the command fail once it ends. */
export function fail(text) {
  console.error(`FAILED ${text}`);
  process.exitCode = 1;
}

/** Makes and returns a folder for pictures. */
export function folder(name) {
  mkdirSync(`captures/${name}`, { recursive: true });
  return `captures/${name}`;
}

/** Saves the canvas after a scripted run, which always ends at the same moment. */
export async function still(open, query, file, size) {
  const page = await open(`clean&frames=40&time=20&${query}`, size);
  await page.waitForFunction(() => window.voyage.finished(), null, { timeout: 40000 });
  await page.locator('canvas').screenshot({ path: file });
  await page.close();
}

/** Runs jobs three at a time. Never use it for timings, which overlapping work spoils. */
export async function together(jobs) {
  const queue = [...jobs];
  await Promise.all([0, 1, 2].map(async () => { for (let job; (job = queue.shift()); ) await job(); }));
}

/** Puts pictures in one sheet. Needs ImageMagick. */
export function sheet(files, columns, out) {
  execFileSync('magick', ['montage', ...files, '-tile', `${columns}x`, '-geometry', '640x360+3+3', out]);
}
