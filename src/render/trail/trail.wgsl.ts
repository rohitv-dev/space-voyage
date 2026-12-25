import { wgsl, wgslFn } from 'three/tsl';
import { STRETCHES, TRAIL_LENGTH } from '../../world/runaway';
import { volumeDepth } from '../volume.wgsl';
import { float } from '../wgslNumber';

/** The same arithmetic as trailLine and trailDensity in world/runaway.ts, on the same table: change both together. */
const parts = wgsl(/* wgsl */ `
const LENGTH = ${float(TRAIL_LENGTH)};
const STRETCH = ${float(TRAIL_LENGTH / STRETCHES)};
const LAST = ${STRETCHES - 1};

fn texel(table: texture_2d<f32>, i: i32, row: i32) -> vec4f { return textureLoad(table, vec2i(clamp(i, 0, LAST), row), 0); }

// The middle line's offset in y and z, the half-width and the strength.
fn trailLine(table: texture_2d<f32>, x: f32) -> vec4f {
  let at = clamp(x / STRETCH - 0.5, 0.0, f32(LAST));
  let i = i32(at); let t = at - f32(i);
  let a = texel(table, i - 1, 0); let b = texel(table, i, 0); let c = texel(table, i + 1, 0); let d = texel(table, i + 2, 0);
  let bent = b.xy + 0.5 * t * (c.xy - a.xy + t * (2.0 * a.xy - 5.0 * b.xy + 4.0 * c.xy - d.xy + t * (3.0 * (b.xy - c.xy) + d.xy - a.xy)));
  return vec4f(bent, mix(b.zw, c.zw, t * t * (3.0 - 2.0 * t)));
}

fn trailEnds(x: f32) -> f32 { return smoothstep(0.0, 1800.0, x) * (1.0 - smoothstep(LENGTH - 3000.0, LENGTH + 2000.0, x)); }

// Blue-white at the tip, cream halfway, orange towards the galaxy.
fn ageColour(x: f32) -> vec3f {
  let s = x / LENGTH;
  let young = mix(vec3f(0.55, 0.74, 1.0), vec3f(1.0, 0.82, 0.66), smoothstep(0.1, 0.4, s));
  let older = mix(young, vec3f(1.0, 0.58, 0.42), smoothstep(0.38, 0.58, s));
  return mix(older, vec3f(1.0, 0.66, 0.36), smoothstep(0.65, 0.95, s));
}

// Close by, the glow turns into separate stars, which are drawn as such.
fn trailMerged(apart: f32) -> f32 { return apart * apart / (apart * apart + 640000.0); }

// Nearer than the stars are seen, most of the light is theirs, and only the rest of it glows.
fn trailUnresolved(apart: f32) -> f32 { return mix(0.012, 1.0, smoothstep(14000.0, 130000.0, apart)) * trailMerged(apart); }
// Knots are mostly clusters, so even more of theirs is in stars.
fn knotUnresolved(apart: f32) -> f32 { return mix(0.03, 1.0, smoothstep(15000.0, 180000.0, apart)) * trailMerged(apart); }`);

/**
 * The shock ahead of the hole: a bow of three thin paraboloid shells opening backwards, met exactly. A shell shows
 * where the ray only grazes it, so from outside they draw fine arcs about the nose, and from inside next to nothing.
 */
const shock = wgsl(/* wgsl */ `
// nose: how far ahead of the hole. wide: the shell is y^2 + z^2 = wide (x + nose).
fn shellLight(noise: texture_3d<f32>, s: sampler, eye: vec3f, ray: vec3f, t: f32, pixel: f32, nose: f32, wide: f32) -> f32 {
  if (t <= 0.0) { return 0.0; }
  let p = eye + ray * t;
  let along = p.x + nose;
  if (along > 30000.0) { return 0.0; }
  let normal = normalize(vec3f(-wide, 2.0 * p.y, 2.0 * p.z));
  let broad = textureSampleLevel(noise, s, p / 11000.0 + nose * 0.001, 0.0);
  // Drawn out along the flow.
  let fine = textureSampleLevel(noise, s, p / vec3f(9000.0, 1300.0, 1300.0) + broad.yzw * 0.4, 0.0);
  let graze = abs(dot(normal, ray)) + (fine.y - 0.5) * 0.16;
  // Never thinner than a pixel or two, and dimmer as much as it is widened.
  let width = max(0.17, sqrt(2.0 * pixel * t / wide));
  let rim = exp(-graze * graze / (width * width)) * 0.17 / width;
  let torn = (0.3 + 1.4 * smoothstep(0.3, 0.7, broad.x)) * mix(max(1.0 + 4.0 * (fine.z - 0.5), 0.1), 1.0, smoothstep(100.0, 500.0, pixel * t));
  return rim * torn * (1.0 - smoothstep(4000.0, 30000.0, along)) * smoothstep(6000.0, 20000.0, t);
}

fn shockLight(noise: texture_3d<f32>, s: sampler, eye: vec3f, ray: vec3f, pixel: f32) -> vec3f {
  var light = 0.0;
  // Stand-off, width and strength of each.
  var shells = array<vec3f, 3>(vec3f(4000.0, 5200.0, 1.0), vec3f(3500.0, 6100.0, 0.55), vec3f(4500.0, 4600.0, 0.4));
  let a = dot(ray.yz, ray.yz);
  for (var i = 0; i < 3; i++) {
    let shell = shells[i];
    let b = dot(eye.yz, ray.yz) - 0.5 * shell.y * ray.x;
    let c = dot(eye.yz, eye.yz) - shell.y * (eye.x + shell.x);
    let under = b * b - a * c;
    if (under < 0.0) { continue; }
    let h = -(b + select(-1.0, 1.0, b >= 0.0) * sqrt(under));
    if (a > 1e-7) { light += shellLight(noise, s, eye, ray, h / a, pixel, shell.x, shell.y) * shell.z; }
    if (abs(h) > 1e-6) { light += shellLight(noise, s, eye, ray, c / h, pixel, shell.x, shell.y) * shell.z; }
  }
  return vec3f(0.5, 0.85, 0.92) * light;
}`);

/**
 * The glowing gas about a knot, where a ray passes it. p: from its middle, in its sizes. Soft broken bubbles and wisps
 * drawn out along the trail, rosy, with a little teal further in.
 */
const knotGas = wgsl(/* wgsl */ `
fn knotGas(noise: texture_3d<f32>, s: sampler, p: vec3f, seed: vec3f) -> vec3f {
  let broad = textureSampleLevel(noise, s, p * 0.13 + seed, 0.0);
  let bend = textureSampleLevel(noise, s, p * 0.37 + seed.zxy + (broad.yzw - 0.5) * 0.3, 0.0);
  let q = p + (broad.yzw - 0.5) * 2.4 + (bend.yzw - 0.5) * 1.1;
  let fine = textureSampleLevel(noise, s, q * 0.8 + seed.yzx, 0.0);
  let r = length(q);
  // A thin bright rim and a faint skin inside it, with dark gaps where it is torn.
  let thick = 0.06 + 0.3 * bend.x * bend.x;
  // Squared by hand: pow() of a negative number is undefined.
  let rimAt = (r - 1.4) / thick;
  let skinAt = (r - 1.1) / 0.5;
  let bubble = (2.2 * exp(-rimAt * rimAt) + 0.25 * exp(-skinAt * skinAt)) * smoothstep(0.42, 0.68, broad.x);
  let strands = textureSampleLevel(noise, s, q * vec3f(0.09, 0.45, 0.45) + seed, 0.0);
  let wisp = pow(smoothstep(0.5, 0.85, strands.y), 2.0) * smoothstep(0.3, 0.65, bend.x) * exp(-r * r / 14.0);
  let grain = max(0.15 + 2.8 * (fine.z - 0.2), 0.0);
  let rose = vec3f(0.95, 0.4, 0.72) * (bubble * 1.3 + wisp * 1.2);
  let teal = vec3f(0.26, 0.85, 0.78) * exp(-r * r / 2.2) * smoothstep(0.45, 0.75, fine.y) * 0.45;
  return (rose + teal) * grain;
}`);

/**
 * Follows one ray through the trail. eye and ray are in the trail's axes, in light-years from the hole. pixel: the angle
 * one covers, in radians, as nothing is drawn thinner. Returns light, and how much of what lies behind shows through.
 * With jitter 0.5 and more steps it also draws a picture that no past frames are needed for.
 */
export const traceTrail = wgslFn(/* wgsl */ `
fn traceTrail(
  table: texture_2d<f32>, noise: texture_3d<f32>, s: sampler, eye: vec3f, ray: vec3f, pixel: f32, jitter: f32, maxSteps: f32,
  brightness: f32, hidden: vec4f,
) -> vec4f {
  volumeDepth = -1.0;
  let dark = vec4f(0.0, 0.0, 0.0, 1.0);
  if (dot(ray, hidden.xyz) > hidden.w) { return dark; }
  var light = vec3f(0.0);
  var depth = vec2f(0.0);

  light += shockLight(noise, s, eye, ray, pixel) * 0.32;

  // The cylinder about the x axis, and the slab across it, that hold the trail.
  let far = length(eye - vec3f(0.5 * LENGTH, 0.0, 0.0)) + 0.5 * LENGTH;
  let radius = 2600.0 + 3.0 * max(1500.0, 0.75 * pixel * far);
  let flat = max(dot(ray.yz, ray.yz), 1e-9);
  let middle = -dot(eye.yz, ray.yz) / flat;
  let miss = eye.yz + ray.yz * middle;
  let half2 = (radius * radius - dot(miss, miss)) / flat;
  let inverse = 1.0 / select(ray.x, 1e-6, abs(ray.x) < 1e-6);
  let low = (-3000.0 - eye.x) * inverse; let high = (LENGTH + 3000.0 - eye.x) * inverse;
  let start = max(max(min(low, high), middle - sqrt(max(half2, 0.0))), 0.0);
  let end = min(max(low, high), middle + sqrt(max(half2, 0.0)));
  if (half2 <= 0.0 || end <= start) { return vec4f(light * brightness, 1.0); }

  // Light per light-year, so that a middling stretch seen across has a brightness of about 1.
  let each = 1.0 / 1100.0;
  var t = start;
  var steps = 0.0;
  while (t < end && steps < maxSteps) {
    let here = eye + ray * t;
    let line = trailLine(table, here.x);
    let wide = max(line.z, 0.75 * pixel * t);
    // Far from the line it leaps, and in it steps are short, though never so short that they run out.
    let gap = length(here.yz - line.xy) - 2.5 * wide;
    let dt = min(max(max(0.7 * gap, 0.45 * wide), (end - t) / (maxSteps - steps)), end - t);
    let at = t + dt * jitter;
    let p = eye + ray * at;
    let m = trailLine(table, p.x);
    // Thinner than 1.5 pixels, it is widened to that and dimmed by as much.
    let width = max(m.z, 0.75 * pixel * at);
    let off = p.yz - m.xy;
    var glow = m.w * trailEnds(p.x) * (m.z * m.z) / (width * width) * exp(-dot(off, off) / (width * width));
    if (glow > 1e-4) {
      // Clumps of three sizes, the finer ones gone once smaller than a pixel.
      let clumps = textureSampleLevel(noise, s, p / 21000.0, 0.0).x;
      let grains = textureSampleLevel(noise, s, p / 4300.0, 0.0).y;
      let specks = textureSampleLevel(noise, s, p / 1300.0, 0.0).z;
      // Near enough, the glow itself is small clouds of stars.
      let clouds = textureSampleLevel(noise, s, p / 390.0, 0.0).x;
      glow *= max(1.0 + 4.0 * (clouds - 0.5) * (1.0 - smoothstep(8.0, 30.0, pixel * at)), 0.08);
      glow *= max(1.0 + 3.0 * (clumps - 0.5), 0.1) * max(1.0 + 5.0 * (grains - 0.5) * (1.0 - smoothstep(60.0, 250.0, pixel * at)), 0.05)
        * max(1.0 + 5.0 * (specks - 0.5) * (1.0 - smoothstep(20.0, 80.0, pixel * at)), 0.05);
      let gain = ageColour(p.x) * glow * trailUnresolved(at) * dt * each;
      light += gain;
      depth += vec2f(at, 1.0) * (gain.r + gain.g + gain.b);
    }
    t += dt;
    steps += 1.0;
  }

  // Each knot is a round cloud, whose light along a ray is known exactly. Only those beside the part crossed.
  let x0 = eye.x + ray.x * start; let x1 = eye.x + ray.x * end;
  let first = clamp(i32(floor(min(x0, x1) / STRETCH)) - 1, 0, LAST);
  let last = clamp(i32(floor(max(x0, x1) / STRETCH)) + 1, 0, LAST);
  for (var i = first; i <= last; i++) {
    let knot = texel(table, i, 1);
    let way = knot.xyz - eye;
    let along = dot(way, ray);
    let size = max(knot.w, 0.9 * pixel * along);
    let aside = cross(way, ray);
    let off2 = dot(aside, aside) / (size * size);
    if (along < -size || off2 > 40.0) { continue; }
    let power = texel(table, i, 2).x;
    // As much light in all, however wide.
    let shrunk = knot.w / size;
    let whole = power * shrunk * shrunk * shrunk * size * smoothstep(-size, size, along) * each * 1.77;
    let blue = mix(ageColour(knot.x), vec3f(0.48, 0.66, 1.0), 0.6);
    var core = exp(-off2);
    var gas = vec3f(0.0);
    // Only once the knot is more than a few pixels.
    let near = smoothstep(2.0, 8.0, knot.w / max(pixel * along, 1e-3));
    if (near > 0.0) {
      let p = (ray * along - way) / knot.w;
      // Close by, the cloud itself breaks into clumps.
      let fine = textureSampleLevel(noise, s, p * 0.6 + knot.xyz / 7000.0, 0.0);
      let grain = textureSampleLevel(noise, s, p * 2.7 + knot.xyz / 3100.0, 0.0).x;
      core = mix(core, exp(-2.0 * off2) * 2.0 * max(1.0 + 5.0 * (fine.z - 0.5), 0.0) * max(1.0 + 4.0 * (grain - 0.5), 0.05), near);
      gas = knotGas(noise, s, p, knot.xyz / 5300.0) * near * (1.0 - smoothstep(18.0, 40.0, off2)) * 0.09;
    }
    let gain = (blue * core * knotUnresolved(along) + gas * trailMerged(along)) * whole;
    light += gain;
    depth += vec2f(max(along, 0.0), 1.0) * (gain.r + gain.g + gain.b);
  }
  if (depth.y > 1e-7) { volumeDepth = depth.x / depth.y; }
  return vec4f(light * brightness, 1.0);
}`, [parts, shock, knotGas, volumeDepth]);
