import { wgsl } from 'three/tsl';

// The gas's streaks repeat after this much of its time.
export const GAS_CYCLE = 90;

/**
 * The disc's gas.
 * disc: inner radius, outer radius, thickness/radius, temperature.
 * look: brightness, Doppler strength, time, time since the previous frame.
 */
export const gas = wgsl(/* wgsl */ `
// Deep red, orange, then peach as heat rises.
fn discColour(heat: f32) -> vec3f {
  let h = max(heat, 0.0);
  let c = vec3f(0.92, 0.205, 0.065) * pow(vec3f(h), vec3f(1.8, 2.7, 4.6));
  // Blue never overtakes green, so the hottest gas turns cream rather than pink.
  let over = c.b / max(0.62 * c.g, 1e-6);
  return vec3f(c.rg, c.b / sqrt(sqrt(1.0 + over * over * over * over)));
}

// A quasar's far hotter gas: deep violet-blue, then blue-white.
fn hotColour(heat: f32) -> vec3f {
  let h = max(heat, 0.0);
  return vec3f(0.36, 0.56, 1.0) * pow(vec3f(h), vec3f(2.6, 2.2, 1.5)) + vec3f(0.07, 0.0, 0.05) * h;
}

// Half-thickness relative to its maximum: thin near the hole, fuller further out, tapering at the rim.
fn discProfile(r: f32, disc: vec4f) -> f32 {
  let x = (r - disc.x) / (disc.y - disc.x);
  return mix(0.55, 1.0, smoothstep(0.0, 0.45, x)) * mix(1.0, 0.3, smoothstep(0.45, 1.0, x));
}

// Noise at p. cover: how many cells of y one pixel spans, where squeezed strands need the softened copy.
fn strands(noise: texture_3d<f32>, soft: texture_3d<f32>, s: sampler, p: vec3f, cover: f32) -> vec4f {
  let blur = smoothstep(0.7, 7.0, cover);
  if (blur <= 0.0) { return textureSampleLevel(noise, s, p, 0.0); }
  // Past the reach of the softened copy, only the average is left.
  let average = smoothstep(9.0, 40.0, cover);
  if (average >= 1.0) { return vec4f(0.5); }
  let smoothed = mix(textureSampleLevel(soft, s, p, 0.0), vec4f(0.5), average);
  if (blur >= 1.0) { return smoothed; }
  return mix(textureSampleLevel(noise, s, p, 0.0), smoothed, blur);
}

// Long filaments that shear with the orbit, 0..1. Two copies half a cycle apart fade in and out,
// so the pattern never winds up into rings.
// squeeze: how much log(r) one pixel spans.
// closeness: 0 far away, 1 beside the camera, where extra fine strands appear.
fn gasDetail(
  noise: texture_3d<f32>, soft: texture_3d<f32>, s: sampler,
  p: vec3f, r: f32, height: f32, time: f32, closeness: f32, squeeze: f32,
) -> f32 {
  let rate = sqrt(0.5 / (r * r * r));
  let turn = atan2(p.z, p.x) / 6.2831853;
  let ring = log(r);
  let cycle = ${GAS_CYCLE}.0;
  var sum = 0.0;
  var power = 0.0;
  for (var i = 0; i < 2; i++) {
    let phase = fract(time / cycle + 0.5 * f32(i));
    let weight = 1.0 - abs(2.0 * phase - 1.0);
    // The +0.5 gives every copy some shear from the start, so filaments always trail.
    let a = turn + rate * (phase + 0.5) * cycle / 6.2831853 + 0.31 * f32(i);
    let warp = textureSampleLevel(noise, s, vec3f(a, ring * 0.9, height * 0.07 + 0.5 * f32(i)), 0.0).z - 0.5;
    let across = ring + warp * 0.22;
    let broad = strands(noise, soft, s, vec3f(a * 2.0, across * 2.6, height * 0.16), squeeze * 2.6 * 64.0).x;
    let fine = strands(noise, soft, s, vec3f(a * 3.0, across * 9.0, height * 0.4 + 0.3), squeeze * 9.0 * 64.0).y;
    var strand = 0.55 * broad + 0.45 * fine - 0.5;
    if (closeness > 0.01) {
      let tiny = textureSampleLevel(noise, s, vec3f(a * 7.0, across * 34.0, height * 1.5), 0.0).w;
      strand += closeness * 0.6 * (tiny - 0.5);
    }
    sum += weight * strand;
    power += weight * weight;
  }
  return clamp(0.5 + 1.35 * sum / sqrt(power), 0.0, 1.0);
}

struct Gas { glow: vec3f, density: f32 }  // density is per unit length, before dividing by thickness

fn discEdge(r: f32, disc: vec4f) -> f32 {
  let fade = 1.0 - smoothstep(disc.y * 0.4, disc.y, r);
  return smoothstep(disc.x, disc.x * 1.25, r) * fade * sqrt(fade);
}

// Light and density of the gas at one point. axialImpact and lapse give the Doppler shift.
fn gasAt(
  noise: texture_3d<f32>, soft: texture_3d<f32>, s: sampler, p: vec3f, r: f32, height: f32, closeness: f32, squeeze: f32,
  disc: vec4f, look: vec4f, axialImpact: f32, lapse: f32,
) -> Gas {
  let detail = gasDetail(noise, soft, s, p, r, height, look.z, closeness, squeeze);
  // The hottest gas needs deeper lanes, or it would all shine as one smooth band.
  let inner = 1.0 - smoothstep(1.1, 2.2, r / disc.x);
  let strand = smoothstep(0.27 + 0.13 * inner, 0.8 + 0.06 * inner, detail);
  let rate = sqrt(0.5 / (r * r * r));
  let shift = sqrt(1.0 - 1.5 / r) / (lapse * (1.0 - rate * axialImpact));
  // The outer gas cools to a dark red before it thins out, so the disc has no visible rim.
  let cool = 1.0 - 0.3 * smoothstep(0.5, 0.95, r / disc.y);
  let heat = cool * (0.62 + disc.w) * pow(disc.x * 1.6 / r, 1.3) * (0.14 + 1.16 * strand);
  var colour = discColour(heat * mix(1.0, shift, 0.6));
  if (disc.w > 0.5) { colour = hotColour(heat * mix(1.0, shift, 0.6)); }
  let glow = colour * pow(shift, look.y) * look.x * 2.2;
  // Gas thins out around the camera, so flying through the disc shows streams rather than fog.
  return Gas(glow, exp(-height * height) * discEdge(r, disc) * (0.5 + 2.6 * strand) * mix(1.0, 0.1, closeness));
}
`);
