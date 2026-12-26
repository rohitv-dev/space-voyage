import { wgsl } from 'three/tsl';
import { parts } from '../parts.wgsl';

/**
 * Form 'lobes' (world/etaCarinae.ts): two hollow lobes about the y axis, whose radius goes by the latitude, a ragged skirt
 * in the equator, a glow in the middle and a faint shell of debris far outside.
 */
export const lobes = wgsl(/* wgsl */ `
// The radius at so far from the equator, 0..1 of a right angle, and how fast it changes with the latitude in radians.
fn nebProfile(at: f32, a: vec4f, b: vec4f) -> vec2f {
  let x = clamp(at, 0.0, 1.0) * 7.0;
  let i = min(i32(x), 6);
  let f = x - f32(i);
  var v: array<f32, 4>;
  for (var k = 0; k < 4; k++) {
    // Mirrored at both ends, so that the lobe is smooth over its pole.
    var j = abs(i + k - 1);
    if (j > 7) { j = 14 - j; }
    v[k] = select(b[j - 4], a[j], j < 4);
  }
  let c1 = v[2] - v[0];
  let c2 = 2.0 * v[0] - 5.0 * v[1] + 4.0 * v[2] - v[3];
  let c3 = 3.0 * (v[1] - v[2]) + v[3] - v[0];
  return vec2f(v[1] + 0.5 * f * (c1 + f * (c2 + f * c3)), 0.5 * (c1 + f * (2.0 * c2 + 3.0 * f * c3)) * 7.0 / 1.5708);
}

fn nebulaLobes(
  noise: texture_3d<f32>, s: sampler, p: vec3f, ray: vec3f, foot: f32, low: vec4f, high: vec4f, wall: vec4f, more: vec4f,
  near: vec3f, far: vec3f, lane: vec3f, debris: vec3f, seed: vec3f,
) -> NebulaGas {
  var gas = nebNothing();
  let r = max(length(p), 1e-4);
  let dir = p / r;
  // Light from the middle, where the stars are.
  let lit = 0.6 + 0.8 * exp(-r * r / 0.2);
  let side = smoothstep(-0.12, 0.12, p.y);

  let h = wall.x;
  let shape = nebProfile(asin(min(abs(dir.y), 1.0)) / 1.5708, low, high);
  let lumps = textureSampleLevel(noise, s, dir * 0.9 + seed, 0.0);
  let radius = shape.x * (1.0 + wall.z * 2.0 * (lumps.x - 0.5) + 0.6 * wall.z * (lumps.y - 0.5));
  // Across the wall, not along the line from the middle.
  let slope = shape.y / max(shape.x, 0.05);
  let d = (r - radius) / sqrt(1.0 + slope * slope);
  let reach = 1.6 * h;
  if (abs(d) < reach) {
    // Read where the ray meets the wall's middle, so that the pattern does not change along it through the wall: read
    // under each sample it smears into streaks.
    let poleward = (vec3f(0.0, 1.0, 0.0) - dir * dir.y) * (sign(p.y) / max(length(dir.xz), 1e-3));
    let normal = normalize(dir - poleward * slope);
    let facing = dot(ray, normal);
    let q = p - ray * clamp(d / select(facing, 1e-3, abs(facing) < 1e-3), -4.0 * h, 4.0 * h);
    let broad = textureSampleLevel(noise, s, q * 1.1 + seed.zxy, 0.0);
    let cells = textureSampleLevel(noise, s, q * 2.3 + seed.yzx + (broad.yzw - 0.5) * 0.3, 0.0);
    var dark = max(nebThread(cells.x, 5.0), 0.85 * nebThread(cells.y, 6.0)) * nebSeen(0.07, foot) + 0.12 * (1.0 - nebSeen(0.07, foot));
    var bright = 0.55 + 1.0 * smoothstep(0.34, 0.66, broad.x);
    let close = nebSeen(0.025, foot);
    if (close > 0.0) {
      let small = textureSampleLevel(noise, s, q * 7.0 + (cells.zwx - 0.5) * 0.12, 0.0);
      dark = max(dark, 0.75 * nebThread(small.x, 7.0) * close);
      bright *= 1.0 + 0.7 * (smoothstep(0.34, 0.66, small.z) - 0.5) * close;
    }
    // Great dark patches, and an opening at each pole.
    dark = max(dark, 0.7 * smoothstep(0.62, 0.75, broad.y));
    let open = 1.0 - 0.7 * smoothstep(0.985, 0.998, abs(dir.y) + 0.012 * (cells.w - 0.5));
    let w = (1.0 - smoothstep(0.5 * h, reach, abs(d))) * open;
    let dust = wall.y / (2.0 * h) * w * (0.85 + 0.6 * dark);
    let colour = mix(mix(far, near, side) * bright, lane, min(dark, 0.92));
    // Its inside, seen across the hollow, is dimmer and ruddier.
    let inside = mix(vec3f(1.0), vec3f(0.62, 0.42, 0.34), smoothstep(0.0, 0.5, facing));
    nebAdd(&gas, colour * inside * (wall.w * lit * mix(0.82, 1.0, side) * dust), dust, 0.0, 0.6 * h);
  } else {
    nebAdd(&gas, vec3f(0.0), 0.0, 0.6 * (abs(d) - reach), 0.6 * h);
  }

  // The skirt: thin, torn into streaks that run outwards.
  let rho = max(length(p.xz), 1e-4);
  let thick = 0.014 + 0.06 * rho;
  let outside = max(abs(p.y) - 1.6 * thick, rho - 1.35 * more.x);
  if (outside <= 0.0) {
    let way = p.xz / rho;
    let broad = textureSampleLevel(noise, s, vec3f(way * 0.55, rho * 0.6) + seed.yxz, 0.0);
    let rays = textureSampleLevel(noise, s, vec3f(way * 1.7 + (broad.yz - 0.5) * 0.2, rho * 1.4) + seed, 0.0);
    let edge = more.x * (0.65 + 0.7 * broad.x);
    // It ripples about the equator.
    let body = (1.0 - smoothstep(0.2 * thick, 1.2 * thick, abs(p.y - 1.4 * thick * (rays.z - 0.5)))) * smoothstep(0.08, 0.2, rho) * (1.0 - smoothstep(0.55 * edge, edge, rho));
    let spokes = smoothstep(0.42, 0.66, rays.x);
    let dust = more.z * body * (0.02 + spokes * (0.4 + 1.6 * smoothstep(0.4, 0.65, broad.w))) / (2.0 * thick) * 0.35;
    nebAdd(&gas, mix(lane * 2.0, far, smoothstep(0.35, 0.7, rays.y)) * (wall.w * lit * 1.5 * dust), dust, 0.0, 0.6 * thick);
  } else {
    nebAdd(&gas, vec3f(0.0), 0.0, outside, 0.6 * thick);
  }

  // The soft glow in the middle. The bright point in it is thinner than a step: see nebulaPoint.
  let core = 0.055;
  if (r < 3.0 * core) {
    let glow = exp(-r * r / (core * core)) * 0.35;
    nebAdd(&gas, vec3f(1.0, 0.92, 0.84) * (more.y * glow / core * 0.6), 0.0, 0.0, 0.4 * core);
  } else {
    nebAdd(&gas, vec3f(0.0), 0.0, r - 3.0 * core, 0.4 * core);
  }

  // Blue light scattered by the gas round the waist, in streaks and jets that run out from the middle. Its pattern goes
  // by the direction alone, broad enough to be found by the steps.
  // The hollow of the lobes and the sky over the poles have none, and are leapt over.
  // As bright as the debris, up to Eta Carinae's: a nebula without debris has none of these either.
  let waist = (1.0 - smoothstep(0.3, 0.95, abs(dir.y))) * min(more.w / 0.034, 1.0);
  if (r - radius > 0.03 && waist > 0.0 && r < 1.25) {
    let broadly = textureSampleLevel(noise, s, dir * 0.8 + seed.yxz, 0.0);
    let rays = textureSampleLevel(noise, s, dir * 3.0 + seed.xzy, 0.0);
    // Only outside the lobes' walls.
    let beyond = smoothstep(0.03, 0.2, r - radius);
    // Broken up along the way out too, so that it is not a ruled starburst.
    let wisps = textureSampleLevel(noise, s, p * 2.4 + (rays.yzw - 0.5) * 0.3 + seed, 0.0);
    let fingers = (0.2 + 2.2 * pow(smoothstep(0.4, 0.72, rays.x), 2.0)) * (0.3 + 1.4 * smoothstep(0.35, 0.65, wisps.x));
    let w = waist * beyond * fingers * (0.4 + 1.2 * smoothstep(0.35, 0.65, broadly.y)) * (1.0 - smoothstep(0.75, 1.25, r + 0.3 * (broadly.z - 0.5)));
    let hue = mix(vec3f(0.13, 0.3, 1.0), vec3f(0.5, 0.24, 0.8), smoothstep(0.75, 1.1, r));
    nebAdd(&gas, hue * (0.13 * w), 0.0, 0.0, 0.09);
  } else {
    nebAdd(&gas, vec3f(0.0), 0.0, max(select(0.04, 0.6 * (radius + 0.03 - r), r < radius), r - 1.25), 0.09);
  }

  // Debris flung further: a ragged ring of knots and fingers, most of it towards the equator.
  let shellAt = 1.25 + 0.5 * (lumps.z - 0.5);
  let off = abs(r - shellAt);
  if (off < 0.2) {
    let torn = textureSampleLevel(noise, s, p * 1.4 + seed.zyx, 0.0);
    let knots = textureSampleLevel(noise, s, p * 4.5 + (torn.yzw - 0.5) * 0.4, 0.0);
    let fingers = textureSampleLevel(noise, s, dir * 4.0 + seed.zxy, 0.0);
    let fade = 1.0 - off / 0.2;
    // More on some sides than on others.
    let patches = smoothstep(0.42, 0.66, torn.x) * (0.12 + 2.2 * nebThread(knots.x, 4.0) * nebSeen(0.06, foot)
      + 1.4 * smoothstep(0.55, 0.75, fingers.y)) * (0.15 + 1.5 * smoothstep(0.38, 0.62, lumps.w))
      * (1.0 - 0.75 * smoothstep(0.55, 0.95, abs(dir.y)));
    let hue = mix(debris, vec3f(0.85, 0.2, 0.42), smoothstep(0.4, 0.65, knots.w));
    nebAdd(&gas, hue * (more.w / 0.2 * fade * patches), 0.0, 0.0, 0.05);
  } else {
    // Its radius changes with the direction, so the way to it is taken short.
    nebAdd(&gas, vec3f(0.0), 0.0, 0.6 * (off - 0.2), 0.05);
  }
  return gas;
}

// The bright point in the middle, added up along the whole ray, as it is thinner than a step and would shimmer. Seen
// smaller than a pixel, it is spread over one. About half the dust is in front of it.
fn nebulaPoint(miss: f32, along: f32, pixel: f32, through: f32, light: f32) -> vec3f {
  let own = 0.3 * 0.055;
  let width = max(own, pixel * max(along, 0.0));
  let column = light * 2.5 / 0.055 * 0.6 * 1.7725 * own * own / width;
  return vec3f(1.0, 0.92, 0.84) * (column * exp(-miss / (width * width)) * smoothstep(-width, width, along) * sqrt(through));
}`, [parts]);
