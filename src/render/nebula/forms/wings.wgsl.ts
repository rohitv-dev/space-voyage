import { wgsl } from 'three/tsl';
import { parts } from '../parts.wgsl';
import { lobes } from './lobes.wgsl';

/**
 * Form 'wings' (world/imaginedNebulae.ts): a bipolar planetary nebula in the manner of Mz 3 and Hubble 5. Two wide
 * hollow lobes about the y axis that flare from a pinched waist, their radius by the latitude as in 'lobes', with bright
 * rims, a lumpy mottled surface and torn open ends; ragged filaments fan out beyond them, and a pale glow lies round
 * the waist.
 */
export const wings = wgsl(/* wgsl */ `
fn nebulaWings(
  noise: texture_3d<f32>, s: sampler, p: vec3f, ray: vec3f, foot: f32, low: vec4f, high: vec4f, wall: vec4f, more: vec4f,
  outer: vec3f, within: vec3f, lane: vec3f, tail: vec3f, seed: vec3f,
) -> NebulaGas {
  var gas = nebNothing();
  let r = max(length(p), 1e-4);
  let dir = p / r;
  let up = abs(dir.y);
  let lit = 0.65 + 0.9 * exp(-r * r / 0.18);

  let h = wall.x;
  let shape = nebProfile(asin(min(up, 1.0)) / 1.5708, low, high);
  let lumps = textureSampleLevel(noise, s, dir * 1.3 + seed, 0.0);
  let knobs = textureSampleLevel(noise, s, dir * 3.5 + seed.zxy, 0.0);
  // No two lobes alike: one is larger, and each bulges to one side.
  let side = smoothstep(-0.15, 0.15, dir.y) * 2.0 - 1.0;
  let lopsided = 0.09 * side + 0.16 * dot(dir.xz, vec2f(cos(seed.x), sin(seed.x))) * side * up;
  let radius = shape.x * (1.0 + lopsided + wall.z * 2.0 * (lumps.x - 0.5) + 0.6 * wall.z * (knobs.y - 0.5));
  // Where the end of a lobe is torn open: its edge goes in and out, with tongues that reach on.
  let edge = more.x + 0.02 * side + 0.34 * (lumps.z - 0.5) + 0.16 * (knobs.z - 0.5);
  // Across the wall, not along the line from the middle.
  let slope = shape.y / max(shape.x, 0.05);
  let d = (r - radius) / sqrt(1.0 + slope * slope);
  let reach = 1.6 * h;
  if (abs(d) < reach) {
    let poleward = (vec3f(0.0, 1.0, 0.0) - dir * dir.y) * (sign(p.y) / max(length(dir.xz), 1e-3));
    let normal = normalize(dir - poleward * slope);
    let facing = dot(ray, normal);
    // Read where the ray meets the wall's middle, or the pattern smears into streaks.
    let q = p - ray * clamp(d / select(facing, 1e-3, abs(facing) < 1e-3), -4.0 * h, 4.0 * h);
    let broad = textureSampleLevel(noise, s, q * 1.6 + seed.zxy, 0.0);
    let cells = textureSampleLevel(noise, s, q * 3.4 + seed.yzx + (broad.yzw - 0.5) * 0.3, 0.0);
    var dark = 0.9 * nebThread(cells.y, 4.0) * nebSeen(0.06, foot) + 0.8 * smoothstep(0.52, 0.7, broad.y);
    var bright = 0.15 + 1.5 * smoothstep(0.36, 0.66, broad.x) + 1.3 * nebThread(cells.x, 6.0) * nebSeen(0.06, foot);
    let close = nebSeen(0.025, foot);
    if (close > 0.0) {
      let small = textureSampleLevel(noise, s, q * 8.0 + (cells.zwx - 0.5) * 0.12, 0.0);
      dark += 0.5 * nebThread(small.x, 7.0) * close;
      bright *= 1.0 + 0.9 * (smoothstep(0.34, 0.66, small.z) - 0.5) * close;
    }
    let open = 1.0 - smoothstep(edge - 0.015, edge + 0.025, up);
    // Bright where the ray only grazes the wall, and along the torn edge.
    let torn = (up - edge + 0.045) / 0.035;
    // Not about the waist, where it would draw a flat line, and brighter in some places than in others.
    let rimmed = exp(-facing * facing / 0.05) * smoothstep(0.1, 0.4, up);
    let patchy = smoothstep(0.35, 0.65, broad.z);
    let glint = 1.0 + (0.3 + 2.0 * patchy) * rimmed + 1.2 * patchy * exp(-torn * torn);
    let w = (1.0 - smoothstep(0.4 * h, reach, abs(d))) * open;
    let dust = wall.y / (2.0 * h) * w * (0.8 + 0.5 * min(dark, 1.0));
    // Pale inside and near the waist, the outer colour at the rims and far out.
    let pale = max(1.0 - smoothstep(0.15, 0.65, r), 0.55 * smoothstep(0.0, 0.5, facing)) * (1.0 - rimmed);
    let colour = mix(mix(outer, within, pale) * bright, lane, min(dark, 0.9));
    nebAdd(&gas, colour * (wall.w * lit * glint * dust), 0.6 * dust, 0.0, 0.8 * h);
  } else {
    // The radius rises steeply from the waist, so the way to the wall is taken short.
    nebAdd(&gas, vec3f(0.0), 0.0, 0.45 * (abs(d) - reach), 0.8 * h);
  }

  // Filaments that fan out beyond the ends, each its own length. Their pattern goes by the direction, so that they run
  // outwards, broad enough to be found by the steps.
  let beyond = r - radius;
  if (beyond > 0.0 && up > 0.3 && r < 1.55) {
    let bend = textureSampleLevel(noise, s, p * 1.8 + seed.yxz, 0.0);
    let rays = textureSampleLevel(noise, s, dir * 2.6 + seed.xzy + (bend.xyz - 0.5) * 0.12, 0.0);
    // Few, and only in some directions.
    let some = smoothstep(0.42, 0.64, bend.y + 0.6 * (lumps.y - 0.5));
    let threads = (nebThread(rays.x, 12.0) + 0.6 * nebThread(rays.y, 14.0) * nebSeen(0.06, foot)) * some;
    let length = 1.2 + 1.8 * (rays.z - 0.42);
    let fade = smoothstep(0.0, 0.1, beyond) * smoothstep(0.3, 0.65, up) * (1.0 - smoothstep(0.7 * length, length, r))
      * (1.0 - smoothstep(1.35, 1.55, r));
    let clumps = 0.3 + 1.4 * smoothstep(0.34, 0.66, bend.w);
    nebAdd(&gas, mix(outer, tail, smoothstep(0.95, 1.45, r)) * (more.y * threads * clumps * fade), 0.0, 0.0, 0.05);
  } else {
    nebAdd(&gas, vec3f(0.0), 0.0, max(max(0.5 * r * (0.3 - up), r - 1.55), max(-0.5 * beyond, 0.01)), 0.05);
  }

  // The pale glow round the waist, in the hollows of the lobes, and the bright knot at the very middle.
  if (r < 0.75) {
    let wisps = textureSampleLevel(noise, s, p * 2.8 + seed.zyx, 0.0);
    let soft = exp(-r * r / 0.07) * (0.4 + 1.2 * smoothstep(0.35, 0.65, wisps.x));
    let knot = exp(-r * r / 0.0036);
    nebAdd(&gas, within * (more.z * soft) + vec3f(0.85, 0.8, 1.0) * (more.w * knot), 0.0, 0.0, 0.045);
  } else {
    nebAdd(&gas, vec3f(0.0), 0.0, r - 0.75, 0.03);
  }
  return gas;
}`, [parts, lobes]);
