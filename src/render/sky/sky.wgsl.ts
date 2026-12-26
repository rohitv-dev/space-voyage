import { wgsl, wgslFn } from 'three/tsl';
import { GALACTIC_POLE } from '../../world/directions';
import { lensing } from '../blackhole/lensing.wgsl';
import { tableSample } from '../floatTables';

/** Entries in the lens map. */
export const LENS_SIZE = 1024;

/** Where on the sky a ray ends up, as an angle from the hole, given the angle it is seen at. */
export const skyAngle = wgsl(/* wgsl */ `
fn skyAngle(lut: texture_2d<f32>, s: sampler, seen: f32, distance: f32) -> f32 {
  let sine = max(sin(seen), 1e-7);
  let b = distance * sine / sqrt(1.0 - 1.0 / distance);
  // Far from the hole the table is too coarse, and the weak-field series is exact enough.
  let weak = seen - 0.5 * (1.0 + cos(seen)) * (2.0 / b + 2.9452431 / (b * b) + 5.3333333 / (b * b * b));
  if (b > 30.0) { return weak; }
  let ray = castRay(lut, s, 1.0 / distance, vec3f(0.0, 0.0, 1.0), vec3f(1.0, 0.0, 0.0), -cos(seen), sine);
  if (!ray.path.scatter && ray.inbound) { return -1e9; }
  return mix(3.14159265 - rayEnd(ray), weak, smoothstep(15.0, 30.0, b));
}`, [lensing]);

/**
 * The lens map tells where a distant star appears. Its input is the star's true angle from the hole; negative
 * angles are the second image, on the far side of the hole. It stores apparent minus true angle.
 * Entries crowd around zero, at the scale of the Einstein ring, so it works from any distance.
 */
export const lensMap = wgsl(/* wgsl */ `
fn lensScale(distance: f32) -> f32 { return sqrt(2.0 / distance); }
fn lensAngle(t: f32, distance: f32) -> f32 {
  let k = lensScale(distance);
  return k * sinh((2.0 * t - 1.0) * asinh(3.14159265 / k));
}
fn lensRow(angle: f32, distance: f32) -> f32 {
  let k = lensScale(distance);
  let t = 0.5 + 0.5 * asinh(angle / k) / asinh(3.14159265 / k);
  return (t * ${LENS_SIZE - 1}.0 + 0.5) / ${LENS_SIZE}.0;
}`);

/** One entry of the lens map. */
export const lensEntry = wgslFn(/* wgsl */ `
fn lensEntry(lut: texture_2d<f32>, s: sampler, index: f32, distance: f32) -> vec4f {
  let goal = lensAngle(index / ${LENS_SIZE - 1}.0, distance);
  var low = -16.0;
  var high = log(3.14159265);
  for (var i = 0; i < 26; i++) {
    let middle = 0.5 * (low + high);
    if (skyAngle(lut, s, exp(middle), distance) < goal) { low = middle; } else { high = middle; }
  }
  return vec4f(exp(0.5 * (low + high)) - goal, 0.0, 0.0, 1.0);
}`, [skyAngle, lensMap]);

/** Glow of unresolved stars and the dust in front of it, for a direction on the sky. */
export const galaxy = wgsl(/* wgsl */ `
// The noise is stretched very wide here. Easing between its cells hides the straight creases of plain blending.
fn cloudNoise(noise: texture_3d<f32>, s: sampler, p: vec3f) -> vec4f {
  let x = p * 64.0 - 0.5;
  let cell = floor(x);
  let f = x - cell;
  return textureSampleLevel(noise, s, (cell + f * f * (3.0 - 2.0 * f) + 0.5) / 64.0, 0.0);
}

// How much light gets through the dust.
fn dustAt(noise: texture_3d<f32>, s: sampler, d: vec3f) -> f32 {
  let warp = cloudNoise(noise, s, d * 0.21 + 0.13).xyz - 0.5;
  let broad = cloudNoise(noise, s, d * vec3f(0.33, 0.45, 0.33) + warp * 0.16).y;
  let ragged = cloudNoise(noise, s, d * vec3f(1.1, 1.5, 1.1) + warp * 0.5).z;
  let torn = cloudNoise(noise, s, d * 3.7 + warp * 1.1).x;
  return 1.0 - 0.95 * smoothstep(0.50, 0.63, broad + 0.38 * (ragged - 0.5) + 0.20 * (torn - 0.5));
}

fn glowAt(noise: texture_3d<f32>, s: sampler, d: vec3f) -> vec3f {
  let plane = vec3f(${GALACTIC_POLE.join(', ')});
  let height = dot(d, plane);
  let band = exp(-height * height * 7.0);
  let cloud = cloudNoise(noise, s, d * 0.41 + 0.37);
  let fine = cloudNoise(noise, s, d * 1.7 + (cloud.xyz - 0.5) * 0.3).x;
  let warm = vec3f(1.0, 0.60, 0.42);
  let cool = vec3f(0.45, 0.66, 1.0);
  let tint = mix(warm, cool, smoothstep(0.45, 0.75, cloud.w + 0.25 * abs(height)));
  return tint * (0.12 + band) * (0.15 + 1.1 * cloud.x * cloud.x + 0.9 * fine * fine) * dustAt(noise, s, d) * 0.036;
}`);

const starLook = wgsl('var<private> starLight: vec4f;');

/**
 * Places one image of one star. Returns its screen position (-1..1) and its size along and across the
 * stretch, in pixels. density: drawn pixels per window pixel, squared, so stretched pictures keep the same
 * starlight. Size 0 means nothing to draw. Colour and stretch direction are read separately.
 */
export const placeStar = wgslFn(/* wgsl */ `
fn placeStar(
  lens: texture_2d<f32>, lensSampler: sampler, noise: texture_3d<f32>, noiseSampler: sampler,
  star: vec4f, seed: f32, second: f32, eye: vec3f, unit: f32,
  right: vec3f, up: vec3f, forward: vec3f, scale: vec2f, density: f32,
) -> vec4f {
  let nothing = vec4f(0.0);
  let away = star.xyz - eye * unit;
  let d = length(away);
  let straight = away / d;
  let rc = length(eye);
  let hole = -eye / rc;
  let side = straight - hole * dot(hole, straight);
  let sine = max(length(side), 1e-7);
  let angle = atan2(sine, dot(hole, straight));

  // Bend the light, unless the star is in front of the hole.
  let bends = d > 0.5 * rc * unit;
  if (second > 0.5 && !bends) { return nothing; }
  let truth = select(angle, -angle, second > 0.5);
  let row = lensRow(truth, rc);
  let step = 3.0 / ${LENS_SIZE}.0;
  var seen = angle;
  var radial = 1.0;
  if (bends) {
    seen = truth + tableSample(lens, lensSampler, vec2f(row, 0.5)).x;
    let before = tableSample(lens, lensSampler, vec2f(row - step, 0.5)).x;
    let after = tableSample(lens, lensSampler, vec2f(row + step, 0.5)).x;
    let range = 2.0 * step * asinh(3.14159265 / lensScale(rc)) * sqrt(truth * truth + lensScale(rc) * lensScale(rc));
    radial = clamp(1.0 + (after - before) / (2.0 * range), 0.0, 4.0);
  }
  let around = side / sine * select(1.0, -1.0, second > 0.5);
  let ray = cos(seen) * hole + sin(seen) * around;
  let z = dot(ray, forward);
  if (z < 0.05) { return nothing; }
  let spot = vec2f(dot(ray, right), dot(ray, up)) / (z * scale);
  if (any(abs(spot) > vec2f(1.03))) { return nothing; }

  let tangential = min(abs(sin(seen)) / sine, 40.0);
  let base = 0.042 * pow(star.w, 0.85) * pow(max(d, 0.25), -0.6);
  // A few brilliant blue stars stand out from the warm crowd.
  let pick = fract(seed * 0.61803399);
  let blue = pick > 0.88;
  let light = min(base * select(1.0, 2.6, blue), 14.0) * mix(1.0, dustAt(noise, noiseSampler, straight), 0.9);
  // The lens gathers more of the star's light. Capped, so a perfect alignment cannot flash.
  // Stars right behind the camera would focus onto the ring's edge, too finely to size reliably: fade them.
  let behind = 1.0 - second * smoothstep(2.4, 2.9, angle);
  let flux = light * density * min(tangential * radial, 12.0) * behind;
  if (flux < 0.006) { return nothing; }

  // Stars are points, given a slight width so that the lens draws them into short arcs.
  let sharp = 0.62 + 0.55 * smoothstep(0.8, 8.0, light);
  // Squared by hand: pow() of a negative number is undefined.
  let stretch = 0.62 * tangential - 0.2;
  let squeeze = 0.42 * radial;
  let along = min(sqrt(sharp * sharp + stretch * stretch), 16.0);
  let across = sqrt(sharp * sharp + squeeze * squeeze);

  // Mostly warm white and peach, with a few bright blue ones.
  let heat = fract(seed * 0.7548777);
  var tint = mix(vec3f(1.0, 0.42, 0.20), vec3f(1.0, 0.80, 0.62), heat);
  if (blue) { tint = mix(vec3f(0.16, 0.52, 1.0), vec3f(0.45, 0.74, 1.0), heat); }
  let tangent = cross(ray, around * cos(seen) - hole * sin(seen));
  let slope = vec2f(dot(tangent, right), dot(tangent, up)) - vec2f(dot(ray, right), dot(ray, up)) / z * dot(tangent, forward);
  starLight = vec4f(tint * flux * 0.5 / (along * across), atan2(slope.y, slope.x));
  return vec4f(spot, along, across);
}`, [lensMap, galaxy, starLook, tableSample]);

export const readStarLight = wgslFn('fn readStarLight() -> vec4f { return starLight; }', [starLook]);
