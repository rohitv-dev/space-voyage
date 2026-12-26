import { wgsl } from 'three/tsl';
import { parts } from '../parts.wgsl';

/**
 * Form 'shells' (world/apep.ts): four thin shells about the y axis, each a little larger once round it, so that seen
 * along it they are turns of a spiral. They end short of the poles, a cone cuts a round hole through all of them, and
 * the rims of both are bright. A pinwheel winds in the middle, and faint wisps lie outside.
 */
export const shells = wgsl(/* wgsl */ `
fn nebulaShells(
  noise: texture_3d<f32>, s: sampler, p: vec3f, foot: f32, stride: f32, radii: vec4f, grow: vec4f, cut: vec4f, more: vec4f,
  first: vec3f, second: vec3f, third: vec3f, fourth: vec3f, seed: vec3f,
) -> NebulaGas {
  var gas = nebNothing();
  let r = max(length(p), 1e-4);
  let dir = p / r;
  if (r < 1.5 * radii.w * (1.0 + grow.w)) {
    let lumps = textureSampleLevel(noise, s, dir * 0.45 + seed, 0.0);
    let fine = textureSampleLevel(noise, s, dir * 1.5 + seed.zyx, 0.0);
    let turn0 = atan2(dir.z, dir.x) / 6.2831853 + more.z + 0.18 * dir.y + 0.1 * (lumps.w - 0.5);
    let past = dot(dir, cut.xyz) + 0.09 * (lumps.y - 0.5) + 0.03 * (fine.y - 0.5);
    let open = 1.0 - smoothstep(cut.w - 0.02, cut.w + 0.02, past);
    let lat = abs(dir.y) + 0.22 * (lumps.z - 0.5) + 0.06 * (fine.z - 0.5);
    let band = 1.0 - smoothstep(more.x - 0.05, more.x + 0.05, lat);
    let holeRim = (cut.w - 0.03 - past) / 0.04;
    let edgeRim = (lat - more.x + 0.06) / 0.06;
    let rims = 1.0 + 4.0 * exp(-holeRim * holeRim) + 1.6 * exp(-edgeRim * edgeRim);
    // Parts of the two outer shells have all but faded.
    let patches = smoothstep(0.38, 0.62, lumps.w);
    let tints = array<vec3f, 4>(first, second, third, fourth);
    let lights = vec4f(more.y * 0.16, 0.12, 0.085, 0.052);
    // Where they are only a belt (more.x small, as the imagined spiral's), the rest is leapt over: it costs as much.
    let slope = more.x + 0.2;
    let clear = select(0.0, abs(p.y) * sqrt(max(1.0 - slope * slope, 0.0)) - slope * length(p.xz), slope < 0.9);
    if (clear > 0.0) { nebAdd(&gas, vec3f(0.0), 0.0, clear, 0.02); }
    for (var k = 0; k < 4 && clear <= 0.0; k++) {
      let size = radii[k];
      let turn = fract(turn0 + 0.04 * f32(k));
      let radius = size * (1.0 + grow[k] * (turn - 0.5) + 0.1 * (lumps.x - 0.5) + 0.03 * (fine.x - 0.5));
      // Not thinner than the ray's steps or a pixel can find. Its light and dust stay the same, as both are shared out
      // over the thickness.
      let h = max(0.006 + 0.018 * size, max(0.5 * stride, foot));
      let d = abs(r - radius);
      if (d >= 1.6 * h) {
        // The radius goes by the direction, so the way to it is taken short.
        nebAdd(&gas, vec3f(0.0), 0.0, 0.5 * (d - 1.6 * h), 0.7 * h);
        continue;
      }
      let w = (1.0 - smoothstep(0.3 * h, 1.6 * h, d)) * band * open;
      let along = (fract(turn + 0.22 * dir.y + 0.27 * f32(k)) - 0.5) / 0.035;
      let arc = exp(-along * along) * smoothstep(0.35, 0.65, lumps.w);
      // Grain on the faces, and ripples that lie one within another like the growth of a tree: both go by the direction.
      let shown = nebSeen(0.05 * size, foot);
      var grain = vec4f(0.5);
      if (shown > 0.0) { grain = textureSampleLevel(noise, s, dir * 5.0 + seed.yzx + vec3f(f32(k) * 0.31), 0.0); }
      let ripple = nebThread(fract((lat + 0.5 * turn) * 5.0 + 0.6 * fine.y), 4.0) * nebSeen(0.09 * size, foot);
      let speck = 1.0 + 2.2 * (grain.x - 0.5) * shown;
      var bright = (0.75 + 0.9 * (fine.w - 0.3) * nebSeen(0.06 * size, foot) + 0.9 * ripple) * speck * (rims + 1.6 * arc);
      if (k >= 2) { bright *= 0.25 + 1.1 * patches; }
      nebAdd(&gas, tints[k] * (lights[k] * w * bright * 0.5 / h), select(0.12, 0.03, k == 0) * w / h, 0.0, 0.85 * h);
    }
  } else {
    nebAdd(&gas, vec3f(0.0), 0.0, r - 1.5 * radii.w * (1.0 + grow.w), 0.03);
  }
  // Dust just made, round the stars: a pinwheel, wound by their orbit as it flies out, about a small glow.
  let core = 0.45 * radii.x;
  let flat = length(p.xz);
  let beyond = max(abs(p.y) - 0.07, flat - 2.4 * core);
  if (beyond <= 0.0) {
    let phase = fract(flat / (0.95 * core) - atan2(p.z, p.x) / 6.2831853);
    let across = (phase - 0.5) / 0.14;
    let arm = exp(-across * across) * (1.0 - smoothstep(1.7 * core, 2.4 * core, flat)) * smoothstep(0.1 * core, 0.35 * core, flat)
      * (1.0 - smoothstep(0.025, 0.07, abs(p.y)));
    nebAdd(&gas, mix(first, second, smoothstep(0.3 * core, 1.6 * core, flat)) * (more.y * 70.0 * arm / (1.0 + 12.0 * flat * flat / core)), 6.0 * arm, 0.0, 0.016);
  } else {
    nebAdd(&gas, vec3f(0.0), 0.0, beyond, 0.016);
  }
  let knot = 0.45 * core;
  if (r < 3.0 * knot) {
    nebAdd(&gas, first * (more.y * 0.3 * exp(-r * r / (knot * knot)) / knot), 0.0, 0.0, 0.35 * knot);
  } else {
    nebAdd(&gas, vec3f(0.0), 0.0, r - 3.0 * knot, 0.35 * knot);
  }
  // Faint wisps of the galaxy's own dust round it all, warmed to violet.
  if (r > 1.3 && r < 2.3) {
    let wisps = textureSampleLevel(noise, s, p * 0.55 + seed.yxz, 0.0);
    let veins = textureSampleLevel(noise, s, p * 1.7 + (wisps.yzw - 0.5) * 0.5 + seed, 0.0);
    let w = smoothstep(1.3, 1.7, r) * (1.0 - smoothstep(1.9, 2.3, r)) * smoothstep(0.42, 0.68, wisps.x) * (0.3 + 1.7 * nebThread(veins.x, 3.0));
    nebAdd(&gas, mix(vec3f(0.16, 0.14, 0.55), vec3f(0.5, 0.1, 0.22), smoothstep(0.4, 0.65, wisps.w)) * (0.09 * w), 0.0, 0.0, 0.09);
  } else {
    nebAdd(&gas, vec3f(0.0), 0.0, max(1.3 - r, r - 2.3), 0.09);
  }
  return gas;
}`, [parts]);
