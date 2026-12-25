import { wgslFn } from 'three/tsl';

/**
 * The share of this frame to take where a solid disc keeps the past, for one direction, now and a frame ago. A cone is
 * the directions nearer to its axis (xyz) than its radius (w), in radians. A radius of 0 is none. Pixels there hold old
 * pictures, so ground coming out of the cone must count its past for little, as ground coming over the edge of the
 * screen does. -1 if it is hidden now. Otherwise 1 if it was hidden, and then 1 / (1 + age), where age is in frames
 * since the edge passed, judged by how fast it is moving. Angles are by the chord, as acos is coarse for small ones in
 * 32 bits.
 */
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
