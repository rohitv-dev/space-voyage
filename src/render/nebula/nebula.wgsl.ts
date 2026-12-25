import { wgsl, wgslFn } from 'three/tsl';
import { KNOTS, THREADS } from '../../world/perseus';
import { volumeDepth } from '../volume.wgsl';
import { BALLS, PILLARS } from './tables';

const parts = wgsl(/* wgsl */ `
// What a form has at a point. glow: light given off for each size crossed. dust: what is taken of the light behind, for
// each size. gap: how far on there is surely nothing, 0 or less inside it. fine: the step to take in it, or near it.
struct NebulaGas { glow: vec3f, dust: f32, gap: f32, fine: f32 }

fn nebNothing() -> NebulaGas { return NebulaGas(vec3f(0.0), 0.0, 1e3, 0.05); }

// Lays one part of a form into the gas. away: how far this point is outside the part.
fn nebAdd(gas: ptr<function, NebulaGas>, glow: vec3f, dust: f32, away: f32, fine: f32) {
  if (away > 0.0) {
    if (away < (*gas).gap) { (*gas).gap = away; (*gas).fine = min((*gas).fine, fine); }
    return;
  }
  (*gas).fine = select(fine, min((*gas).fine, fine), (*gas).gap <= 0.0);
  (*gas).gap = 0.0;
  (*gas).glow += glow;
  (*gas).dust += dust;
}

// A thin thread where noise passes its middle, the thinner the sharper.
fn nebThread(value: f32, sharp: f32) -> f32 {
  let ridge = max(1.0 - sharp * abs(value - 0.5), 0.0);
  return ridge * ridge;
}

// How far detail of this size shows: gone before it is smaller than a pixel, so that nothing shimmers.
fn nebSeen(size: f32, footprint: f32) -> f32 { return 1.0 - smoothstep(0.35 * size, size, footprint); }`);

/**
 * Form 'lobes' (world/etaCarinae.ts): two hollow lobes about the y axis, whose radius goes by the latitude, a ragged skirt
 * in the equator, a glow in the middle and a faint shell of debris far outside.
 */
const lobes = wgsl(/* wgsl */ `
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
  let waist = 1.0 - smoothstep(0.3, 0.95, abs(dir.y));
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

/**
 * Form 'bicone' (world/redRectangle.ts): the thin walls of two cones along the y axis, brighter along rings, which seen
 * from the side are rungs; a dark flared ring of dust in the equator, and a glow above and below it.
 */
const bicone = wgsl(/* wgsl */ `
fn nebulaBicone(
  noise: texture_3d<f32>, s: sampler, p: vec3f, ray: vec3f, foot: f32, cone: vec4f, wall: vec4f, ring: vec4f, core: vec4f,
  middle: vec3f, mid: vec3f, outer: vec3f, soot: vec3f, seed: vec3f,
) -> NebulaGas {
  var gas = nebNothing();
  let a = abs(p.y);
  let rho = max(length(p.xz), 1e-4);
  let r = length(p);
  let lit = 0.1 + 1.0 / (1.0 + (a / 0.25) * (a / 0.25));

  // The walls. They start a little off the axis, at the ring's inner edge.
  let slant = mix(cone.x, cone.y, smoothstep(0.0, cone.z, a));
  let lean = sqrt(1.0 + slant * slant);
  let d = (rho - ring.x - a * slant) / lean;
  let h = wall.x + wall.y * a;
  let reach = 1.6 * h;
  if (abs(d) < reach && a < 1.3) {
    let way = p.xz / rho;
    let normal = vec3f(way.x, -sign(p.y) * slant, way.y) / lean;
    let facing = dot(ray, normal);
    // Read where the ray meets the wall's middle.
    let q = p - ray * clamp(d / select(facing, 1e-3, abs(facing) < 1e-3), -4.0 * h, 4.0 * h);
    let round = q.xz / max(length(q.xz), 1e-4);
    let along = abs(q.y);
    // Streaks that run out along the wall.
    let streak = textureSampleLevel(noise, s, vec3f(round * 0.9, along * 0.35 + select(0.0, 0.5, q.y < 0.0)) + seed, 0.0);
    let grain = textureSampleLevel(noise, s, q * 2.2 + seed.yzx, 0.0);
    // Rungs: closer together near the middle, each a little uneven and not all as bright.
    let u = wall.z * pow(max(along, 1e-4), 0.7) + 0.18 * (streak.y - 0.5);
    let each = textureSampleLevel(noise, s, vec3f(floor(u) * 0.173 + select(0.11, 0.57, q.y < 0.0), 0.29, 0.83) + seed.zxy, 0.0);
    let off = (fract(u) - 0.5) / 0.19;
    // Gone to their mean before they are closer than pixels.
    let seen = nebSeen(0.5 * pow(max(along, 0.02), 0.3) / (0.7 * wall.z), foot);
    // The far wall's are kept dim, or each would close into a ring and the X would read as a stack of hoops.
    let rung = mix(0.3, exp(-off * off) * (0.4 + 1.4 * smoothstep(0.3, 0.7, each.x)), seen) * smoothstep(0.04, 0.12, along)
      * mix(1.0, 0.2, smoothstep(-0.15, 0.35, facing)) * (1.0 - smoothstep(0.65, 1.0, along + 0.3 * (streak.z - 0.5)));
    // Where the ray only grazes the wall it shines along its whole length: the two arms of the X.
    let edge = 1.0 + 11.0 * exp(-facing * facing / 0.035);
    let torn = (0.55 + 0.9 * smoothstep(0.32, 0.68, streak.x)) * (1.0 + 0.8 * (grain.x - 0.5) * nebSeen(0.06, foot));
    // The arms reach on beyond the last rung.
    let ends = 1.0 - smoothstep(0.8, 1.25, along + 0.3 * (streak.z - 0.5));
    let w = (1.0 - smoothstep(0.2 * h, reach, abs(d))) * ends * (1.0 - smoothstep(1.2, 1.3, a));
    let far = mix(mid, outer, smoothstep(0.2, 0.8, along));
    let colour = mix(middle, far, smoothstep(0.04, 0.32, length(q)));
    let glow = wall.w * (lit * (0.14 + cone.w * rung) + 0.13 * sqrt(lit) * (edge - 1.0)) * torn * w / h * 0.04;
    nebAdd(&gas, colour * glow, 0.25 * w, 0.0, 0.6 * h);
  } else {
    // The slant grows outwards, so the way to the wall is taken short.
    nebAdd(&gas, vec3f(0.0), 0.0, max(0.6 * (abs(d) - reach), a - 1.3), 0.6 * h);
  }

  // Thin gas filling the cones, in upright curtains, which joins the arms and the rungs into one body.
  if (d < 0.0 && a < 1.0) {
    let curtain = textureSampleLevel(noise, s, vec3f(p.x * 2.6, p.y * 0.45, p.z * 2.6) + seed.yxz, 0.0);
    let thin = (0.2 + 1.8 * smoothstep(0.4, 0.68, curtain.x)) * (1.0 - smoothstep(0.55, 1.0, a)) * smoothstep(0.0, 0.05, -d);
    let tint = mix(middle * 0.8, mid, smoothstep(0.08, 0.45, a));
    nebAdd(&gas, tint * (0.3 * thin / (1.0 + a * a / 0.09)), 0.0, 0.0, 0.05);
  }

  // The dust ring, thicker further out.
  let thick = ring.z * (0.4 + 1.2 * rho / ring.y);
  let outside = max(max(a - 1.5 * thick, rho - 1.3 * ring.y), 0.5 * ring.x - rho);
  if (outside <= 0.0) {
    let clumps = textureSampleLevel(noise, s, p * 7.0 + seed, 0.0);
    let body = (1.0 - smoothstep(0.5 * thick, 1.5 * thick, a)) * smoothstep(0.5 * ring.x, ring.x, rho)
      * (1.0 - smoothstep(0.6 * ring.y, ring.y * (0.7 + 0.6 * clumps.x), rho));
    let dust = ring.w / (2.0 * ring.z) * body * (0.5 + clumps.y);
    // Its faces catch a little of the light.
    nebAdd(&gas, soot * (0.2 * lit * dust * smoothstep(0.3, 1.2, a / thick)), dust, 0.0, 0.4 * ring.z);
  } else {
    nebAdd(&gas, vec3f(0.0), 0.0, 0.7 * outside, 0.4 * ring.z);
  }

  // The glow of dust lit from the middle, above and below the ring.
  let apart = length(vec2f(rho, a - core.y));
  if (apart < 3.0 * core.z) {
    nebAdd(&gas, middle * (core.x * exp(-apart * apart / (core.z * core.z)) / core.z), 0.0, 0.0, 0.35 * core.z);
  } else {
    nebAdd(&gas, vec3f(0.0), 0.0, apart - 3.0 * core.z, 0.35 * core.z);
  }
  return gas;
}`, [parts]);

/**
 * Form 'shells' (world/apep.ts): four thin shells about the y axis, each a little larger once round it, so that seen
 * along it they are turns of a spiral. They end short of the poles, a cone cuts a round hole through all of them, and
 * the rims of both are bright. A pinwheel winds in the middle, and faint wisps lie outside.
 */
const shells = wgsl(/* wgsl */ `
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
    for (var k = 0; k < 4; k++) {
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

/**
 * Form 'cocoon' (world/glimpse17775.ts): a ball of thick gas, its uneven skin mottled with bright and dark cells, and a
 * glowing haze within that is clear round the middle.
 */
const cocoon = wgsl(/* wgsl */ `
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

/**
 * Form 'dustdisc' (world/pds70.ts): a thin flared disc of dust round the y axis, lit by the star in its middle, so that its
 * faces are brighter than its middle layer and its near side brightest: a small inner disc, a wide gap and a broad ring.
 */
const dustdisc = wgsl(/* wgsl */ `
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
  let rough = (0.35 + 1.5 * smoothstep(0.34, 0.66, clumps.x)) * ringlets * (1.0 + 0.9 * toC2 * toC2);
  // In the gap: the wakes the two planets wind behind and ahead of them.
  let angle = atan2(way.z, way.x);
  var wake = 0.0;
  // Clear close by each planet, so that from there it is seen against the dark.
  var clear = 1.0;
  let planets = array<vec2f, 2>(matter.yz, born.xy);
  for (var i = 0; i < 2; i++) {
    let at = planets[i];
    let orbit = length(at);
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
  if (along > 0.0) {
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

/**
 * Form 'stream' (world/wasp12.ts), turning with a planet at x = 1 round a star at the middle: air puffed round the planet,
 * a stream that leaves its near side and bends forward and in, and the ring of gas that it feeds, streaked along the way
 * round and brightest where the stream strikes it.
 */
const stream = wgsl(/* wgsl */ `
fn nebulaStream(
  noise: texture_3d<f32>, s: sampler, p: vec3f, shape: vec4f, flow: vec4f, disc: vec4f,
  hot: vec3f, inner: vec3f, outer: vec3f, air: vec3f, seed: vec3f,
) -> NebulaGas {
  var gas = nebNothing();
  let rho = max(length(p.xz), 1e-4);
  // The angle on from the planet, the way it goes.
  let phi = atan2(-p.z, p.x);

  // The ring.
  let h = disc.y;
  let beside = max(abs(rho - shape.z) - 2.2 * shape.w, abs(p.y) - 3.0 * h);
  if (beside <= 0.0) {
    let way = p.xz / rho;
    let broad = textureSampleLevel(noise, s, vec3f(way * 0.7, rho * 2.0) + seed, 0.0);
    let fine = textureSampleLevel(noise, s, vec3f(way * 0.7 + (broad.yz - 0.5) * 0.15, rho * 7.0 + (broad.w - 0.5) * 0.4) + seed.zyx, 0.0);
    let band = (rho - shape.z - 0.08 * (broad.x - 0.5)) / shape.w;
    let since = fract((phi - flow.x) / 6.2831853) * 6.2831853;
    let knock = (since - 6.2831853 * step(3.14159265, since)) / 0.22;
    let up = p.y / h;
    let much = exp(-band * band * 1.2 - up * up) * smoothstep(shape.z - 2.2 * shape.w, shape.z - 0.8 * shape.w, rho)
      * (0.25 + 1.6 * smoothstep(0.35, 0.68, fine.x)) * (0.6 + 0.8 * broad.y)
      * (0.55 + 0.6 * exp(-since / 2.0) * smoothstep(0.0, 0.3, since) + 1.5 * exp(-knock * knock))
      * (0.35 + 1.3 * smoothstep(-0.5, 0.9, sin(2.0 * phi + 34.0 * rho + 3.0 * (broad.z - 0.5))));
    nebAdd(&gas, mix(inner, outer, smoothstep(-0.9, 0.9, band)) * (disc.x * much / (1.77 * h)), 0.35 * much / h, 0.0, 0.6 * h);
  } else {
    nebAdd(&gas, vec3f(0.0), 0.0, beside, 0.6 * h);
  }

  // The stream: a bent line of short pieces from the planet's near side in to the ring.
  let away = max(max(shape.z - 0.15 - rho, rho - shape.y - 0.12), abs(p.y) - 0.15);
  if (away <= 0.0) {
    var near = 1e3;
    var along = 0.0;
    var last = vec2f(shape.y, 0.0);
    for (var i = 1; i <= 7; i++) {
      let u = f32(i) / 7.0;
      let angle = flow.x * u * u;
      let to = (shape.y + (shape.z - shape.y) * u) * vec2f(cos(angle), -sin(angle));
      let piece = to - last;
      let f = clamp(dot(p.xz - last, piece) / dot(piece, piece), 0.0, 1.0);
      let d = length(vec3f(p.xz - last - piece * f, p.y).xzy);
      if (d < near) { near = d; along = (f32(i) - 1.0 + f) / 7.0; }
      last = to;
    }
    let lumps = textureSampleLevel(noise, s, p * 5.0 + seed.yxz, 0.0);
    let width = mix(flow.y, flow.z, along) * (0.7 + 0.6 * lumps.x);
    let off = near / width;
    if (off < 2.5) {
      let much = exp(-off * off) * (0.4 + 1.2 * smoothstep(0.3, 0.7, lumps.y)) * (1.0 - smoothstep(0.75, 1.0, along));
      nebAdd(&gas, hot * (flow.w * mix(1.5, 0.7, along) * much / (1.77 * width)), 0.3 * much / width, 0.0, 0.012);
    } else {
      nebAdd(&gas, vec3f(0.0), 0.0, 0.6 * (near - 2.5 * width), 0.012);
    }
  } else {
    nebAdd(&gas, vec3f(0.0), 0.0, away, 0.012);
  }

  // Air puffed out round the planet, most towards the star.
  let round = vec3f((p.x - 1.0) / 1.2, p.y, p.z);
  let far = length(round);
  if (far < 2.5 * disc.z) {
    let torn = textureSampleLevel(noise, s, p * 8.0 + seed.zxy, 0.0);
    let out = far / (disc.z * (0.3 + 1.4 * torn.x));
    let lit = 0.3 + 0.7 * smoothstep(shape.x, -shape.x, p.x - 1.0);
    let streak = smoothstep(0.35, 0.65, textureSampleLevel(noise, s, p * vec3f(5.0, 26.0, 26.0) + seed, 0.0).x);
    nebAdd(&gas, air * (disc.w * lit * (0.25 + 1.5 * streak) * exp(-out * out) / (1.77 * disc.z)), 0.0, 0.0, 0.35 * disc.z);
  } else {
    nebAdd(&gas, vec3f(0.0), 0.0, far - 2.5 * disc.z, 0.35 * disc.z);
  }
  return gas;
}`, [parts]);

/**
 * Form 'towers' (world/pillars.ts): pillars of dark gas, each a chain of knots made ragged by noise, whose faces towards
 * the light above and behind have golden rims and let off wisps, before a glow far behind. x is to the right and z towards
 * the Sun, so that from home they look as photographed; they stand at different depths, and part when flown among.
 */
const towers = wgsl(/* wgsl */ `
// How far p is outside the pillars before their ragged edge, about, and which way is out. ends and balls: see tables.ts.
fn nebTowers(ends: texture_2d<f32>, balls: texture_2d<f32>, p: vec3f) -> vec4f {
  var d = 1e3;
  var out = vec3f(0.0, 1.0, 0.0);
  var i = 0;
  // The nearest that a pillar left out can be: it shortens a step no more than that pillar would.
  var left = 1e3;
  for (var k = 0; k < ${PILLARS.length}; k++) {
    let ball = textureLoad(balls, vec2i(k, ${BALLS.pillars}), 0);
    let next = i32(textureLoad(balls, vec2i(k, ${BALLS.pillarEnds}), 0).x);
    // A pillar whose ball is further than what is already near, or too far to show here, changes nothing.
    let gap = length(p - ball.xyz) - ball.w;
    if (gap > min(d, 0.45) + 0.035) { left = min(left, gap); i = next; continue; }
    for (; i < next; i += 2) {
      let a = textureLoad(ends, vec2i(i, 0), 0);
      let b = textureLoad(ends, vec2i(i + 1, 0), 0);
      let e = b.xyz - a.xyz;
      let q = p - a.xyz;
      let t = clamp(dot(q, e) / dot(e, e), 0.0, 1.0);
      // A little flattened, so that none is a tube.
      let v = (q - e * t) * vec3f(1.0, 1.0, 1.3);
      let l = max(length(v), 1e-4);
      let s = l - mix(a.w, b.w, t);
      let h = clamp(0.5 + 0.5 * (d - s) / 0.035, 0.0, 1.0);
      if (h > 0.0) {
        out = mix(out, v / l, h);
        d = mix(d, s, h) - 0.035 * h * (1.0 - h);
      }
    }
  }
  return vec4f(out, min(d, left));
}

fn nebulaTowers(
  noise: texture_3d<f32>, s: sampler, ends: texture_2d<f32>, balls: texture_2d<f32>, p: vec3f, foot: f32, more: vec4f,
  rust: vec3f, tan: vec3f, gold: vec3f, rimmed: vec3f, seed: vec3f,
) -> NebulaGas {
  var gas = nebNothing();
  // The glow of the gas far behind them.
  let slab = abs(p.z + 1.05) - 0.25;
  let wide = (p.x * p.x + (p.y - 0.1) * (p.y - 0.1)) / 1.5;
  if (slab <= 0.0 && wide < 2.2) {
    let torn = textureSampleLevel(noise, s, p * 0.8 + seed.yzx, 0.0);
    let much = exp(-wide * 1.3) * (-slab / 0.25) * (0.3 + 0.7 * smoothstep(0.25, 0.75, torn.x)) * (1.0 - smoothstep(1.3, 2.2, wide));
    let tint = mix(rimmed * vec3f(0.65, 0.65, 1.0), rimmed, smoothstep(0.4, 0.65, torn.y));
    nebAdd(&gas, tint * (much * more.w), much * 0.5, 0.0, 0.06);
  } else {
    nebAdd(&gas, vec3f(0.0), 0.0, max(slab, 0.05), 0.06);
  }

  let box = max(max(abs(p.x + 0.02) - 0.75, abs(p.y + 0.35) - 1.15), abs(p.z) - 0.95);
  if (box > 0.0) {
    nebAdd(&gas, vec3f(0.0), 0.0, box + 0.02, 0.02);
    return gas;
  }
  let near = nebTowers(ends, balls, p);
  // Their feet dissolve.
  var d = near.w + 0.3 * smoothstep(-0.8, -1.15, p.y);
  if (d > 0.13) {
    nebAdd(&gas, vec3f(0.0), 0.0, 0.7 * (d - 0.13) + 0.005, 0.014);
    return gas;
  }
  let big = textureSampleLevel(noise, s, p * vec3f(1.7, 1.1, 1.7) + seed, 0.0);
  let mid = textureSampleLevel(noise, s, p * vec3f(4.6, 3.4, 4.6) + seed.zxy + vec3f(big.y - 0.5, big.z - 0.5, 0.0) * 0.3, 0.0);
  let fine = textureSampleLevel(noise, s, p * vec3f(13.0, 9.0, 13.0) + seed.yzx + vec3f(mid.y - 0.5, 0.0, mid.z - 0.5) * 0.4, 0.0);
  let seen = nebSeen(0.035, foot);
  d += 0.09 * (big.x - 0.5) + 0.07 * (mid.x - 0.5) + 0.035 * (fine.x - 0.5) * seen;
  // How far it faces the light above and behind, and how far the Sun's side.
  let face = clamp(dot(near.xyz, vec3f(0.14, 0.93, -0.33)) * 0.8 + 0.2 + 1.4 * (mid.w - 0.5) + 0.8 * (fine.w - 0.5) * seen, 0.0, 1.0);
  let side = clamp(dot(near.xyz, vec3f(-0.49, 0.49, 0.72)) + 1.2 * (mid.y - 0.5), 0.0, 1.0);
  let dusk = rust * vec3f(0.18, 0.19, 0.45);
  if (d < 0.0) {
    let depth = smoothstep(0.0, 0.05, -d);
    var colour = mix(dusk, rust, smoothstep(0.38, 0.64, big.w) * (0.25 + 0.75 * side));
    colour = mix(colour, tan, side * smoothstep(0.45, 0.7, mid.z) * 0.6);
    colour *= 0.55 + 0.9 * mix(0.5, smoothstep(0.3, 0.7, fine.y), seen);
    colour = mix(colour, gold, 0.85 * face * face * face * (1.0 - depth) * smoothstep(0.3, 0.65, fine.z));
    colour = mix(colour, dusk, depth * 0.7);
    // Thick enough to hide what is behind: what it gives off is what is seen of its surface.
    let dense = 40.0 * smoothstep(0.0, 0.025, -d) * (0.5 + fine.z) + 4.0;
    nebAdd(&gas, colour * dense, dense, 0.0, 0.012);
  } else {
    // Wisps boiling off, the bright rim of the lit faces and a haze above them.
    let veil = (1.0 - smoothstep(0.0, 0.075, d)) * smoothstep(0.42, 0.72, mid.z + 0.5 * (fine.z - 0.5));
    let rim = exp(-(d / 0.014) * (d / 0.014)) * smoothstep(0.45, 0.9, face);
    let haze = 1.0 - smoothstep(0.0, 0.09, d);
    let dense = veil * more.x;
    let light = mix(rust, tan, side) * (dense * 0.55) + gold * (rim * more.y) + rimmed * (haze * haze * smoothstep(0.35, 0.9, face) * more.z);
    // Past the rim the haze is smooth, and takes longer steps.
    nebAdd(&gas, light, dense, 0.0, 0.012 + 0.012 * smoothstep(0.025, 0.08, d));
  }
  return gas;
}

// Young stars in and about them, too small to be found by steps: xyz where, w how bright. Below 0: one still wrapped in
// gas, which glows red. All imagined.
fn nebulaYoung(eye: vec3f, ray: vec3f, pixel: f32, through: f32) -> vec3f {
  var stars = array<vec4f, 11>(
    vec4f(-0.6, 0.45, 0.1, 1.0), vec4f(-0.13, 0.62, -0.2, 0.5), vec4f(-0.12, 0.28, -0.55, 0.8), vec4f(-0.29, 0.95, 0.2, 0.4),
    vec4f(0.28, 0.82, -0.8, 0.3), vec4f(0.45, -0.55, 0.7, 0.25), vec4f(-0.45, -0.62, 0.35, 0.3), vec4f(0.62, 0.1, -0.2, 0.25),
    vec4f(-0.1, -0.2, 0.75, 0.12), vec4f(0.17, 0.45, -0.3, 0.15), vec4f(0.18, 0.41, 0.17, -0.35),
  );
  var light = vec3f(0.0);
  for (var i = 0; i < 11; i++) {
    let star = stars[i];
    let far = max(dot(star.xyz - eye, ray), 0.0);
    let miss = length(eye + ray * far - star.xyz);
    let width = max(select(0.008, 0.02, star.w < 0.0), 2.0 * pixel * far);
    // Behind what was seen, only what gets through it.
    let hid = select(1.0, through, volumeDepth > 0.0 && far > volumeDepth);
    let spot = 1.2 * exp(-(miss / width) * (miss / width)) + 0.06 * exp(-miss / (3.0 * width));
    light += select(vec3f(1.0, 0.86, 0.74), vec3f(1.0, 0.12, 0.05), star.w < 0.0) * (abs(star.w) * spot * hid);
  }
  return light;
}`, [parts, volumeDepth]);

/**
 * Form 'threads' (world/perseus.ts): thin bent threads of glowing gas round a galaxy, and a faint torn haze among them.
 * The threads are far thinner than a step, so each is worked out along the whole ray (nebulaThreads); only the haze is
 * stepped through.
 */
const threads = wgsl(/* wgsl */ `
fn nebulaHaze(noise: texture_3d<f32>, s: sampler, p: vec3f, shape: vec4f, tint: vec3f, seed: vec3f) -> NebulaGas {
  var gas = nebNothing();
  let r = length(p);
  if (r < 1.1) {
    let broad = textureSampleLevel(noise, s, p * 1.3 + seed, 0.0);
    let torn = textureSampleLevel(noise, s, p * 4.0 + vec3f(broad.y, 0.0, broad.z) * 0.3 + seed.zyx, 0.0);
    let much = exp(-(r / shape.w) * (r / shape.w)) * smoothstep(0.4, 0.7, broad.x) * (0.2 + 1.8 * smoothstep(0.45, 0.7, torn.y))
      * (1.0 - smoothstep(0.8, 1.1, r));
    nebAdd(&gas, tint * (shape.z * much), 0.0, 0.0, 0.05);
  } else {
    nebAdd(&gas, vec3f(0.0), 0.0, r - 1.1, 0.05);
  }
  return gas;
}

// The light of the threads along one ray: rgb, and w how far off the brightest is. A thread seen thinner than a pixel is
// spread over one, so that it does not shimmer.
fn nebulaThreads(
  noise: texture_3d<f32>, s: sampler, knots: texture_2d<f32>, balls: texture_2d<f32>, eye: vec3f, ray: vec3f, pixel: f32,
  shape: vec4f, inner: vec3f, outer: vec3f,
) -> vec4f {
  var light = vec3f(0.0);
  var brightest = 0.0;
  var off = -1.0;
  for (var i = 0; i < ${THREADS.length}; i++) {
    let ball = textureLoad(balls, vec2i(i, ${BALLS.threads}), 0);
    let toBall = ball.xyz - eye;
    let ahead = max(dot(toBall, ray), 0.0);
    if (length(toBall - ray * ahead) > ball.w + 0.045 + 4.0 * pixel * ahead) { continue; }
    var best = 0.0;
    var spot = vec3f(0.0);
    var there = 0.0;
    var b = textureLoad(knots, vec2i(0, i), 0);
    for (var j = 0; j < ${KNOTS - 1}; j++) {
      let a = b;
      b = textureLoad(knots, vec2i(j + 1, i), 0);
      let e = b.xyz - a.xyz;
      let w = eye - a.xyz;
      let along = dot(ray, e);
      let long = max(dot(e, e), 1e-8);
      var v = clamp((dot(e, w) - along * dot(ray, w)) / max(long - along * along, 1e-7), 0.0, 1.0);
      let far = max(dot(a.xyz + e * v - eye, ray), 0.0);
      v = clamp(dot(eye + ray * far - a.xyz, e) / long, 0.0, 1.0);
      let at = a.xyz + e * v;
      let d = length(eye + ray * far - at);
      let width = max(shape.x, 1.3 * pixel * far);
      let soft = d / (6.0 * shape.x);
      let lum = mix(a.w, b.w, v) * (shape.x / width * exp(-(d / width) * (d / width)) + 0.13 * exp(-soft * soft))
        * smoothstep(0.004, 0.04, far);
      if (lum > best) { best = lum; spot = at; there = far; }
    }
    if (best > 0.002) {
      // Clumps along it.
      let small = textureSampleLevel(noise, s, spot * 5.0, 0.0);
      let broad = textureSampleLevel(noise, s, spot * 3.0 + vec3f(0.5, 0.0, 0.0), 0.0);
      let knot = textureSampleLevel(noise, s, spot * 19.0, 0.0);
      let much = best * (0.15 + 1.4 * smoothstep(0.35, 0.7, small.x) + 1.6 * smoothstep(0.62, 0.8, knot.x)) * (0.15 + 1.8 * smoothstep(0.35, 0.7, broad.y));
      let warm = mix(inner, vec3f(1.0, 0.55, 0.42), smoothstep(0.5, 0.75, knot.y));
      light += mix(warm, outer, smoothstep(0.15, 0.8, length(spot))) * (shape.y * much);
      if (much > brightest) { brightest = much; off = there; }
    }
  }
  return vec4f(light, off);
}`, [parts]);

/**
 * Form 'blister' (world/orion.ts): a lumpy hollow in the face of a dark cloud, open towards z, its wall glowing and
 * brightest round the stars in its middle; a wider faint loop to the south, and a dark bay of dust that reaches in from
 * the east (-x), in front.
 */
const blister = wgsl(/* wgsl */ `
fn nebulaBlister(
  noise: texture_3d<f32>, s: sampler, p: vec3f, ray: vec3f, foot: f32, shape: vec4f, inner: vec3f, mid: vec3f, rim: vec3f,
  soot: vec3f, seed: vec3f,
) -> NebulaGas {
  var gas = nebNothing();
  // Two walls: the bright hollow round the stars, and the faint loop.
  for (var k = 0; k < 2; k++) {
    let centre = select(vec3f(0.0, 0.0, 0.2), vec3f(0.12, -0.3, 0.25), k == 1);
    let size = select(shape.x, 1.8 * shape.x, k == 1);
    let h = shape.y * select(1.0, 1.3, k == 1);
    let apart = p - centre;
    let r = max(length(apart), 1e-4);
    let dir = apart / r;
    let big = textureSampleLevel(noise, s, dir * 0.8 + seed, 0.0);
    let small = textureSampleLevel(noise, s, dir * 2.4 + seed.zyx, 0.0);
    let d = r - size * (1.0 + 0.5 * (big.x - 0.5) + 0.25 * (small.x - 0.5));
    if (abs(d) >= 2.0 * h || dir.z > 0.65) {
      nebAdd(&gas, vec3f(0.0), 0.0, max(0.5 * (abs(d) - 2.0 * h), 0.03), 0.6 * h);
      continue;
    }
    // Read where the ray meets the wall's middle, or it smears into streaks.
    let facing = dot(ray, dir);
    let q = p - ray * clamp(d / select(facing, select(0.3, -0.3, facing < 0.0), abs(facing) < 0.3), -3.0 * h, 3.0 * h);
    let cells = textureSampleLevel(noise, s, q * 2.0 + seed.yzx + (big.yzw - 0.5) * 0.4, 0.0);
    let fine = textureSampleLevel(noise, s, q * 6.0 + (cells.yzw - 0.5) * 0.35, 0.0);
    let torn = (0.25 + 1.5 * smoothstep(0.32, 0.7, cells.x)) * (1.0 + 1.1 * (smoothstep(0.3, 0.7, fine.x) - 0.5) * nebSeen(0.04, foot));
    let near = length(q);
    var colour = mix(inner, mid, smoothstep(0.08, 0.38, near + 0.2 * (cells.y - 0.5)));
    colour = mix(colour, rim, smoothstep(0.4, 0.75, near));
    let w = (1.0 - smoothstep(0.2 * h, 2.0 * h, abs(d))) * (1.0 - smoothstep(0.3, 0.65, dir.z));
    let lit = select(0.08 + 1.8 / (1.0 + (near / 0.22) * (near / 0.22)), 0.07, k == 1);
    nebAdd(&gas, colour * (shape.z * lit * torn * w / (2.0 * h) * 0.5), 0.6 * w * torn, 0.0, 0.6 * h);
  }
  // The dark bay, ragged.
  let start = vec3f(-0.62, 0.26, 0.2);
  let piece = vec3f(0.56, -0.19, -0.06);
  let along = clamp(dot(p - start, piece) / dot(piece, piece), 0.0, 1.0);
  let off = length(p - start - piece * along);
  let width = mix(0.28, 0.07, along);
  if (off < 1.8 * width) {
    let lumps = textureSampleLevel(noise, s, p * 4.0 + seed.zxy, 0.0);
    let body = 1.0 - smoothstep(0.5, 1.2, off / width + 1.8 * (lumps.x - 0.5));
    nebAdd(&gas, soot * (body * 0.6), shape.w * body, 0.0, 0.025);
  } else {
    nebAdd(&gas, vec3f(0.0), 0.0, off - 1.8 * width, 0.025);
  }
  return gas;
}`, [parts]);

/**
 * Follows one ray through a nebula (world/nebula.ts). eye and ray are in its axes, lengths in its sizes, y the axis of
 * symmetry. pixel: the angle one covers, in radians. form: its number in NEBULA_FORMS, whose numbers and tints these are.
 * Empty space is leapt over. The number of steps is bounded: when they run short, they grow longer. Returns light, and
 * how much of what lies behind shows through.
 */
export const traceNebula = wgslFn(/* wgsl */ `
fn traceNebula(
  noise: texture_3d<f32>, s: sampler, ends: texture_2d<f32>, knots: texture_2d<f32>, balls: texture_2d<f32>,
  eye: vec3f, ray: vec3f, pixel: f32, jitter: f32, maxSteps: f32, hidden: vec4f,
  form: f32, bound: f32, seed: vec3f, halo: vec4f, n0: vec4f, n1: vec4f, n2: vec4f, n3: vec4f,
  t0: vec3f, t1: vec3f, t2: vec3f, t3: vec3f, t4: vec3f,
) -> vec4f {
  volumeDepth = -1.0;
  let dark = vec4f(0.0, 0.0, 0.0, 1.0);
  if (dot(ray, hidden.xyz) > hidden.w) { return dark; }
  let b = dot(eye, ray);
  // From the middle to the ray's nearest point. Not dot(eye, eye) - b * b, whose figures run out while the cloud is small.
  let across = eye - ray * b;
  let miss = dot(across, across);
  let under = bound * bound - miss;
  var light = vec3f(0.0);
  var through = 1.0;
  var depth = vec2f(0.0);
  let inside = under > 0.0 && -b + sqrt(under) > 0.0;
  if (inside) {
    let end = -b + sqrt(under);
    var t = max(-b - sqrt(under), 0.0);
    var steps = 0.0;
    var fresh = true;
    while (t < end && steps < maxSteps) {
      steps += 1.0;
      let p = eye + ray * t;
      // What would take the rest of the ray to its end.
      let rest = (end - t) / max(maxSteps - steps, 1.0);
      var gas: NebulaGas;
      // One branch for each form.
      if (form < 0.5) { gas = nebulaLobes(noise, s, p, ray, pixel * t, n0, n1, n2, n3, t0, t1, t2, t3, seed); }
      else if (form < 1.5) { gas = nebulaBicone(noise, s, p, ray, pixel * t, n0, n1, n2, n3, t0, t1, t2, t3, seed); }
      else if (form < 2.5) { gas = nebulaShells(noise, s, p, pixel * t, rest, n0, n1, n2, n3, t0, t1, t2, t3, seed); }
      else if (form < 3.5) { gas = nebulaCocoon(noise, s, p, ray, pixel * t, n0, n1, t1, t2, t3, seed); }
      else if (form < 4.5) { gas = nebulaDisc(noise, s, p, ray, pixel * t, n0, n1, n2, n3, t0, t1, seed); }
      else if (form < 5.5) { gas = nebulaStream(noise, s, p, n0, n1, n2, t0, t1, t2, t3, seed); }
      else if (form < 6.5) { gas = nebulaTowers(noise, s, ends, balls, p, pixel * t, n0, t0, t1, t2, t3, seed); }
      else if (form < 7.5) { gas = nebulaHaze(noise, s, p, n0, t2, seed); }
      else { gas = nebulaBlister(noise, s, p, ray, pixel * t, n0, t0, t1, t2, t3, seed); }
      // A ray that grazes a part must not spend all its steps beside it and never see what is behind.
      if (gas.gap > 0.0) {
        t += max(max(gas.gap, 0.5 * gas.fine), 0.7 * rest);
        fresh = true;
        continue;
      }
      let dt = max(gas.fine, rest);
      // Coming out of empty space, each pixel starts at its own depth, or the steps would show as rings.
      if (fresh) {
        fresh = false;
        t += dt * jitter;
        continue;
      }
      let taken = gas.dust * dt;
      let reach = select(dt, (1.0 - exp(-taken)) / max(gas.dust, 1e-6), taken > 1e-4);
      let gain = gas.glow * (reach * through);
      light += gain;
      depth += vec2f(t, 1.0) * (gain.r + gain.g + gain.b);
      through *= exp(-taken);
      if (through < 0.02) { through = 0.0; break; }
      t += dt;
    }
  }
  // The soft glow round it all, worked out along the whole ray.
  let front = smoothstep(-halo.x, halo.x, -b);
  light += t4 * (halo.y * exp(-miss / (halo.x * halo.x)) * front * (0.5 + 0.5 * through));
  if (depth.y > 1e-7) { volumeDepth = depth.x / depth.y; }
  if (form < 0.5) { light += nebulaPoint(miss, -b, pixel, through, n3.y); }
  if (form > 3.5 && form < 4.5) { light += nebulaBorn(eye, ray, pixel, n2, n3, t2, t3); }
  if (inside && form > 6.5 && form < 7.5) {
    let fine = nebulaThreads(noise, s, knots, balls, eye, ray, pixel, n0, t0, t1);
    // Past frames follow the threads where they are the brighter.
    if (fine.w >= 0.0 && dot(fine.rgb, vec3f(1.0)) > depth.y) { volumeDepth = fine.w; }
    light += fine.rgb;
  }
  if (form > 5.5 && form < 6.5) { light += nebulaYoung(eye, ray, pixel, through); }
  // The brightest parts level off short of white, so that their colour shows.
  let peak = max(light.r, max(light.g, light.b));
  let over = max(peak - 0.5, 0.0);
  light *= (min(peak, 0.5) + over / (1.0 + over / 0.75)) / max(peak, 1e-9);
  // The shine of what is in the middle, which finds its way out through the dust and may blaze.
  if (halo.w > 0.0) {
    let tight = miss / (halo.z * halo.z);
    let shine = 0.3 * exp(-tight) + exp(-12.0 * tight);
    light += vec3f(1.0, 0.92, 0.84) * (halo.w * shine * smoothstep(-halo.z, halo.z, -b) * (0.6 + 0.4 * through));
  }
  return vec4f(light, through);
}`, [parts, lobes, bicone, shells, cocoon, dustdisc, stream, towers, threads, blister, volumeDepth]);
