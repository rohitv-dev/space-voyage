import type { Stars } from './stars';

/** Makes stars in a worker, so the game never stalls. */
export function loadStars(count: number, seed: number): Promise<Stars> {
  const worker = new Worker(new URL('./stars.worker.ts', import.meta.url), { type: 'module' });
  return new Promise<Stars>((resolve, reject) => {
    worker.onmessage = ({ data }) => resolve(data);
    worker.onerror = (event) => reject(new Error(`Could not make the stars: ${event.message}`));
    worker.postMessage({ count, seed });
  }).finally(() => worker.terminate());
}
