import type { WebGPURenderer } from 'three/webgpu';

/** Longest a test may take on a slow card, in ms, if nothing else is said. */
const LIMIT = 1500;

/** Milliseconds the card needs for one frame, measured without waiting for the display. */
export async function timeFrames(renderer: WebGPURenderer, drawFrame: (index: number) => void, limit = LIMIT): Promise<number> {
  const { queue } = (renderer.backend as unknown as { device: GPUDevice }).device;
  const begun = performance.now();
  let index = 0;
  const batch = async (count: number) => {
    const start = performance.now();
    for (let i = 0; i < count; i++) drawFrame(index++);
    await queue.onSubmittedWorkDone();
    return (performance.now() - start) / count;
  };
  // Early batches run slowly while the card raises its clock, so the best one counts.
  let best = Infinity;
  for (let i = 0; i < 6 && performance.now() - begun < limit; i++) best = Math.min(best, await batch(i ? 8 : 2));
  return best;
}
