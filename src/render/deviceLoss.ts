import type { WebGPURenderer } from 'three/webgpu';

/** Tells the game when the graphics card is gone, after Three.js has had its say: its handler stops all drawing. */
export function watchForLoss(renderer: Pick<WebGPURenderer, 'onDeviceLost'>, lost: () => void): void {
  const own = renderer.onDeviceLost;
  renderer.onDeviceLost = (info) => {
    own.call(renderer, info);
    lost();
  };
}
