import { WebGPURenderer } from 'three/webgpu';

/** Thrown when the game cannot run here. The message is shown to the player. */
export class UnsupportedError extends Error {}

const REQUIRED: GPUFeatureName[] = ['float32-filterable'];
const OPTIONAL = ['core-features-and-limits', 'timestamp-query'] as GPUFeatureName[];

/**
 * Creates a renderer that can only ever use WebGPU. Three.js would silently switch to WebGL if it
 * had to find a device itself, so the device is created here and handed over.
 */
export async function createRenderer(canvas: HTMLCanvasElement): Promise<{ renderer: WebGPURenderer; gpuName: string }> {
  if (!navigator.gpu) throw new UnsupportedError('This browser does not support WebGPU. Try a current version of Chrome or Edge.');
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new UnsupportedError('No WebGPU graphics card was found. Updating your graphics driver may help.');
  const missing = REQUIRED.filter((name) => !adapter.features.has(name));
  if (missing.length) throw new UnsupportedError(`Your graphics card lacks a feature this game needs: ${missing.join(', ')}.`);

  const device = await adapter.requestDevice({
    requiredFeatures: [...REQUIRED, ...OPTIONAL.filter((name) => adapter.features.has(name))],
  });
  const renderer = new WebGPURenderer({ canvas, device, antialias: false });
  await renderer.init();
  if (!(renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend) throw new UnsupportedError('WebGPU could not be started.');
  const { vendor, architecture, description } = adapter.info;
  return { renderer, gpuName: [vendor, architecture, description].filter(Boolean).join(' ') };
}
