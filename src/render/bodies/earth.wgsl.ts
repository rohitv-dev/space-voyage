import { wgsl, wgslFn } from 'three/tsl';
import { AIR } from './visible';
import { common } from './common.wgsl';
import { INPUTS, wgslNumber } from './inputs';

const air = wgsl(/* wgsl */ `
// Colour of lit air. height: that of the star above the horizon there. Blue by day, reddening at dusk.
fn airColour(height: f32) -> vec3f {
  let day = smoothstep(-0.16, 0.30, height);
  let dusk = exp(-(height + 0.02) * (height + 0.02) / 0.012);
  return mix(vec3f(0.27, 0.46, 0.86), vec3f(1.0, 0.44, 0.18), dusk * 0.6) * day;
}

// The thin line of air beyond the edge.
fn airBeyond(m: Meeting, ray: vec3f, sun: vec3f) -> vec3f {
  if (m.middle <= 0.0) { return vec3f(0.0); }
  let pixel = m.pixel * m.middle;
  let height = max(m.miss - 1.0, 0.0);
  // Never thinner than a pixel, but then fainter, so that it neither breaks up nor brightens with distance.
  let thick = 0.0045;
  let wide = max(thick, 0.7 * pixel);
  let fade = 1.0 - smoothstep(0.016, ${wgslNumber(AIR)} - 1.0 + 3.0 * pixel, height);
  let ahead = pow(max(dot(ray, sun), 0.0), 8.0);
  return airColour(dot(m.closest, sun) / max(m.miss, 1e-4)) * thick / wide * exp(-height / wide) * fade * (0.26 + 0.5 * ahead);
}

// Winds a point around a few storms, and says how close it is to one.
fn stormy(p: vec3f, seed: vec3f) -> vec4f {
  var q = p;
  var near = 0.0;
  for (var i = 0; i < 6; i++) {
    let k = f32(i);
    let south = (i & 1) == 1;
    let height = 0.34 + 0.44 * fract(k * 0.618 + seed.x);
    let middle = pointAt(select(height, -height, south), fract(k * 0.7549 + seed.y));
    let size = 0.13 + 0.14 * fract(k * 0.414 + seed.z);
    let away = q - middle;
    let strength = exp(-dot(away, away) / (size * size));
    q = turnAbout(q, middle, select(-2.8, 2.8, south) * strength);
    near = max(near, strength);
  }
  return vec4f(q, near);
}`, [common]);

/** Navy oceans, dusty lands, white cloud and a thin line of air. */
export const earth = wgslFn(/* wgsl */ `
fn earthLight${INPUTS} {
  let m = meetBall(ray, forward, toward, ball, pixelAngle);
  let beyond = airBeyond(m, ray, sun);
  if (m.cover <= 0.0) { return vec4f(beyond * ball.z, 0.0); }
  let p = m.normal;
  let g = m.grain;
  let lit = dot(p, sun);

  // Broad shapes, bent by noise so that they never look like noise.
  let bend = detail(noise, s, p * 0.45 + seed, 0.45 * g);
  let ground = TURN * p + bend.xyz * 0.5;
  let broad = detail(noise, s, ground * 0.62 + seed.yzx, 0.62 * g);
  let middling = detail(noise, s, ground * 2.3 + seed.zxy, 2.3 * g);
  let storm = stormy(p, seed);
  var c = storm.xyz + cross(p, bend.zwx) * 0.45;
  let flow = detail(noise, s, TURN * c * 1.5 + seed.zxy, 1.5 * g);
  c += cross(p, flow.xyz) * 0.2;
  let sky = detail(noise, s, c * vec3f(0.9, 1.6, 0.9) + seed.yxz, 1.6 * g);
  let turned = TURN * c;
  let puff = detail(noise, s, turned * 4.1 + seed, 4.1 * g);
  let puffSunward = detail(noise, s, (turned + TURN * sun * 0.012) * 4.1 + seed, 4.1 * g);

  // Finer and finer, as far as the pixels allow. Land and cloud use different channels. Only gently bent, because
  // strong bends would draw fine noise out into streaks.
  let torn = TURN * p + bend.xyz * 0.3 + TURN * flow.xyz * 0.1;
  let tilted = TURN * torn;
  let f1 = detail(noise, s, torn * 13.0 + seed.yzx, 13.0 * g);
  let f2 = detail(noise, s, tilted * 43.0 + seed.zxy, 43.0 * g);
  let f3 = detail(noise, s, torn * 145.0 + seed, 145.0 * g);
  let f4 = detail(noise, s, tilted * 480.0 + seed.yxz, 480.0 * g);

  let latitude = abs(p.y);
  let height = broad.x + 0.5 * middling.x + 0.22 * f1.x + 0.11 * f2.x + 0.06 * f3.x + 0.03 * f4.x - 0.035;
  let soft = 0.006 + 2.5 * g;
  let land = smoothstep(-soft, soft, height);
  let patches = 1.0 + 0.9 * f1.w + 0.8 * f2.w + 0.7 * f3.w + 0.5 * f4.w;

  let dry = 0.42 + 1.7 * broad.y + 0.9 * middling.y + 0.5 * f1.z + 0.30 * exp(-(latitude - 0.38) * (latitude - 0.38) * 40.0)
    - 0.28 * exp(-latitude * latitude * 40.0);
  let green = mix(vec3f(0.050, 0.066, 0.034), vec3f(0.115, 0.105, 0.055), smoothstep(0.1, 0.5, dry));
  var soil = mix(green, vec3f(0.30, 0.205, 0.125), smoothstep(0.38, 0.78, dry));
  soil = mix(soil, vec3f(0.15, 0.14, 0.12), smoothstep(0.70, 0.86, latitude)) * clamp(patches, 0.4, 1.7);
  let shallow = smoothstep(-0.05, 0.0, height) * vec3f(0.004, 0.024, 0.032);
  let sea = colour * 0.17 * (1.0 + 0.8 * broad.z + 0.5 * middling.z) + shallow;
  let cold = latitude + 0.22 * middling.z + 0.10 * f1.z + 0.05 * f2.z + 0.03 * land;
  let ice = smoothstep(0.915, 0.93 + g, cold);
  var surface = mix(mix(sea, soil, land), vec3f(0.74, 0.79, 0.84) * (1.0 + 0.5 * f1.w + 0.3 * f2.w), ice);

  // Clouds gather at the equator, in the stormy middle latitudes and around storms.
  let belts = 0.07 * exp(-latitude * latitude * 90.0) - 0.07 * exp(-(latitude - 0.36) * (latitude - 0.36) * 40.0)
    + 0.05 * smoothstep(0.50, 0.75, latitude) + 0.13 * storm.w;
  let thick = sky.y + 0.55 * puff.y + 0.34 * f1.y + 0.22 * f2.y + 0.14 * f3.y + 0.08 * f4.y + belts + 0.04;
  var cloud = smoothstep(0.0, 0.40, thick);
  // Thin cloud breaks up into streets and tufts. Thick cloud stays whole.
  cloud *= mix(clamp(0.72 + 2.4 * (puff.z + f1.z + 0.7 * f2.z + 0.5 * f3.z + 0.3 * f4.z), 0.12, 1.0), 1.0, cloud);
  // Fields of small tufts in between, or their average once they are too fine to see.
  let tufts = mix(0.6 * smoothstep(0.05, 0.32, 0.6 * f1.z + 1.1 * f2.y + 0.9 * f3.y + 0.7 * f4.y), 0.12, smoothstep(0.015, 0.06, 43.0 * g));
  cloud = 1.0 - (1.0 - cloud) * (1.0 - tufts * smoothstep(-0.12, 0.20, sky.z + 0.4 * puff.w));
  let relief = clamp(1.0 + 3.0 * (puff.y - puffSunward.y) + 0.5 * f1.y + 0.4 * f2.y + 0.3 * f3.y, 0.6, 1.15);
  surface = mix(surface, vec3f(0.88, 0.90, 0.93) * relief, cloud * 0.93);

  let day = max((lit + 0.07) / 1.07, 0.0);
  let sunset = mix(vec3f(1.0, 0.58, 0.36), vec3f(1.0), smoothstep(-0.05, 0.32, lit));
  var light = surface * sunset * day * SUNLIGHT * mix(0.62, 1.0, smoothstep(0.0, 0.65, m.facing));

  // The sun on the water, spread wide by waves.
  let between = sun - ray;
  let glint = pow(max(dot(p, between / max(length(between), 1e-4)), 0.0), 70.0);
  light += vec3f(1.0, 0.90, 0.76) * glint * 0.035 * (1.0 - land) * (1.0 - ice) * (1.0 - cloud) * smoothstep(0.0, 0.2, lit);

  // More air lies in front of the surface near the edge.
  let haze = 1.0 - exp(-0.10 / (m.facing + 0.10));
  light = light * (1.0 - haze) + airColour(lit) * 0.27 * haze;
  // At night, starlight shows the ground just enough, and the air glows faintly by itself.
  light += surface * vec3f(0.007, 0.011, 0.018) + vec3f(0.004, 0.011, 0.016) * haze;
  return vec4f(mix(beyond, light, m.cover), m.cover) * ball.z;
}`, [air]);
