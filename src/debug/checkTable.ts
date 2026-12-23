import type { StorageTexture, WebGPURenderer } from 'three/webgpu';
import { buildTable } from '../physics/table';

/** Largest differences between the light-bending table on the graphics card and the exact one. */
export async function checkTable(renderer: WebGPURenderer, table: StorageTexture): Promise<{ angle: number; end: number; u: number }> {
  const backend = renderer.backend as unknown as {
    copyTextureToBuffer(t: unknown, x: number, y: number, w: number, h: number, face: number): Promise<Float32Array>;
  };
  const { width, height } = table;
  const gpu = await backend.copyTextureToBuffer(table, 0, 0, width, height, 0);
  const exact = buildTable(256);
  const worst = { angle: 0, end: 0, u: 0 };
  for (let i = 0; i < width * height; i++) {
    worst.angle = Math.max(worst.angle, Math.abs(gpu[i * 4] - exact.phi[i]));
    worst.end = Math.max(worst.end, Math.abs(gpu[i * 4 + 1] - exact.end[i]));
    worst.u = Math.max(worst.u, Math.abs(gpu[i * 4 + 2] - exact.u[i]));
  }
  return worst;
}
