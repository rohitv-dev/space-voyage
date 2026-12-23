import { wgsl } from 'three/tsl';

/**
 * The disc's gas.
 * disc: inner radius, outer radius, thickness/radius, temperature.
 * look: brightness, Doppler strength, time, time since the previous frame.
 */
export const gas = wgsl(/* wgsl */ `
// Deep red, orange, then peach as heat rises.
fn discColour(heat: f32) -> vec3f {
  let h = max(heat, 0.0);
  let c = vec3f(1.0, 0.185, 0.045) * pow(vec3f(h), vec3f(1.8, 2.7, 4.6));
  // Blue never overtakes green, so the hottest gas turns cream rather than pink.
  let over = c.b / max(0.62 * c.g, 1e-6);
  return vec3f(c.rg, c.b / sqrt(sqrt(1.0 + over * over * over * over)));
}

// Long filaments that shear with the orbit, 0..1. Two copies half a cycle apart fade in and out,
// so the pattern never winds up into rings.
// Half-thickness relative to its maximum: thin near the hole, fuller further out, tapering at the rim.
fn discProfile(r: f32, disc: vec4f) -> f32 {
  let x = (r - disc.x) / (disc.y - disc.x);
  return mix(0.55, 1.0, smoothstep(0.0, 0.45, x)) * mix(1.0, 0.3, smoothstep(0.45, 1.0, x));
}

// closeness: 0 far away, 1 beside the camera, where extra fine strands appear.
fn gasDetail(noise: texture_3d<f32>, s: sampler, p: vec3f, r: f32, height: f32, time: f32, closeness: f32) -> f32 {
  let rate = sqrt(0.5 / (r * r * r));
  let turn = atan2(p.z, p.x) / 6.2831853;
  let ring = log(r);
  let cycle = 90.0;
  var sum = 0.0;
  var power = 0.0;
  for (var i = 0; i < 2; i++) {
    let phase = fract(time / cycle + 0.5 * f32(i));
    let weight = 1.0 - abs(2.0 * phase - 1.0);
    // The +0.5 gives every copy some shear from the start, so filaments always trail.
    let a = turn + rate * (phase + 0.5) * cycle / 6.2831853 + 0.31 * f32(i);
    let warp = textureSampleLevel(noise, s, vec3f(a, ring * 0.9, height * 0.07 + 0.5 * f32(i)), 0.0).z - 0.5;
    let across = ring + warp * 0.22;
    let broad = textureSampleLevel(noise, s, vec3f(a * 2.0, across * 2.6, height * 0.16), 0.0).x;
    let fine = textureSampleLevel(noise, s, vec3f(a * 3.0, across * 9.0, height * 0.4 + 0.3), 0.0).y;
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
  return smoothstep(disc.x, disc.x * 1.25, r) * (1.0 - smoothstep(disc.y * 0.4, disc.y, r));
}

// Light and density of the gas at one point. axialImpact and lapse give the Doppler shift.
fn gasAt(
  noise: texture_3d<f32>, s: sampler, p: vec3f, r: f32, height: f32, closeness: f32,
  disc: vec4f, look: vec4f, axialImpact: f32, lapse: f32,
) -> Gas {
  let detail = gasDetail(noise, s, p, r, height, look.z, closeness);
  let strand = smoothstep(0.27, 0.8, detail);
  let rate = sqrt(0.5 / (r * r * r));
  let shift = sqrt(1.0 - 1.5 / r) / (lapse * (1.0 - rate * axialImpact));
  let heat = (0.62 + disc.w) * pow(disc.x * 1.6 / r, 1.05) * (0.14 + 1.16 * strand);
  let glow = discColour(heat * mix(1.0, shift, 0.6)) * pow(shift, look.y) * look.x * 2.2;
  // Gas thins out around the camera, so flying through the disc shows streams rather than fog.
  return Gas(glow, exp(-height * height) * discEdge(r, disc) * (0.5 + 2.6 * strand) * mix(1.0, 0.1, closeness));
}
`);
