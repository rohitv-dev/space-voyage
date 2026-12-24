import { wgsl, wgslFn } from 'three/tsl';

/** Moves a ray's starting offset on each frame by the golden ratio, so that frames blended together cover the step. */
const overFrames = wgsl(/* wgsl */ `
fn overFrames(still: f32, frame: f32) -> f32 {
  // In a long session a large frame number would make the noise coarse. It repeats after 4181 frames, a Fibonacci
  // number, so that the sequence goes on almost where it was.
  return fract(still + (frame % 4181.0) * 0.61803399);
}`);

/** Low-discrepancy value that differs per pixel and frame, to turn step edges into fine noise. */
export const rayJitter = wgslFn(/* wgsl */ `
fn rayJitter(pixel: vec2f, frame: f32) -> f32 {
  let still = fract(52.9829189 * fract(dot(pixel, vec2f(0.06711056, 0.00583715))));
  return overFrames(still, frame);
}`, [overFrames]);

/** The same for a starting value read from a table, such as blueNoise.ts. */
export const tableJitter = wgslFn(/* wgsl */ `
fn tableJitter(still: f32, frame: f32) -> f32 {
  return overFrames(still, frame);
}`, [overFrames]);

function halton(index: number, base: number): number {
  let result = 0;
  for (let f = 1 / base, i = index; i > 0; i = Math.floor(i / base), f /= base) result += f * (i % base);
  return result;
}

const OFFSETS = 32;

/** How far to shift the samples of a frame, in pixels, so that many frames together cover every spot. */
export function haltonOffset(frame: number): [number, number] {
  const step = (frame % OFFSETS) + 1;
  return [halton(step, 2) - 0.5, halton(step, 3) - 0.5];
}
