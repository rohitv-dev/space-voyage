import { wgsl } from 'three/tsl';
import { parts } from '../parts.wgsl';

/**
 * Form 'cocoon' (world/glimpse17775.ts): a ball of thick gas, its uneven skin mottled with bright and dark cells, and a
 * glowing haze within that is clear round the middle.
 */
export const cocoon = wgsl(/* wgsl */ `
fn nebulaCocoon(
  noise: texture_3d<f32>, s: sampler, p: vec3f, ray: vec3f, foot: f32, skin: vec4f, within: vec4f,
  bright: vec3f, shade: vec3f, haze: vec3f, seed: vec3f,
) -> NebulaGas {
  var gas = nebNothing();
  let r = max(length(p), 1e-4);
  let dir = p / r;
  let big = textureSampleLevel(noise, s, dir * 0.9 + seed, 0.0);
  let mid = textureSampleLevel(noise, s, dir * 2.6 + seed.zyx, 0.0);
  let radius = skin.x * (1.0 + skin.z * (big.x - 0.5) + 0.45 * skin.z * (mid.x - 0.5));
  let d = r - radius;
  let h = skin.y;
  if (abs(d) < 1.6 * h) {
    // Read where the ray meets the skin's middle, or it smears into streaks.
    let facing = dot(ray, dir);
    let q = p - ray * clamp(d / select(facing, select(0.25, -0.25, facing < 0.0), abs(facing) < 0.25), -4.0 * h, 4.0 * h);
    let cells = textureSampleLevel(noise, s, q * 2.6 + seed + (big.yzw - 0.5) * 0.35, 0.0);
    let small = textureSampleLevel(noise, s, q * 7.0 + (cells.yzw - 0.5) * 0.3, 0.0);
    let hot = smoothstep(0.32, 0.7, cells.y) - 0.8 * nebThread(cells.x, 7.0) - 0.35 * nebThread(small.x, 7.0) * nebSeen(0.03, foot);
    let w = 1.0 - smoothstep(0.25 * h, 1.6 * h, abs(d));
    // Darker towards the edge, as a star is.
    let light = skin.w * w / (2.0 * h) * (0.45 + 0.55 * abs(facing));
    // Hotter and yellower where it is seen into most deeply, with great upwellings, so that it has a heart as the dot does.
    // Only from outside: from within, the skin stays dark and red round the hole.
    let inward = min(facing, 0.0);
    let deep = inward * inward;
    let well = smoothstep(0.48, 0.72, big.y);
    let tone = mix(shade, mix(bright, vec3f(1.0, 0.62, 0.2), deep * deep), clamp(hot + 0.35 * well, 0.0, 1.0));
    nebAdd(&gas, tone * (light * (0.8 + 0.9 * well + 0.9 * deep * deep * deep)), within.z * w / (2.0 * h), 0.0, 0.7 * h);
  } else {
    // The radius goes by the direction, so the way to it is taken short.
    nebAdd(&gas, vec3f(0.0), 0.0, 0.6 * (abs(d) - 1.6 * h), 0.7 * h);
  }
  if (d < 0.02) {
    let drift = textureSampleLevel(noise, s, p * 2.2 + seed.yxz, 0.0);
    let thick = smoothstep(-0.02, 0.12, -d) * smoothstep(0.02, 0.15, r) * (0.35 + 1.3 * smoothstep(0.4, 0.7, drift.x));
    nebAdd(&gas, haze * (within.x * thick * (0.25 + 0.3 / (1.0 + r * r / 0.09))), 0.0, 0.0, 0.07);
  }
  // Plumes that lift off the skin and thin away.
  let up = d / 0.34;
  if (up > 0.0 && up < 1.0) {
    let plume = textureSampleLevel(noise, s, dir * 2.1 + seed.yzx, 0.0);
    let wisp = textureSampleLevel(noise, s, p * 2.6 + (plume.yzw - 0.5) * 0.4 + seed, 0.0);
    let rise = smoothstep(0.45, 0.72, plume.x) * (0.3 + 1.7 * smoothstep(0.4, 0.66, wisp.x));
    let w = (1.0 - up) * (1.0 - up) * smoothstep(0.0, 0.12, up);
    nebAdd(&gas, haze * (1.3 * rise * w), 0.0, 0.0, 0.05);
  }
  return gas;
}`, [parts]);
