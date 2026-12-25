import { wgsl, wgslFn } from 'three/tsl';

/**
 * Rebuilds a full-resolution layer from the small, shifted samples of this frame and the previous result.
 * Colours are stored compressed (c / (1 + brightest channel)), so single bright samples cannot flicker.
 */
const helpers = wgsl(/* wgsl */ `
fn squash(c: vec4f) -> vec4f { return vec4f(c.rgb / (1.0 + max(c.r, max(c.g, c.b))), c.a); }

// An invalid sample (NaN or infinity) would stay in the picture, so it counts as nothing there. Tested by bits, as x != x may be dropped.
fn sound(c: vec4f) -> vec4f {
  let invalid = any((bitcast<vec4u>(c) & vec4u(0x7f800000u)) == vec4u(0x7f800000u));
  return select(c, vec4f(0.0, 0.0, 0.0, 1.0), invalid);
}

// Sharp history lookup (Catmull-Rom in 5 reads), so repeated moves do not blur the picture.
fn sampleHistory(history: texture_2d<f32>, s: sampler, uv: vec2f, size: vec2f) -> vec4f {
  let p = uv * size;
  let centre = floor(p - 0.5) + 0.5;
  let f = p - centre;
  let w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
  let w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  let w2 = f * (0.5 + f * (2.0 - 1.5 * f));
  let w3 = f * f * (-0.5 + 0.5 * f);
  let w12 = w1 + w2;
  let t0 = (centre - 1.0) / size; let t3 = (centre + 2.0) / size; let t12 = (centre + w2 / w12) / size;
  var sum = textureSampleLevel(history, s, vec2f(t12.x, t12.y), 0.0) * w12.x * w12.y;
  sum += textureSampleLevel(history, s, vec2f(t12.x, t0.y), 0.0) * w12.x * w0.y;
  sum += textureSampleLevel(history, s, vec2f(t0.x, t12.y), 0.0) * w0.x * w12.y;
  sum += textureSampleLevel(history, s, vec2f(t3.x, t12.y), 0.0) * w3.x * w12.y;
  sum += textureSampleLevel(history, s, vec2f(t12.x, t3.y), 0.0) * w12.x * w3.y;
  let total = w12.x * w12.y + w12.x * w0.y + w0.x * w12.y + w3.x * w12.y + w12.x * w3.y;
  return clamp(sum / total, vec4f(0.0), vec4f(1.0));
}`);

/**
 * offset: this frame's sample shift, in small pixels. traced: size of the small image, which may fill only a corner of its texture.
 * turned: how far a very distant point at this pixel moved, from the camera turning alone.
 * trust: 1 for quick gas. Higher keeps more of the past, for things that never change by themselves.
 * uncovered: how much of this frame to take where something that hid this spot has moved off, 0 to 1.
 * frame: frames since the last reset. truth: 1 to average everything, for reference renders of a still view.
 * lines: 1 for thin bright lines on nothing, all see-through (a jet), which would otherwise trail copies of themselves.
 */
export const accumulateLayer = wgslFn(/* wgsl */ `
fn accumulateLayer(
  layer: texture_2d<f32>, motion: texture_2d<f32>, history: texture_2d<f32>, historySampler: sampler,
  pixel: vec2f, offset: vec2f, frame: f32, truth: f32, turned: vec2f, traced: vec2f, trust: f32, uncovered: f32, lines: f32,
) -> vec4f {
  let small = vec2i(traced);
  let size = vec2f(textureDimensions(history));
  let ratio = vec2f(small) / size;
  let q = (pixel + 0.5) * ratio - offset;
  let centre = vec2i(floor(q));

  var sum = vec4f(0.0); var weights = 0.0; var soft = vec4f(0.0); var softWeights = 0.0; var nearest = 0.0;
  var mean = vec4f(0.0); var square = vec4f(0.0);
  var shift = vec2f(9.0); var best = 0.0;
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
    let at = clamp(centre + vec2i(x, y), vec2i(0), small - 1);
    let c = squash(sound(textureLoad(layer, at, 0)));
    let d = (vec2f(centre + vec2i(x, y)) + 0.5 - q) / ratio;
    let w = exp(-1.1 * dot(d, d));
    let e = exp(-1.2 * dot(d * ratio, d * ratio));
    soft += c * e; softWeights += e;
    sum += c * w; weights += w; nearest = max(nearest, w);
    mean += c; square += c * c;
    // Follow the most solid nearby gas, so soft edges move with the disc. Lines hide nothing: follow the brightest.
    let solid = select(1.0 - c.a + 1e-3, max(c.r, max(c.g, c.b)) + 1e-6, lines > 0.5) * (w + 0.02);
    if (solid > best) {
      let moved = textureLoad(motion, at, 0).xy;
      if (moved.x < 8.0) { best = solid; shift = moved; }
    }
  } }
  let current = sum / weights;
  mean /= 9.0;
  let uv = (pixel + 0.5) / size;
  if (truth > 0.5) {
    let old = textureLoad(history, vec2i(pixel), 0);
    return mix(old, current, 1.0 / (frame + 1.0));
  }
  let origin = uv + shift;
  // Gas seen for the first time has no history, so smooth it instead of showing raw samples.
  if (frame < 0.5 || shift.x > 8.0 || any(origin < vec2f(0.0)) || any(origin > vec2f(1.0))) { return soft / softWeights; }

  // Keep the old colour within the range seen nearby now, which removes ghosts.
  // Gas streaming past the camera changes brightness as it goes, so the faster it moves, the less the past counts.
  let speed = smoothstep(2.0, 11.0, length((shift - turned) * size));
  let spread = sqrt(max(square / 9.0 - mean * mean, vec4f(0.0))) * mix(1.25, 0.35, speed) * trust + 0.002;
  var past = sampleHistory(history, historySampler, origin, size);
  var fresh = 0.0;
  var patience = trust;
  var pull = 1.0; // how far the past is brought into that range
  if (trust > 1.0) {
    // Sharpening the past over and over would draw out a grid in smooth glow, so soften it as much as it was sharpened.
    past = mix(past, textureSampleLevel(history, historySampler, origin, 0.0), 0.6);
    // Frames since this spot came in over the edge of the screen. A young spot has little past worth keeping.
    let ages = select(uv, 1.0 - uv, shift > vec2f(0.0)) / max(abs(shift), vec2f(1e-6));
    fresh = 1.0 / (1.0 + min(ages.x, ages.y));
    patience *= mix(4.0, 1.0, smoothstep(0.0, 0.4, length(shift * size)));
    // In grain, one frame of all dark samples would pull the past down at once, and leave specks that fade only slowly.
    // Lines take it at once, as what a line has left behind would show as a copy of it.
    pull = select(mix(0.2, 1.0, speed), 1.0, lines > 0.5);
  }
  fresh = max(fresh, uncovered);
  let within = clamp(past, mean - spread, mean + spread);
  let old = select(within, mix(past, within, pull), pull < 1.0);
  let blend = max(max(1.0 / (frame + 1.0), fresh), mix((0.02 + 0.10 * nearest) / patience, 0.16, speed));
  return mix(old, mix(current, soft / softWeights, max(speed, smoothstep(0.03, 0.12, fresh))), blend);
}`, [helpers]);
