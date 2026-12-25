import { wgslFn } from 'three/tsl';

/**
 * The light of the stars too faint to draw, along one ray: a Plummer ball (density (1 + r²/a²)^-5/2) added up in closed
 * form, so it has no steps and no noise, from outside and from inside. centre: from the camera. size: a, in the same
 * unit. 1 for a whole line through the middle, a half from the middle outwards.
 */
export const clusterGlow = wgslFn(/* wgsl */ `
fn clusterGlow(ray: vec3f, centre: vec3f, size: f32) -> f32 {
  let along = dot(centre, ray);
  let off = centre - ray * along;
  let b2 = size * size + dot(off, off);
  // Where the camera is on the ray, from the point nearest the middle.
  let q = -along / sqrt(b2);
  let part = q * (3.0 + 2.0 * q * q) / ((1.0 + q * q) * sqrt(1.0 + q * q));
  let near = size * size / b2;
  // Never below 0, though rounding could say so.
  return max(2.0 - part, 0.0) * 0.25 * near * near;
}`);
