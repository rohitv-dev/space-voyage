import type { Stars } from './stars';
import { askable, TRIES, type Thread } from './worker';

const starsWorker = (): Thread => new Worker(new URL('./stars.worker.ts', import.meta.url), { type: 'module' });

/** Makes stars in a worker, so the game never stalls. Rejects once every try has failed. */
export async function loadStars(count: number, seed: number, spawn = starsWorker): Promise<Stars> {
  const worker = askable<Stars>(spawn);
  try {
    for (let tries = 1; ; tries++) {
      try { return await worker.ask({ count, seed }); } catch (error) { if (tries >= TRIES) throw error; }
    }
  } finally { worker.end(); }
}
