/**
 * The light table and the lens map are 32-bit floats read between their entries, and half floats would be too coarse
 * for them. Many phones cannot filter such floats (the WebGPU feature 'float32-filterable'), so there the shader blends
 * the four nearest entries itself. Other 32-bit tables are only ever loaded, which every card can do.
 */
import { DataTexture, LinearFilter, type Node } from 'three/webgpu';
import { sampler, texture, wgsl } from 'three/tsl';

const FILTERED = /* wgsl */ `
fn tableSample(table: texture_2d<f32>, s: sampler, uv: vec2f) -> vec4f { return textureSampleLevel(table, s, uv, 0.0); }`;

// As a sampler with linear filtering that clamps to the edges. s is not used.
const BLENDED = /* wgsl */ `
fn tableSample(table: texture_2d<f32>, s: sampler, uv: vec2f) -> vec4f {
  let last = vec2i(textureDimensions(table)) - 1;
  let at = uv * vec2f(last + 1) - 0.5;
  let share = at - floor(at);
  let low = clamp(vec2i(floor(at)), vec2i(0), last);
  let high = clamp(vec2i(floor(at)) + 1, vec2i(0), last);
  let near = mix(textureLoad(table, low, 0), textureLoad(table, vec2i(high.x, low.y), 0), share.x);
  let far = mix(textureLoad(table, vec2i(low.x, high.y), 0), textureLoad(table, high, 0), share.x);
  return mix(near, far, share.y);
}`;

/** Every shader that reads between the entries of such a table includes this, and does it with tableSample. */
export const tableSample = wgsl(FILTERED);

let filtered = true;
let standIn: Node | undefined;

/** Says what the card can do. To be called before any shader is built. */
export function useFloatFiltering(can: boolean): void {
  filtered = can;
  (tableSample as unknown as { code: string }).code = can ? FILTERED : BLENDED;
}

/**
 * The sampler to hand to a shader with such a table. Three.js makes none for a table that cannot be filtered, so there
 * another picture's stands in, which is never sampled with.
 */
export function tableSampler(table: Parameters<typeof sampler>[0]) {
  if (filtered) return sampler(table);
  if (!standIn) {
    const picture = new DataTexture(new Uint8Array(4), 1, 1);
    picture.minFilter = picture.magFilter = LinearFilter;
    picture.needsUpdate = true;
    standIn = texture(picture);
  }
  return sampler(standIn as Parameters<typeof sampler>[0]);
}
