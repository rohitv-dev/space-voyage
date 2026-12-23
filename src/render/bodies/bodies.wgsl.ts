import { wgsl, wgslFn } from 'three/tsl';
import { AIR, CORONA, STARLIGHT, SUNLIGHT } from './visible';

/**
 * Every kind of body is drawn by one function with the same inputs. All directions follow the body's own axes, with y
 * towards its north pole, and lengths are in its radii.
 * seed: three numbers in 0..1. ball: distance, apparent radius in radians, share drawn as a disc, and one number that
 * depends on the kind. rings: inner and outer edge, or 0. The result covers what lies behind it by its alpha.
 */
const INPUTS = `(
  noise: texture_3d<f32>, s: sampler, ray: vec3f, forward: vec3f, toward: vec3f, sun: vec3f, colour: vec3f,
  seed: vec3f, ball: vec4f, pixelAngle: f32, rings: vec2f,
) -> vec4f`;

const wgslNumber = (value: number) => value.toFixed(4);

/** Where a ray meets the ball, and noise that suits the size of a pixel there. */
const common = wgsl(/* wgsl */ `
struct Meeting {
  normal: vec3f,
  facing: f32,  // 1 where the surface faces the camera, 0 at the edge
  cover: f32,   // share of the pixel that the ball fills
  grain: f32,   // size of a pixel on the surface
  pixel: f32,   // angle of this pixel
  angle: f32,   // between the ray and the centre of the ball
  miss: f32,    // how closely the ray passes the centre, where, and how far along
  closest: vec3f,
  middle: f32,
}

// Works from angles, which stay exact at any distance.
fn meetBall(ray: vec3f, forward: vec3f, toward: vec3f, ball: vec4f, pixelAngle: f32) -> Meeting {
  var m: Meeting;
  // Pixels near the edge of the picture cover a smaller angle.
  m.pixel = pixelAngle * pow(clamp(dot(ray, forward), 0.05, 1.0), 1.5);
  let sine = length(cross(ray, toward));
  let cosine = dot(ray, toward);
  m.angle = atan2(sine, cosine);
  m.miss = ball.x * sine;
  m.middle = ball.x * cosine;
  m.closest = ray * m.middle - toward * ball.x;
  m.facing = sqrt(max(1.0 - m.miss * m.miss, 0.0));
  m.normal = normalize(m.closest - ray * m.facing);
  m.cover = clamp(0.5 - (m.angle - ball.y) / m.pixel, 0.0, 1.0);
  m.grain = m.pixel * max(m.middle - m.facing, 1e-3) / pow(max(m.facing, 0.02), 0.7);
  return m;
}

// Each octave of noise is turned, so that no grid lines up and shows.
const TURN = mat3x3f(vec3f(0.0, 0.8, 0.6), vec3f(-0.8, 0.36, -0.48), vec3f(-0.6, -0.48, 0.64));

// Noise around 0, with smooth blending between its cells so that no creases show when it is magnified.
// size: that of a pixel, in the units of p. Noise too fine for the pixels fades out, and is not read at all.
fn detail(noise: texture_3d<f32>, s: sampler, p: vec3f, size: f32) -> vec4f {
  let shows = 1.0 - smoothstep(0.015, 0.06, size);
  if (shows <= 0.0) { return vec4f(0.0); }
  let x = p * 64.0 - 0.5;
  let cell = floor(x);
  let f = x - cell;
  let eased = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return (textureSampleLevel(noise, s, (cell + eased + 0.5) / 64.0, 0.0) - 0.5) * shows;
}

// Turns a point about an axis.
fn turnAbout(p: vec3f, axis: vec3f, angle: f32) -> vec3f {
  let c = cos(angle);
  return p * c + cross(axis, p) * sin(angle) + axis * dot(axis, p) * (1.0 - c);
}

// A scattered point on the ball: latitude as given, longitude from a number in 0..1.
fn pointAt(height: f32, longitude: f32) -> vec3f {
  let flat = sqrt(max(1.0 - height * height, 0.0));
  return vec3f(flat * cos(longitude * 6.2831853), height, flat * sin(longitude * 6.2831853));
}

fn hash3(cell: vec3i) -> vec3f {
  var v = bitcast<vec3u>(cell) * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> vec3u(16u);
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return vec3f(v) / 4294967296.0;
}

const SUNLIGHT = ${wgslNumber(SUNLIGHT)};
`);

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

const craters = wgsl(/* wgsl */ `
/**
 * Craters of one size, from cells that each hold one. frequency: cells per radius. Returns how far they tilt the
 * surface, and how much of a crater's floor this is.
 */
fn craters(p: vec3f, frequency: f32, seed: vec3f, grain: f32) -> vec4f {
  var sum = vec4f(0.0);
  let pixel = max(frequency * grain, 1e-7);
  if (pixel > 0.25) { return sum; }
  let shift = seed * 19.0 + 3.0;
  let q = p * frequency + shift;
  let first = vec3i(floor(q - 0.5));
  // No crater reaches further than half a cell, so eight cells are enough.
  for (var i = 0; i < 8; i++) {
    let cell = first + vec3i(i & 1, (i >> 1) & 1, (i >> 2) & 1);
    let h = hash3(cell);
    let middle = vec3f(cell) + h;
    let own = fract(h.x * 7.31 + h.y * 13.7 + h.z * 3.3);
    let radius = 0.09 + 0.26 * own;
    // The surface cuts through the ball around the middle, which leaves a circle.
    let depth = length(middle - shift) - frequency;
    let circle = radius * radius - depth * depth;
    if (circle < 4e-4) { continue; }
    let size = sqrt(circle);
    let away = q - middle;
    let t = sqrt(max(dot(away, away) - depth * depth, 0.0)) / size;
    if (t > 1.35) { continue; }
    let shows = smoothstep(1.5, 5.0, size / pixel) * smoothstep(0.02, 0.07, size);
    let flat = away - p * dot(away, p);
    let slope = 0.9 * t * (1.0 - smoothstep(0.78, 1.0, t)) - 0.5 * smoothstep(0.85, 1.05, t) * (1.0 - smoothstep(1.05, 1.35, t));
    sum += shows * vec4f(-flat / max(length(flat), 1e-4) * slope, 1.0 - smoothstep(0.7, 1.0, t));
  }
  return sum;
}`, [common]);

/** Airless worlds and deserts. ball.w: 1 for polar caps. */
export const rock = wgslFn(/* wgsl */ `
fn rockLight${INPUTS} {
  let m = meetBall(ray, forward, toward, ball, pixelAngle);
  if (m.cover <= 0.0) { return vec4f(0.0); }
  let p = m.normal;
  let g = m.grain;
  let bend = detail(noise, s, p * 0.6 + seed, 0.6 * g);
  let q = TURN * p + bend.xyz * 0.35;
  let broad = detail(noise, s, q * 0.8 + seed.yzx, 0.8 * g);
  let middling = detail(noise, s, q * 3.1 + seed.zxy, 3.1 * g);
  let r = TURN * q;
  let f1 = detail(noise, s, r * 11.0 + seed, 11.0 * g);
  // Not bent, because that would draw fine noise out into streaks.
  let t = TURN * p;
  let f2 = detail(noise, s, t * 41.0 + seed.yxz, 41.0 * g);
  let f3 = detail(noise, s, TURN * t * 150.0 + seed.zyx, 150.0 * g);
  let f4 = detail(noise, s, t * 520.0 + seed, 520.0 * g);
  let dents = craters(p, 3.3, seed, g) + craters(p, 9.0, seed.yzx, g) * 0.9 + craters(p, 25.0, seed.zxy, g) * 0.8
    + craters(p, 80.0, seed.yxz, g) * 0.7 + craters(p, 260.0, seed.zyx, g) * 0.6;

  // Dark plains and pale highlands.
  let plains = smoothstep(-0.07, 0.10, broad.x + 0.45 * middling.x + 0.15 * f1.x + 0.08 * f2.x);
  let patches = 1.0 + 0.8 * middling.y + 0.7 * f1.y + 0.6 * f2.y + 0.6 * f3.y + 0.5 * f4.y - 0.10 * dents.w;
  let hue = vec3f(1.0 + 0.12 * broad.z, 1.0, 1.0 - 0.12 * broad.z);
  var surface = colour * hue * mix(0.56, 1.12, plains) * clamp(patches, 0.4, 1.6);
  let cap = smoothstep(0.945, 0.965 + g, abs(p.y) + 0.14 * middling.z + 0.07 * f1.z + 0.04 * f2.z) * ball.w;
  surface = mix(surface, vec3f(0.74, 0.70, 0.67), cap);

  // The relief only tilts the surface, so it shows where the light falls at a slant.
  let rough = 0.30 * middling.xyz + 0.35 * f1.xyz + 0.35 * f2.xyz + 0.35 * f3.xyz + 0.3 * f4.xyz;
  let tilted = normalize(p + (dents.xyz * 0.42 + rough) * (1.0 - 0.6 * cap));
  let high = dot(p, sun);
  let day = max((dot(tilted, sun) + 0.03) / 1.03, 0.0) * smoothstep(-0.10, 0.10, high);
  let light = surface * (day * SUNLIGHT + 0.0012) * mix(0.75, 1.0, smoothstep(0.0, 0.5, m.facing));
  return vec4f(light, 1.0) * m.cover * ball.z;
}`, [craters]);

const ringParts = wgsl(/* wgsl */ `
// How much matter the rings hold at a distance from the axis: a faint inner ring, a dense one, a dark gap and an outer one.
fn ringMatter(noise: texture_3d<f32>, s: sampler, r: f32, rings: vec2f, seed: vec3f, blur: f32) -> f32 {
  let across = rings.y - rings.x;
  let x = (r - rings.x) / across;
  let w = max(0.010, blur / across);
  var matter = mix(0.12, 0.9, smoothstep(0.27 - 3.0 * w, 0.27 + 3.0 * w, x));
  matter = mix(matter, 0.03, smoothstep(0.69 - w, 0.69 + w, x));
  matter = mix(matter, 0.5, smoothstep(0.765 - w, 0.765 + w, x));
  let broad = detail(noise, s, vec3f(r * 1.7, seed.xy), 1.7 * blur).x;
  let fine = detail(noise, s, vec3f(r * 7.3, seed.yz), 7.3 * blur).y;
  return matter * clamp(1.0 + 2.2 * broad + 1.7 * fine, 0.15, 2.0);
}

/**
 * Share of a pixel that lies inside a circle of the ring plane, measured by the slope at which rays leave the camera.
 * It stays exact when the rings are seen from the side and are thinner than a pixel.
 */
fn insideCircle(radius: f32, along: f32, miss: f32, height: f32, slope: f32, step: f32, size: f32) -> f32 {
  let half = sqrt(max(radius * radius - miss * miss, 0.0));
  if (along + half <= 0.0) { return 0.0; }
  let near = max(along - half, 1e-6);
  let a = -height / near;
  let b = -height / max(along + half, near);
  let overlap = min(max(a, b), slope + 0.5 * step) - max(min(a, b), slope - 0.5 * step);
  return clamp(overlap / step, 0.0, 1.0) * clamp((radius - miss) / size + 0.5, 0.0, 1.0);
}

// The rings along one ray: their light, how much they hide, and how far away they are.
struct Rings { light: vec4f, distance: f32 }

fn meetRings(
  noise: texture_3d<f32>, s: sampler, ray: vec3f, toward: vec3f, away: f32, sun: vec3f, colour: vec3f, seed: vec3f, rings: vec2f, pixel: f32,
) -> Rings {
  var out: Rings;
  let eye = -toward * away;
  let level = max(length(ray.xz), 1e-6);
  let way = ray.xz / level;
  let slope = ray.y / level;
  let along = -dot(eye.xz, way);
  let miss = abs(eye.x * way.y - eye.z * way.x);
  let size = pixel * away;
  let step = pixel * (1.0 + slope * slope);
  let cover = insideCircle(rings.y, along, miss, eye.y, slope, step, size) - insideCircle(rings.x, along, miss, eye.y, slope, step, size);
  if (cover <= 0.0) { return out; }

  // Where the ray crosses the rings. Rays that only graze them use the nearest part.
  let half = sqrt(max(rings.y * rings.y - miss * miss, 0.0));
  let furthest = max(along + half, 1e-6);
  let crossing = -eye.y / select(slope, 1e-9, abs(slope) < 1e-9);
  let reach = clamp(select(furthest, crossing, crossing > 0.0), clamp(along - half, 1e-6, furthest), furthest);
  let q = eye.xz + way * reach;
  let r = max(length(q), 1e-4);
  out.distance = reach / level;

  // Size of a pixel, measured outwards along the rings.
  let lean = min(abs(dot(q / r, way)), 1.0);
  let stretch = (1.0 + slope * slope) / max(slope * slope, 1e-8);
  let blur = min(pixel * out.distance * sqrt(lean * lean * stretch + 1.0 - lean * lean), 5.0);

  let matter = ringMatter(noise, s, clamp(r, rings.x, rings.y), rings, seed, blur);
  let hides = 1.0 - exp(-matter / max(abs(ray.y), 0.12));
  // From the dark side, only light that leaks through shows.
  let through = select(0.4 * exp(-0.8 * matter), 1.0, eye.y * sun.y > 0.0);
  let place = vec3f(q.x, 0.0, q.y);
  let sunward = dot(place, sun);
  let edge = 0.012 + min(blur, 0.1);
  let shade = select(smoothstep(1.0 - edge, 1.0 + edge, length(place - sun * sunward)), 1.0, sunward > 0.0);
  let light = mix(colour, vec3f(0.84, 0.79, 0.72), 0.5) * SUNLIGHT * 0.8 * through * shade * mix(0.35, 1.0, smoothstep(0.0, 0.15, abs(sun.y)));
  out.light = vec4f(light, 1.0) * hides * cover;
  return out;
}

// Sunlight left on the planet below the rings.
fn ringShade(noise: texture_3d<f32>, s: sampler, p: vec3f, sun: vec3f, rings: vec2f, seed: vec3f, grain: f32) -> f32 {
  let height = -p.y * sun.y;
  if (height <= 0.0) { return 1.0; }
  let r = length((p + sun * (height / max(sun.y * sun.y, 1e-6))).xz);
  let soft = 0.03 + 2.0 * grain;
  let inside = smoothstep(rings.x - soft, rings.x + soft, r) * (1.0 - smoothstep(rings.y - soft, rings.y + soft, r));
  if (inside <= 0.0) { return 1.0; }
  let hides = 1.0 - exp(-ringMatter(noise, s, clamp(r, rings.x, rings.y), rings, seed, soft) / max(abs(sun.y), 0.2));
  return 1.0 - 0.8 * inside * hides * smoothstep(0.0, 0.06, abs(sun.y));
}`, [common]);

/** Worlds of cloud, with bands around their axis, and rings if they have any. ball.w: how strongly the bands show. */
export const gas = wgslFn(/* wgsl */ `
fn gasLight${INPUTS} {
  let m = meetBall(ray, forward, toward, ball, pixelAngle);
  var planet = vec4f(0.0);
  if (m.cover > 0.0) {
    var p = m.normal;
    let g = m.grain;
    let contrast = ball.w;

    // A few long-lived storms, which wind up the bands around them.
    var oval = 0.0;
    for (var i = 0; i < 4; i++) {
      let k = f32(i);
      let height = 0.16 + 0.40 * fract(k * 0.618 + seed.x);
      let middle = pointAt(select(-height, height, (i & 1) == 1), fract(k * 0.7549 + seed.y));
      if (dot(p, middle) < 0.7) { continue; }
      let east = normalize(vec3f(middle.z, 0.0, -middle.x));
      let size = (0.45 + 0.65 * fract(k * 0.414 + seed.z)) * vec2f(0.17, 0.075);
      let away = p - middle;
      let e = vec2f(dot(away, east), away.y) / size;
      let strength = exp(-1.4 * dot(e, e));
      let c = cos(2.6 * strength); let n = sin(2.6 * strength);
      let wound = (vec2f(e.x * c - e.y * n, e.x * n + e.y * c) - e) * size;
      p += east * wound.x + vec3f(0.0, wound.y, 0.0);
      oval = max(oval, strength);
    }

    let bend = detail(noise, s, p * 0.8 + seed, 0.8 * g);
    let curl = detail(noise, s, TURN * p * 2.9 + bend.xyz * 0.3 + seed.yzx, 2.9 * g);
    // Drawn out along the bands.
    let drawn = p * vec3f(1.0, 5.0, 1.0) + curl.xyz * vec3f(0.12, 0.4, 0.12);
    let wisps = detail(noise, s, drawn * 1.6 + seed.zxy, 8.0 * g);
    let threads = detail(noise, s, drawn * 6.1 + seed.yxz, 30.5 * g);
    let hairs = detail(noise, s, drawn * 23.0 + seed, 115.0 * g);
    let y = p.y + 0.045 * bend.w + 0.07 * curl.w + 0.05 * wisps.w + 0.02 * threads.w;
    let bands = detail(noise, s, vec3f(seed.x, y * 0.95 + seed.y, seed.z), 0.95 * g);
    let stripes = detail(noise, s, vec3f(seed.z, y * 3.1 + seed.x, seed.y), 3.1 * g);

    let tone = 1.0 + contrast * (1.7 * bands.x + 1.2 * stripes.y + 0.7 * wisps.x + 0.6 * threads.x + 0.5 * hairs.x);
    // Where the bands are too fine to see, their average remains.
    let dark = contrast * mix(smoothstep(-0.03, 0.20, bands.z + 0.6 * stripes.z + 0.3 * wisps.z), 0.35, smoothstep(0.015, 0.06, 3.1 * g));
    var surface = colour * clamp(tone, 0.4, 1.5) * mix(vec3f(1.0), vec3f(0.80, 0.58, 0.42), dark);
    surface = mix(surface, colour * vec3f(1.05, 0.72, 0.55), 0.6 * contrast * smoothstep(0.35, 0.9, oval));

    let lit = dot(m.normal, sun);
    var day = max((lit + 0.06) / 1.06, 0.0);
    if (rings.y > 0.0) { day *= ringShade(noise, s, m.normal, sun, rings, seed, g); }
    let light = surface * (day * SUNLIGHT + 0.0010) * mix(0.38, 1.0, pow(m.facing, 0.6));
    planet = vec4f(light, 1.0) * m.cover;
  }
  if (rings.y > 0.0) {
    let ring = meetRings(noise, s, ray, toward, ball.x, sun, colour, seed, rings, m.pixel);
    // The plane of the rings holds the centre, so this alone tells which is in front.
    if (ring.distance < m.middle) { planet = ring.light + planet * (1.0 - ring.light.a); }
    else { planet = planet + ring.light * (1.0 - planet.a); }
  }
  return planet * ball.z;
}`, [ringParts]);

/** A shining disc with a soft glow around it. ball.w: slow drift of its grains, 0..1. */
export const star = wgslFn(/* wgsl */ `
fn starLight${INPUTS} {
  let m = meetBall(ray, forward, toward, ball, pixelAngle);
  // Thin gas around the star, added up along the ray: 1 at the edge of the disc seen from afar.
  let gas = (3.14159265 - m.angle) / (3.14159265 * max(ball.x * sin(m.angle), 1e-3));
  let fade = smoothstep(1.0 / ${wgslNumber(CORONA)}, 2.6 / ${wgslNumber(CORONA)}, gas);
  let glow = colour * mix(vec3f(1.0), colour, 0.5) * 0.10 * ${wgslNumber(STARLIGHT)} * pow(min(gas, 1.0), 2.6) * fade;
  if (m.cover <= 0.0) { return vec4f(glow * ball.z, 0.0); }
  let p = m.normal;
  let g = m.grain;
  let drift = vec3f(0.0, ball.w, 0.0);
  let broad = detail(noise, s, p * 0.9 + seed + drift, 0.9 * g);
  let q = TURN * p + broad.xyz * 0.2;
  let cells = detail(noise, s, q * 4.0 + seed.yzx - drift, 4.0 * g);
  let r = TURN * q;
  let grains = detail(noise, s, r * 17.0 + seed.zxy + drift, 17.0 * g);
  let fine = detail(noise, s, q * 70.0 + seed - drift, 70.0 * g);
  let shimmer = 1.0 + 0.35 * broad.x + 0.45 * cells.x + 0.5 * grains.x + 0.5 * fine.x;
  // The edge is dimmer and warmer.
  let edge = 1.0 - vec3f(0.42, 0.56, 0.72) * (1.0 - m.facing);
  let light = colour * edge * clamp(shimmer, 0.5, 1.5) * ${wgslNumber(STARLIGHT)} * 1.15;
  return vec4f(mix(glow, light, m.cover), m.cover) * ball.z;
}`, [common]);

/** A body too small to resolve: a soft point like those of StarLayer. spot: its centre in pixels. */
export const point = wgslFn(/* wgsl */ `
fn pointLight(pixel: vec2f, spot: vec2f, light: vec3f, softness: f32) -> vec4f {
  let away = pixel - spot;
  return vec4f(light * exp(-0.5 * dot(away, away) / (softness * softness)), 0.0);
}`);
