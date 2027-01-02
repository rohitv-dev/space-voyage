/**
 * Has Three.js write every shader of the game without a graphics card: the real Scene is built and drawn once
 * into a device that does nothing but keep the code. Loaded by shader-check.mjs.
 */
import { WebGPURenderer } from 'three/webgpu';
import { Scene } from '../src/render/Scene';
import { TO_CENTRE } from '../src/world/directions';

export interface Shader {
  /** What was being drawn when it was built. */
  readonly step: string;
  /** Three's own name for it: the stage, then the name of the material if it has one. */
  readonly stage: string;
  readonly code: string;
}

/** Stands in for any part of the graphics card: every member is another such part, and every call returns one. */
function stub(members: Record<PropertyKey, unknown> = {}): any {
  return new Proxy(function () {} as any, {
    get(_, key) {
      if (key in members) return members[key as string];
      // Not a promise, and nothing to turn into a number or text.
      if (key === 'then' || typeof key === 'symbol') return undefined;
      return (members[key] = stub());
    },
    set(_, key, value) { members[key as string] = value; return true; },
    apply: () => stub(),
  });
}

/** filtered: whether the card has 'float32-filterable'. */
export async function captureShaders(filtered = true): Promise<Shader[]> {
  const shaders: Shader[] = [];
  let step = 'start';

  // The flags of WebGPU, which only browsers define. Any distinct bits will do.
  const flags = new Proxy({}, { get: () => 1 });
  for (const name of ['GPUShaderStage', 'GPUBufferUsage', 'GPUTextureUsage', 'GPUMapMode', 'GPUColorWrite']) {
    (globalThis as any)[name] ??= flags;
  }
  (globalThis as any).GPURenderBundleEncoder ??= class {};
  // Three draws nothing in a loop here, but a slow build pauses for "the next frame" now and then.
  (globalThis as any).self ??= { requestAnimationFrame: () => 0, cancelAnimationFrame: () => {} };
  (globalThis as any).requestAnimationFrame ??= (next: () => void) => setTimeout(next);
  Object.defineProperty(navigator, 'gpu', { configurable: true, value: { getPreferredCanvasFormat: () => 'bgra8unorm' } });

  const device = stub({
    // What device.ts asks a real card for: Three writes other code for a card without them.
    features: new Set(['core-features-and-limits', 'timestamp-query', ...(filtered ? ['float32-filterable'] : [])]),
    limits: { maxStorageBuffersPerShaderStage: 8, maxTextureDimension2D: 8192, minUniformBufferOffsetAlignment: 256 },
    lost: new Promise(() => {}),
    createShaderModule: ({ label, code }: { label: string; code: string }) => {
      shaders.push({ step, stage: label, code });
      return stub();
    },
    createRenderPipelineAsync: async () => stub(),
    createComputePipelineAsync: async () => stub(),
    popErrorScope: async () => null,
  });
  const canvas = { width: 1280, height: 720, style: {}, setAttribute() {}, addEventListener() {}, getContext: () => stub() };
  const renderer = new WebGPURenderer({ canvas: canvas as unknown as HTMLCanvasElement, device, antialias: false });
  await renderer.init();

  // A few empty cells and stars: the code does not depend on what is in them.
  const stream = () => ({
    count: 1, capacity: 8, data: new Float32Array(64), cells: new Float32Array(8), changed: [], showing: true, objectAt: () => -1,
  });
  const space = {
    stars: stream(), galaxies: stream(), realStars: { blocks: stream() }, realGalaxies: { blocks: stream() },
    starsAt: TO_CENTRE, starsInReach: true, realStarsAt: TO_CENTRE, starsMoved: [0, 0, 0], realStarsMoved: [0, 0, 0], galaxiesMoved: [0, 0, 0],
  };
  const stars = { origin: 'imagined', count: 4, data: new Float32Array(16) };

  step = 'light table';
  const scene = new Scene(renderer, space as any, stars as any);
  scene.resize(1280, 720, 1, 1);
  const { finish } = scene, layers = (scene as any).layers as import('../src/render/Layer').Layer[];
  for (const layer of layers) {
    step = layer.constructor.name;
    await layer.prepare(finish.target);
    // Drawing too, in case a shader is only built then.
    renderer.setRenderTarget(finish.target);
    layer.draw(finish.target, (_, run) => run());
  }
  step = 'Finish';
  await finish.prepare();
  renderer.setRenderTarget(null);
  finish.measure(1 / 60);
  finish.draw();
  finish.warp({ picture: 1, inner: 0.5, outer: 2, edge: 0.1, tunnel: 1, open: 0.5, length: 1, travel: 1, swell: 0.5, bulge: 0.3, ring: 0.5, ripple: 0.02, fringe: 0.5 });
  finish.draw();
  renderer.dispose();
  return shaders;
}
