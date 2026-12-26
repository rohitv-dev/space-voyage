import { wgsl, wgslFn } from 'three/tsl';
import { FADE_OUT, GLOW, POINT, TINT } from '../../world/brightness';
import { float } from '../wgslNumber';
import { tableSample } from '../floatTables';
import { LENS_SIZE, lensMap } from './sky.wgsl';

const vector = (value: readonly number[]) => `vec3f(${value.map(float).join(', ')})`;
const range = (value: readonly number[]) => value.map(float).join(', ');

const starLight = wgsl('var<private> homeStarLight: vec4f;');

/**
 * Places one image of one of a home's stars, as placeStar does, but with the light, width, colour and fade of
 * placeCellStar, which it equals where the hole bends nothing. star: light-years from the hole, and luminosity.
 * look: heat, and how far it is seen.
 */
export const placeHomeStar = wgslFn(/* wgsl */ `
fn placeHomeStar(
  lens: texture_2d<f32>, lensSampler: sampler, star: vec4f, look: vec4f, second: f32, eye: vec3f, unit: f32,
  right: vec3f, up: vec3f, forward: vec3f, scale: vec2f, density: f32, gain: f32,
) -> vec4f {
  let nothing = vec4f(0.0);
  let away = star.xyz - eye * unit;
  let d = length(away);
  let edge = 1.0 - smoothstep(${range(FADE_OUT)}, d / look.y);
  if (edge <= 0.0) { return nothing; }
  let straight = away / d;
  let rc = length(eye);
  let hole = -eye / rc;
  let side = straight - hole * dot(hole, straight);
  let sine = max(length(side), 1e-7);
  let angle = atan2(sine, dot(hole, straight));
  let bends = d > 0.5 * rc * unit;
  if (second > 0.5 && !bends) { return nothing; }
  let truth = select(angle, -angle, second > 0.5);
  var seen = angle;
  var radial = 1.0;
  if (bends) {
    let row = lensRow(truth, rc);
    let step = 3.0 / ${LENS_SIZE}.0;
    seen = truth + tableSample(lens, lensSampler, vec2f(row, 0.5)).x;
    let before = tableSample(lens, lensSampler, vec2f(row - step, 0.5)).x;
    let after = tableSample(lens, lensSampler, vec2f(row + step, 0.5)).x;
    let span = 2.0 * step * asinh(3.14159265 / lensScale(rc)) * sqrt(truth * truth + lensScale(rc) * lensScale(rc));
    radial = clamp(1.0 + (after - before) / (2.0 * span), 0.0, 4.0);
  }
  let around = side / sine * select(1.0, -1.0, second > 0.5);
  let ray = cos(seen) * hole + sin(seen) * around;
  let z = dot(ray, forward);
  if (z < 0.05) { return nothing; }
  let spot = vec2f(dot(ray, right), dot(ray, up)) / (z * scale);
  if (any(abs(spot) > vec2f(1.03))) { return nothing; }
  let tangential = min(abs(sin(seen)) / sine, 40.0);
  // The lens gathers more of its light. Capped, so a perfect alignment cannot flash. Behind the camera, see placeStar.
  let behind = 1.0 - second * smoothstep(2.4, 2.9, angle);
  let gathered = min(tangential * radial, 12.0) * behind;
  let light = min(${float(GLOW.scale)} * pow(star.w * gain * gathered / (d * d), ${float(GLOW.power)}), ${float(GLOW.most)}) * edge;
  let sharp = ${float(POINT.width)} + ${float(POINT.grow)} * smoothstep(${range(POINT.from)}, light)
    + ${float(POINT.bloom)} * log2(max(light / ${float(POINT.knee)}, 1.0));
  let spread = light * density * 0.5 / (sharp * sharp);
  if (spread < 0.0015) { return nothing; }
  // Only what the lens stretches is wider than a point, and draws into arcs: much longer close to the ring.
  let drawn = 0.62 * max(tangential - 1.0, 0.0);
  let stretch = drawn + 0.9 * max(tangential - 3.0, 0.0);
  let squeeze = 0.42 * max(radial - 1.0, 0.0);
  // No longer than this, as the arcs are drawn straight, and a longer one would leave the ring's curve.
  let along = min(sqrt(sharp * sharp + stretch * stretch), 26.0);
  // The lens shows more of a star as it draws it out, so a longer arc is not as much fainter as it is longer.
  let usual = min(sqrt(sharp * sharp + drawn * drawn), 16.0);
  let more = pow(along / usual, 0.55);
  let thick = sqrt(sharp * sharp + squeeze * squeeze);
  let heat = look.x;
  var tint = mix(${vector(TINT.orange)}, ${vector(TINT.white)}, smoothstep(${range(TINT.toWhite)}, heat));
  tint = mix(tint, ${vector(TINT.blue)}, smoothstep(${range(TINT.toBlue)}, heat));
  let tangent = cross(ray, around * cos(seen) - hole * sin(seen));
  let slope = vec2f(dot(tangent, right), dot(tangent, up)) - vec2f(dot(ray, right), dot(ray, up)) / z * dot(tangent, forward);
  // Its light spreads along the arc.
  homeStarLight = vec4f(tint * spread * more * sharp * sharp / (along * thick), atan2(slope.y, slope.x));
  return vec4f(spot, along, thick);
}`, [lensMap, starLight, tableSample]);

export const readHomeStarLight = wgslFn('fn readHomeStarLight() -> vec4f { return homeStarLight; }', [starLight]);
