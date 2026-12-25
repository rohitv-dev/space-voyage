import { wgslFn } from 'three/tsl';

/**
 * Halves a picture with 13 overlapping samples, so small lights do not flicker as they move.
 * first: 1 for the full picture, where very bright pixels are held back so single stars do not pulse.
 */
export const shrink = wgslFn(/* wgsl */ `
fn shrink(source: texture_2d<f32>, s: sampler, pixel: vec2f, first: f32) -> vec4f {
  let size = vec2f(textureDimensions(source));
  let t = 1.0 / size;
  let uv = (pixel + 0.5) / floor(size * 0.5);
  var sum = vec3f(0.0);
  var weights = 0.0;
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
    let c = textureSampleLevel(source, s, uv + vec2f(f32(x), f32(y)) * 2.0 * t, 0.0).rgb;
    let w = (2.0 - abs(f32(x))) * (2.0 - abs(f32(y))) / 32.0;
    let held = w / (1.0 + first * 0.4 * max(c.r, max(c.g, c.b)));
    sum += c * held; weights += held;
  } }
  for (var i = 0; i < 4; i++) {
    let c = textureSampleLevel(source, s, uv + (vec2f(f32(i & 1), f32(i >> 1)) * 2.0 - 1.0) * t, 0.0).rgb;
    let held = 0.125 / (1.0 + first * 0.4 * max(c.r, max(c.g, c.b)));
    sum += c * held; weights += held;
  }
  let c = sum / weights;
  // Only bright light glows. The dark sky keeps its contrast.
  let l = max(c.r, max(c.g, c.b));
  return vec4f(c * mix(1.0, l / (l + 0.3), first), 1.0);
}`);

/** Adds a smaller, blurrier glow to the next size up. */
export const spread = wgslFn(/* wgsl */ `
fn spread(small: texture_2d<f32>, here: texture_2d<f32>, s: sampler, pixel: vec2f, reach: f32) -> vec4f {
  let t = 1.0 / vec2f(textureDimensions(small));
  let uv = (pixel + 0.5) / vec2f(textureDimensions(here));
  var sum = vec3f(0.0);
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
    let w = (2.0 - abs(f32(x))) * (2.0 - abs(f32(y))) / 16.0;
    sum += w * textureSampleLevel(small, s, uv + vec2f(f32(x), f32(y)) * t, 0.0).rgb;
  } }
  return vec4f(mix(textureLoad(here, vec2i(pixel), 0).rgb, sum, reach), 1.0);
}`);

/**
 * Eye adaptation. Most of space is black, so the plain average says little. This weighs each patch by its own
 * light, which finds how bright the bright things are, and also counts how much of the view they fill.
 * Returns exposure, then the two measurements for tuning.
 */
export const meter = wgslFn(/* wgsl */ `
fn meter(source: texture_2d<f32>, before: vec4f, seconds: f32, least: f32) -> vec4f {
  let size = vec2i(textureDimensions(source));
  var sum = 0.0;
  var squares = 0.0;
  for (var y = 0; y < size.y; y++) { for (var x = 0; x < size.x; x++) {
    let l = dot(textureLoad(source, vec2i(x, y), 0).rgb, vec3f(0.35, 0.5, 0.15));
    sum += l; squares += l * l;
  } }
  let mean = sum / f32(size.x * size.y);
  let bright = squares / max(sum, 1e-5);
  // 0.15 is a little brighter than the whole disc seen from a distance, which is shown unchanged.
  let goal = clamp(pow(0.15 / max(bright, 1e-4), 0.46), least, 1.0);
  // Also after a value that is not a number, which one invalid pixel can leave, or it would last for good.
  let settled = seconds < 0.0 || !(before.x > 0.0);
  // Eyes close quickly and open slowly.
  let pace = select(1.6, 0.5, goal < before.x);
  let exposure = select(goal + (before.x - goal) * exp(-seconds / pace), goal, settled);
  return vec4f(exposure, mean, bright, goal);
}`);

/** Glow, exposure, filmic curve and dither, in that order. */
export const develop = wgslFn(/* wgsl */ `
fn develop(light: vec4f, glow: vec4f, exposure: f32, strength: f32, pixel: vec2f, frame: f32) -> vec3f {
  let c = (light.rgb + glow.rgb * strength * light.a) * exposure;
  // Curve fit by K. Narkowicz, per channel so orange stays orange.
  let shown = clamp(c * (2.51 * c + 0.03) / (c * (2.43 * c + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
  // Noise of one display step, so dark gradients never form bands. The slope undoes the display's own curve.
  let n = fract(52.9829189 * fract(dot(pixel + 5.588238 * (frame % 64.0), vec2f(0.06711056, 0.00583715)))) - 0.5;
  let slope = max(vec3f(0.0774), 2.16 * pow(shown, vec3f(0.5833)));
  return max(shown + n * slope / 255.0, vec3f(0.0));
}`);
