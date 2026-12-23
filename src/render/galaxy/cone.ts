import { wgslFn } from 'three/tsl';
import { length, sub, type Vec3 } from '../../space/vec3';

/**
 * The directions a solid disc keeps the past of: nearer to the axis than the radius, in radians. A radius of 0 is none.
 * Pixels there hold old pictures, so ground coming out of the cone must count its past for little, as ground coming
 * over the edge of the screen does.
 */
export interface Cone { readonly axis: Vec3; readonly radius: number }

// By the chord, as acos is coarse for small angles in 32 bits.
const angle = (a: Vec3, b: Vec3) => 2 * Math.asin(Math.min(1, length(sub(a, b)) / 2));

/**
 * For one direction, now and a frame ago. -1 if it is hidden now. Otherwise the share of this frame to take: 1 if it was
 * hidden, and then 1 / (1 + age), where age is in frames since the edge passed, judged by how fast it is moving.
 */
export function coneFreshness(ray: Vec3, now: Cone, before: Cone): number {
  const beyond = angle(ray, now.axis) - now.radius, was = angle(ray, before.axis) - before.radius;
  if (now.radius > 0 && beyond < 0) return -1;
  if (before.radius > 0 && was < 0) return 1;
  const moved = beyond - was;
  return now.radius > 0 && before.radius > 0 && moved > 0 ? moved / (moved + beyond) : 0;
}

/** The same for the shader, where a cone is its axis and its radius: change both together. */
export const coneFreshnessNode = wgslFn(/* wgsl */ `
fn coneFreshness(ray: vec3f, now: vec4f, before: vec4f) -> f32 {
  let beyond = 2.0 * asin(min(1.0, 0.5 * length(ray - now.xyz))) - now.w;
  let was = 2.0 * asin(min(1.0, 0.5 * length(ray - before.xyz))) - before.w;
  if (now.w > 0.0 && beyond < 0.0) { return -1.0; }
  if (before.w > 0.0 && was < 0.0) { return 1.0; }
  let moved = beyond - was;
  if (now.w > 0.0 && before.w > 0.0 && moved > 0.0) { return moved / (moved + beyond); }
  return 0.0;
}`);
