import { WebGPURenderer } from 'three/webgpu';
import { PlayerError } from '../PlayerError';
import { watchForLoss } from './deviceLoss';

const REQUIRED: GPUFeatureName[] = ['float32-filterable'];
const OPTIONAL = ['core-features-and-limits', 'timestamp-query'] as GPUFeatureName[];

/**
 * Creates a renderer that can only ever use WebGPU. Three.js would silently switch to WebGL if it
 * had to find a device itself, so the device is created here and handed over. lost: the card stopped, at any time.
 */
export async function createRenderer(canvas: HTMLCanvasElement, lost: () => void): Promise<{ renderer: WebGPURenderer; gpuName: string }> {
  if (!navigator.gpu) throw new PlayerError('This browser does not support WebGPU. Try a current version of Chrome or Edge.');
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new PlayerError('No WebGPU graphics card was found. Updating your graphics driver may help.');
  const missing = REQUIRED.filter((name) => !adapter.features.has(name));
  if (missing.length) throw new PlayerError(`Your graphics card lacks a feature this game needs: ${missing.join(', ')}.`);

  const device = await adapter.requestDevice({
    requiredFeatures: [...REQUIRED, ...OPTIONAL.filter((name) => adapter.features.has(name))],
  });
  // No depth: nothing uses it, and compiling ahead would else expect it, so that the first draw built every shader again.
  const renderer = new WebGPURenderer({ canvas, device, antialias: false, depth: false });
  watchForLoss(renderer, () => { void renderer.setAnimationLoop(null); lost(); });
  await renderer.init();
  if (!(renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend) throw new PlayerError('WebGPU could not be started.');
  const { vendor, architecture, description } = adapter.info;
  return { renderer, gpuName: [vendor, architecture, description].filter(Boolean).join(' ') };
}
