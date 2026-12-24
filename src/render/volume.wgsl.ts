import { wgsl, wgslFn } from 'three/tsl';

/** A volume's trace leaves here how far away what it saw is, or -1. */
export const volumeDepth = wgsl('var<private> volumeDepth: f32;');

/** How far the picture at this ray moved since the last frame, in screens. A huge value marks "no history". */
export const volumeMotion = wgslFn(/* wgsl */ `
fn volumeMotion(eye: vec3f, ray: vec3f, screen: vec2f, oldEye: vec3f, right: vec3f, up: vec3f, forward: vec3f, scale: vec2f) -> vec4f {
  let way = select(ray, eye + ray * volumeDepth - oldEye, volumeDepth > 0.0);
  let z = dot(way, forward);
  if (z <= 1e-6) { return vec4f(9.0); }
  let spot = vec2f(dot(way, right), -dot(way, up)) / (z * scale) * 0.5 + 0.5;
  return vec4f(spot - screen, 0.0, 0.0);
}`, [volumeDepth]);

/** Turns the stored, compressed light back. Its alpha lets the layers behind show through. */
export const showVolume = wgslFn(/* wgsl */ `
fn showVolume(stored: vec4f, presence: f32) -> vec4f {
  let light = stored.rgb / max(1.0 - max(stored.r, max(stored.g, stored.b)), 0.01);
  return vec4f(light * presence, mix(1.0, stored.a, presence));
}`);
