import { wgsl } from 'three/tsl';
import { parts } from '../parts.wgsl';

/**
 * Form 'dustdisc' (world/pds70.ts): a thin flared disc of dust round the y axis, lit by the star in its middle, so that its
 * faces are brighter than its middle layer and its near side brightest: a small inner disc, a wide gap and a broad ring.
 * matter.w above 0 cuts rings into it, so many radians a unit. A planet at the very middle is none (imaginedDiscs.ts).
 */
export const dustdisc = wgsl(/* wgsl */ `
fn nebulaDisc(
  noise: texture_3d<f32>, s: sampler, p: vec3f, ray: vec3f, foot: f32, edges: vec4f, ring: vec4f, matter: vec4f, born: vec4f,
  starlight: vec3f, outer: vec3f, seed: vec3f,
) -> NebulaGas {
  var gas = nebNothing();
  let rho = max(length(p.xz), 1e-4);
  // Not thinner than a step can find, which near the star it would be. Its light and dust stay the same, as both are
  // shared out over the thickness.
  let thick = max(ring.z * rho * (0.6 + 0.4 * rho), 0.016);
  let outside = max(abs(p.y) - 3.0 * thick, rho - edges.w - 0.15);
  if (outside > 0.0) {
    nebAdd(&gas, vec3f(0.0), 0.0, 0.8 * outside, 0.45 * thick);
    return gas;
  }
  let way = vec3f(p.x / rho, 0.0, p.z / rho);
  let broad = textureSampleLevel(noise, s, way * 1.1 + vec3f(0.0, rho * 1.2, 0.0) + seed, 0.0);
  let grain = textureSampleLevel(noise, s, p * 9.0 + seed.zyx, 0.0);
  let span = smoothstep(edges.z - 0.05, edges.z + 0.07, rho + 0.05 * (broad.x - 0.5))
    * (1.0 - smoothstep(edges.w - 0.25, edges.w + 0.12, rho + 0.14 * (broad.y - 0.5)));
  let near = (rho - ring.x) / 0.07;
  let far = (rho - ring.y) / 0.035;
  let inner = smoothstep(0.5 * edges.x, edges.x, rho) * (1.0 - smoothstep(0.6 * edges.y, 1.2 * edges.y, rho));
  // The ring: clumps drawn out along the way round, fine ringlets, and more dust on the side of c.
  let clumps = textureSampleLevel(noise, s, way * 2.6 + vec3f(0.0, rho * 4.5, 0.0) + seed.yxz, 0.0);
  let ringlets = 1.0 + 0.55 * cos(rho * 88.0 + 5.0 * broad.w) * nebSeen(0.035, foot);
  let toC = max(dot(way.xz, born.xy) / max(length(born.xy), 1e-4), 0.0);
  let toC2 = toC * toC;
  var rough = (0.35 + 1.5 * smoothstep(0.34, 0.66, clumps.x)) * ringlets * (1.0 + 0.9 * toC2 * toC2);
  if (matter.w > 0.0) {
    // Smooth rings and dark gaps, unevenly spaced.
    let lane = smoothstep(-0.5, 0.2, cos(rho * matter.w + 1.5 * sin(0.6 * rho * matter.w)));
    rough = (0.85 + 0.3 * clumps.x) * mix(1.0, 0.06 + 1.4 * lane, nebSeen(3.1415927 / matter.w, foot));
  }
  // In the gap: the wakes the two planets wind behind and ahead of them.
  let angle = atan2(way.z, way.x);
  var wake = 0.0;
  // Clear close by each planet, so that from there it is seen against the dark.
  var clear = 1.0;
  let planets = array<vec2f, 2>(matter.yz, born.xy);
  for (var i = 0; i < 2; i++) {
    let at = planets[i];
    let orbit = length(at);
    if (orbit == 0.0) { continue; }
    let turned = fract((angle - atan2(at.y, at.x) + 7.0 * (rho - orbit)) / 6.2831853 + 0.5) - 0.5;
    let across = turned * 6.2831853 * rho / 0.035;
    wake += exp(-across * across) * exp(-abs(rho - orbit) / 0.14);
    clear *= smoothstep(0.02, 0.09, length(p.xz - at));
  }
  let gap = smoothstep(edges.y, 2.0 * edges.y, rho) * (1.0 - smoothstep(edges.z - 0.06, edges.z + 0.04, rho));
  // Arms that wind out from the inner disc.
  let arms = nebThread(fract((angle + 9.0 * log(rho)) / 3.14159265 + 0.3 * broad.x), 3.0);
  let much = span * (0.3 + 1.2 * exp(-near * near) + 1.1 * exp(-far * far)) * rough
    + 0.6 * inner * (0.4 + 1.6 * arms) + gap * clear * (0.16 * wake * (0.4 + 1.2 * clumps.y) + 0.05 * arms);
  let up = abs(p.y) / thick;
  let dense = much * exp(-up * up) * (0.8 + 0.5 * broad.z + 1.1 * (grain.x - 0.5) * nebSeen(0.04, foot));
  // Grains throw light onwards most, so the side towards the eye is the brighter.
  let onwards = clamp(0.5 - 0.5 * dot(p / max(length(p), 1e-4), ray), 0.0, 1.0);
  let lit = (0.3 + 0.7 * smoothstep(0.2, 1.3, up)) * (0.55 + 0.75 * onwards * onwards * onwards) * 0.12 / (0.08 + 0.55 * rho * rho);
  let colour = starlight * mix(vec3f(1.0), outer, smoothstep(ring.x - 0.1, ring.y, rho));
  nebAdd(&gas, colour * (ring.w * dense * lit * 0.56 / thick), matter.x * dense * 0.56 / thick, 0.0, 0.45 * thick);
  return gas;
}

// The small disc round a planet in the plane, and the glow of the two forming planets: too small to be found by steps.
fn nebulaBorn(eye: vec3f, ray: vec3f, pixel: f32, matter: vec4f, born: vec4f, disc: vec3f, glow: vec3f) -> vec3f {
  var light = vec3f(0.0);
  let lean = select(ray.y, 1e-4, abs(ray.y) < 1e-4);
  let along = -eye.y / lean;
  if (along > 0.0 && born.z > 0.0) {
    let away = length((eye + ray * along).xz - born.xy) / born.z;
    // Seen smaller than a pixel, it is spread over one.
    let wide = max(1.0, pixel * along / born.z);
    let spread = away / wide;
    let edge = (1.0 - smoothstep(0.7, 1.0, spread)) * smoothstep(0.03, 0.12, away);
    light += disc * (born.w * exp(-2.5 * spread * spread) * edge / (wide * wide * max(abs(lean), 0.3)));
  }
  let spots = array<vec2f, 2>(matter.yz, born.xy);
  for (var i = 0; i < 2; i++) {
    let at = vec3f(spots[i].x, 0.0, spots[i].y);
    if (dot(at, at) == 0.0) { continue; }
    let far = max(dot(at - eye, ray), 0.0);
    let miss = length(eye + ray * far - at);
    let width = clamp(2.0 * pixel * far, 1e-5, 0.006);
    // Never smaller than a pixel; spread over one, it is the fainter.
    let w = max(width, 1.5 * pixel * far);
    let soft = max(0.022, w);
    light += glow * (0.9 * exp(-miss * miss / (w * w)) * (width * width) / (w * w)
      + select(0.12, 0.3, i == 0) * exp(-miss * miss / (soft * soft)) * (0.022 * 0.022) / (soft * soft) * smoothstep(0.01, 0.08, length(at - eye)));
  }
  return light;
}`, [parts]);
