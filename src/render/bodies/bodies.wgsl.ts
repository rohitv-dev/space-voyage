import { wgsl, wgslFn } from 'three/tsl';
import { SATURN_KM } from '../../world/saturnRings';
import { AIR, CORONA, STARLIGHT, SUNLIGHT } from './visible';

/**
 * Every kind of body is drawn by one function with the same inputs. All directions follow the body's own axes, with y
 * towards its north pole, and lengths are in its radii.
 * seed: three numbers in 0..1. ball: distance, apparent radius in radians, share drawn as a disc, and one number that
 * depends on the kind. rings: inner and outer edge, or 0. groundDetail: what rocky ground may cost, both 0..1: x for the slopes
 * of its bumps, y for how early second craters show. The result covers what lies behind it by its alpha.
 */
const PARAMETERS = `noise: texture_3d<f32>, s: sampler, ray: vec3f, forward: vec3f, toward: vec3f, sun: vec3f, colour: vec3f,
  seed: vec3f, ball: vec4f, pixelAngle: f32, rings: vec2f, groundDetail: vec2f`;
const INPUTS = `(
  ${PARAMETERS},
) -> vec4f`;

const wgslNumber = (value: number) => value.toFixed(4);

/** Where a ray meets the ball, and noise that suits the size of a pixel there. */
export const common = wgsl(/* wgsl */ `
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

export const craters = wgsl(/* wgsl */ `
const CRATER_DENSITY = 1.0;       // chance of each of the two places in a cell holding a crater, on crowded ground
const CRATER_CLUMPS = 0.85;       // and the share of that on worlds crowded all over
const CRATER_FRESH = 0.1;         // share of craters that are young, with a sharp rim and a bright apron
const CRATER_DEPTH = 0.42;        // of a small fresh bowl below the ground, in its radii
const CRATER_FLAT_DEPTH = 0.22;   // the same for large ones, with flat floors
const CRATER_BIG_DEPTH = 0.05;    // and for the largest, which are far shallower for their size
const CRATER_RIM = 0.09;          // height of a fresh rim above the ground, in radii
const CRATER_SHADOW_SOFT = 0.05;  // width of a shadow's edge, in radii, and never under a pixel
const CRATER_BEND = 0.06;         // how far outlines stray from a circle, as a whole
const CRATER_WARP = 0.45;         // and how far noise bends them, in places
const CRATER_UNEVEN = 2.5;        // how far noise raises and lowers rims
const CRATER_APRON = 0.9;         // brightening around young craters, seen with the sun high
const CRATER_RAYS = 0.8;          // brightening of the rays of the few largest young ones
const CRATER_ROUGH = 1.0;         // slope of the bumps between craters; 0 also saves the reads they take
const CRATER_GRADE = 0.045;       // height of those bumps, for their width
const CRATER_REACH = 0.025;       // how far towards the sun the second height is read, in units of the noise
const CRATER_LARGEST = 0.27;      // radius in cells: no crater in a cell is larger
const CRATER_STEP = 2.35;         // cells per radius, from one range of sizes to the next
const CRATER_SMALLEST = CRATER_LARGEST / CRATER_STEP; // so that each range ends where the next begins
const CRATER_EVEN = 0.2;          // more of the larger ones in a range, as more of those miss the ground
const CRATER_FADE_FROM = 2.6;     // radius in pixels at which a crater begins to show
const CRATER_FADE_FULL = 5.5;     // and at which it shows fully
const CRATER_LATE = 4.0;          // times those radii, for the second crater of a cell when detail is at its least

// What craters do to the ground: its gradient, the share of sunlight their rims let in, and how much brighter it is.
struct Relief { slope: vec3f, sunlit: f32, bright: f32 }

fn addRelief(a: Relief, b: Relief) -> Relief {
  return Relief(a.slope + b.slope, a.sunlit * b.sunlit, a.bright + b.bright);
}

/**
 * One crater at one point. v: from its middle along the ground, in its radii. sunward: level direction to the sun, and
 * climb: how steeply it stands. size: its radius in the world's radii. wear: 0 new to 1 nearly gone. k: its own numbers.
 * blur: about one and a half pixels, in its radii. Nothing may change over less, or edges break into steps and flicker.
 * lumps: noise at this point, with features a few times smaller than the crater. worn: 1 on worlds whose craters are
 * few and worn, which keep theirs soft.
 */
fn crater(v: vec3f, sunward: vec3f, climb: f32, size: f32, pixels: f32, blur: f32, wear: f32, young: f32, k: vec3f, lumps: vec3f, worn: f32) -> Relief {
  // Fades in, so that nothing pops in flight.
  let shows = smoothstep(CRATER_FADE_FROM, CRATER_FADE_FULL, pixels);
  let r = max(length(v), 1e-4);
  let outward = v / r;
  let large = smoothstep(0.006, 0.012, size);
  // Two and three waves round the edge, so that no outline is a perfect circle.
  let axis = normalize(k - 0.5 + vec3f(0.0, 0.0, 1e-3));
  let two = dot(outward, axis);
  let three = dot(outward, axis.yzx);
  // Noise breaks up the rims, more the older they are. The smallest stay plain.
  let broken = smoothstep(5.0, 9.0, pixels) * mix(0.4, 1.0, wear);
  let uneven = CRATER_BEND * (0.5 + 0.5 * wear + 0.4 * large) * (2.0 * two * two - 1.0 + 0.8 * three * (4.0 * three * three - 3.0));
  let wave = clamp(uneven + CRATER_WARP * broken * lumps.x, -0.18, 0.18);
  let t = r * (1.0 + wave);

  // The height, in radii, and its slope. Inside: a bowl, or for large ones a flat floor under a steeper wall.
  // The larger, the shallower for its size. Age takes less from the largest, which are shallow already.
  let big = smoothstep(0.012, 0.08, size);
  let shallow = mix(CRATER_FLAT_DEPTH, CRATER_BIG_DEPTH, big);
  // Of the small ones that are not young, about a quarter are shallow, and only partly in shadow. On worn worlds, most.
  let soft = worn > 0.5;
  let kept = select(mix(0.25, 1.0, smoothstep(0.08, 0.4, k.x)), mix(0.15, 1.0, k.x * k.x * k.x), soft);
  let filled = mix(kept, 1.0, max(large, young));
  // Age takes less of the depth and the rim from the smallest than it would, so that they are still seen.
  let deep = mix(CRATER_DEPTH, shallow, large) * mix(1.0, mix(select(0.35, 0.22, soft), 0.6, big), wear) * filled;
  let rim = CRATER_RIM * mix(1.0, shallow / CRATER_FLAT_DEPTH, large) * mix(1.0, mix(select(0.2, 0.12, soft), 0.5, big), wear) * sqrt(filled)
    * clamp(1.0 + CRATER_UNEVEN * broken * lumps.y, 0.35, 1.8);
  let start = 0.55 * large;
  let u = max((t - start) / (1.0 - start), 0.0);
  let w = min(u, 1.0);
  let shelf = 0.12 * large; // a hint of a step in the wall
  var inside = -deep + (deep + rim) * (u * u + shelf * 16.0 * w * w * (1.0 - w) * (1.0 - w));
  var insideSlope = (deep + rim) * (2.0 * u + shelf * 32.0 * w * (1.0 - w) * (1.0 - 2.0 * w)) / (1.0 - start);
  // A low central peak in some of the large ones.
  let peak = 0.35 * deep * large * select(0.0, 1.0, k.y > 0.5) * smoothstep(5.0, 10.0, pixels);
  let hill = max(1.0 - t * t / 0.05, 0.0);
  inside += peak * hill * hill;
  insideSlope -= peak * 4.0 * hill * t / 0.05;
  // Outside, it falls away gently to 1.5 radii. The crest between is rounder the older the crater.
  let fall = max((1.5 - t) / 0.5, 0.0);
  let outside = rim * fall * fall;
  let outsideSlope = -4.0 * rim * fall;
  // The most worn are soft dimples with no outline. In places the wall has slumped, and the crest is wide.
  // Small ones keep it narrower, or they are lost in the rough ground.
  let wide = max(large, worn);
  let round = mix(mix(0.04, 0.45, wear), mix(0.06, 0.6, wear), wide);
  let slumped = 1.0 + mix(3.0, 5.0, wide) * broken * max(lumps.z, 0.0);
  let crest = min(max(round * slumped, blur), 0.5);
  let x = clamp((t - 1.0 + crest) / (2.0 * crest), 0.0, 1.0);
  let blend = x * x * (3.0 - 2.0 * x);
  let height = mix(inside, outside, blend);
  let slope = mix(insideSlope, outsideSlope, blend) + 3.0 * x * (1.0 - x) / crest * (outside - inside);

  // The rim towards the sun hides it where it stands higher than the sun's ray from here.
  var sunlit = 1.0;
  if (t < 1.0) {
    let along = dot(v, sunward) * (1.0 + wave);
    let reach = sqrt(max(along * along + 1.0 - t * t, 0.0)) - along;
    let edge = min(max(CRATER_SHADOW_SOFT, blur), 1.0);
    // The margin changes this fast along the ground, so this makes the shadow's edge as wide as wanted.
    let lit = clamp((reach * climb - (rim - height)) / (edge * (climb + abs(slope)) + 1e-4) + 0.5, 0.0, 1.0);
    sunlit = 1.0 - (1.0 - mix(lit, 1.0, smoothstep(1.0 - edge, 1.0, t))) * shows;
  }
  let apron = clamp(2.0 - t, 0.0, 1.0);
  return Relief(outward * slope * shows, sunlit, young * CRATER_APRON * apron * apron * shows);
}

// How crowded with craters the ground is around a point: x is 1 on highlands and 0 on dark plains, y gathers them in
// clumps. From the noise that colours the ground in rockLight, so that the two agree. Three reads: without the middle
// one, ground between highland and plain would count as bare.
fn craterGround(noise: texture_3d<f32>, s: sampler, p: vec3f, seed: vec3f) -> vec2f {
  let bend = detail(noise, s, p * 0.6 + seed, 0.0);
  let q = TURN * p + bend.xyz * 0.35;
  let broad = detail(noise, s, q * 0.8 + seed.yzx, 0.0);
  let middling = detail(noise, s, q * 3.1 + seed.zxy, 0.0);
  return vec2f(smoothstep(-0.07, 0.10, broad.x + 0.45 * middling.x), clamp(0.85 + 4.0 * middling.w, 0.3, 1.0));
}

/**
 * Craters of one range of sizes, up to two to a cell. frequency: cells per radius. share: of the cells that may hold
 * one. seed: the world's own, and own: that of this range. world: x is 1 where craters are few and worn, y is 1 where
 * they crowd the plains too. slant: the longer side of a pixel on the ground. lumps: as for crater. late: how many times
 * larger in pixels the second crater of a cell must be to show.
 */
fn craterLayer(
  noise: texture_3d<f32>, s: sampler, p: vec3f, frequency: f32, share: f32, seed: vec3f, own: vec3f, grain: f32, slant: f32,
  world: vec2f, late: f32, lumps: vec3f, sunward: vec3f, climb: f32,
) -> Relief {
  var sum = Relief(vec3f(0.0), 1.0, 0.0);
  let shift = own * 19.0 + 3.0;
  let q = p * frequency + shift;
  let first = vec3i(floor(q - 0.5));
  let most = share * CRATER_DENSITY;
  // Plains keep a few of the small ones, fewer of the finest, and hardly any large.
  let finest = select(0.1, 0.05, world.x > 0.5);
  let bare = select(select(0.15, finest, frequency > 300.0), 0.03, frequency < 20.0);
  // Radii from CRATER_SMALLEST to CRATER_LARGEST, mostly small.
  let skew = 1.0 - CRATER_SMALLEST * CRATER_SMALLEST / (CRATER_LARGEST * CRATER_LARGEST);
  // The second is not looked for where not even the largest could show.
  let places = select(1, 2, CRATER_LARGEST > CRATER_FADE_FROM * late * frequency * grain);
  // No crater reaches further than half a cell, so eight cells are enough.
  for (var i = 0; i < 8; i++) {
    let cell = first + vec3i(i & 1, (i >> 1) & 1, (i >> 2) & 1);
    // Nor from a cell further away than that.
    let gap = max(abs(q - vec3f(cell) - 0.5) - 0.5, vec3f(0.0));
    if (dot(gap, gap) >= 0.25) { continue; }
    let hashed = hash3(cell);
    for (var j = 0; j < places; j++) {
      // The second comes from the first, so the cell is hashed only once.
      let h = select(hashed, fract(hashed.zxy * 127.1 + hashed.yxz * 311.7), j == 1);
      let chance = fract(h.x * 7.31 + h.y * 13.7 + h.z * 3.3);
      if (chance >= most) { continue; } // whatever the ground
      let k = fract(h.zxy * 61.7 + h.yzx * 23.3);
      let radius = CRATER_SMALLEST / sqrt(1.0 - skew * k.x * (1.0 + CRATER_EVEN * (1.0 - k.x)));
      // Its radius in pixels, counted as less for a second one when detail is low, so that it fades in from closer.
      let pixels = radius / (frequency * grain * select(1.0, late, j == 1));
      if (pixels <= CRATER_FADE_FROM) { continue; }
      let middle = vec3f(cell) + h - shift;
      let far = length(middle);
      let off = far - frequency; // from the surface
      if (off * off > 0.19 - 1.5625 * radius * radius) { continue; }
      // The crater lies on the ground below the cell's point.
      let n = middle / far;
      let away = (p - n) * frequency;
      let v = (away - p * dot(away, p)) / radius;
      let age = k.z;
      let size = radius / frequency;
      let young = select(0.0, 1.0, age < CRATER_FRESH && world.x < 0.5 && size < 0.04);
      if (dot(v, v) > select(3.4, 6.0, young > 0.5)) { continue; }
      // Whatever it does ends inside the cells searched, so that no seam shows.
      let window = 1.0 - smoothstep(0.43, 0.5, length(p * frequency - middle));
      if (window <= 0.0) { continue; }
      // Last, for the few pixels inside one: is it there at all? By the ground at its own middle, never the pixel's,
      // so that it is whole or not at all. Worlds crowded all over have no need to look.
      var land = 1.0;
      if (world.y < 1.0) {
        let ground = craterGround(noise, s, n, seed);
        land = max(ground.x, world.y);
        if (chance >= most * ground.y * mix(bare, 1.0, land)) { continue; }
      } else if (chance >= most * CRATER_CLUMPS) {
        continue;
      }
      // Mostly old, and many worn right down.
      let old = min(0.3 + 0.9 * sqrt(max(age - CRATER_FRESH, 0.0) / (1.0 - CRATER_FRESH)), 1.0);
      var wear = select(old, age / CRATER_FRESH * 0.15, young > 0.5) * mix(0.4, 1.0, land);
      if (size >= 0.04) { wear = max(wear, 0.6); } // the largest are all old
      wear = mix(wear, 1.0, 0.5 * world.x);
      let one = crater(v, sunward, climb, size, pixels, 1.5 * slant / size, wear, young, fract(k * 17.3 + h), lumps, world.x);
      sum = addRelief(sum, Relief(one.slope * window, mix(1.0, one.sunlit, window), one.bright * window));
    }
  }
  return sum;
}

// The few young craters large enough to throw rays, placed by the world's seed.
fn rayCraters(
  noise: texture_3d<f32>, s: sampler, p: vec3f, seed: vec3f, grain: f32, slant: f32, lumps: vec3f, sunward: vec3f, climb: f32,
) -> Relief {
  var sum = Relief(vec3f(0.0), 1.0, 0.0);
  for (var i = 0; i < 4; i++) {
    let j = f32(i);
    let spot = fract(seed * 7.13 + j * vec3f(0.618, 0.755, 0.414));
    let n = normalize(spot - 0.5 + vec3f(0.0, 0.0, 1e-3));
    let size = 0.012 + 0.018 * fract(j * 0.618 + seed.y);
    // Most pixels are nowhere near.
    if (dot(p, n) < 1.0 - 35.2 * size * size) { continue; } // beyond 8 radii
    let away = p - n;
    let level = away - p * dot(away, p);
    let v = level / size;
    let reach = length(v);
    if (reach > 8.0) { continue; }
    var one = Relief(vec3f(0.0), 1.0, 0.0);
    if (reach < 2.3) { one = crater(v, sunward, climb, size, size / grain, 1.5 * slant / size, 0.0, 1.0, fract(spot * 31.7), lumps, 0.0); }
    if (reach > 1.0) {
      // Thin and uneven, by noise that changes with the direction from the middle only.
      let streak = detail(noise, s, level / max(length(level), 1e-6) * 1.1 + n * 5.0, 0.0);
      one.bright += CRATER_RAYS * smoothstep(0.04, 0.17, streak.x) * clamp(0.7 + 3.0 * streak.y, 0.2, 1.0)
        * smoothstep(1.0, 1.8, reach) * (1.0 - smoothstep(3.0, 8.0, reach)) * smoothstep(CRATER_FADE_FROM, CRATER_FADE_FULL, size / grain);
    }
    sum = addRelief(sum, one);
  }
  return sum;
}

/** Craters of every size. world: as for craterLayer. coarse, middle, fine: the noise at p, for the rims of each size. */
fn allCraters(
  noise: texture_3d<f32>, s: sampler, p: vec3f, seed: vec3f, grain: f32, slant: f32, world: vec2f, pairs: f32, sun: vec3f,
  coarse: vec3f, middle: vec3f, fine: vec3f,
) -> Relief {
  var sum = Relief(vec3f(0.0), 1.0, 0.0);
  let high = dot(p, sun);
  if (high < -0.1) { return sum; } // nothing shows on the night side
  let level = sun - p * dot(sun, p);
  let flatness = max(length(level), 1e-4);
  let sunward = level / flatness;
  let climb = max(high, 0.0) / flatness;
  if (world.x < 0.5) { sum = rayCraters(noise, s, p, seed, grain, slant, coarse, sunward, climb); }
  // Worn worlds have fewer.
  let fewer = mix(1.0, 0.45, world.x);
  var frequency = 2.4;
  // The largest are rare, and of the finest one to a cell is enough.
  var shares = array<f32, 8>(0.25, 0.5, 0.8, 1.0, 1.0, 1.0, 0.5, 0.45);
  let late = pow(CRATER_LATE, 1.0 - pairs);
  for (var layer = 0; layer < 8; layer++) {
    // Finer layers than the pixels can show are not searched.
    if (frequency * grain * CRATER_FADE_FROM > CRATER_LARGEST) { break; }
    let share = shares[layer];
    // Features of about a fifth to a third of these craters, as far as the noise at hand goes.
    let lumps = select(select(fine, middle, frequency < 40.0), coarse, frequency < 8.0);
    let own = fract(seed + f32(layer) * vec3f(0.37, 0.59, 0.83));
    sum = addRelief(sum, craterLayer(noise, s, p, frequency, share * fewer, seed, own, grain, slant, world, late, lumps, sunward, climb));
    frequency *= CRATER_STEP;
  }
  // Bright ground shows fully with the sun high, and fades away as it sinks.
  sum.bright *= smoothstep(0.05, 0.6, high);
  return sum;
}`, [common]);

/** Airless worlds and deserts. ball.w: 1 for polar caps, and for craters that are few and worn. */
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
  // A pixel seen at a slant is longer than grain, by up to this.
  let slant = g / pow(max(m.facing, 0.02), 0.3);
  // Warmer rock, as on Mercury, is crowded with craters all over.
  let crowded = smoothstep(0.03, 0.06, colour.r - colour.b) * (1.0 - ball.w);
  let dents = allCraters(noise, s, p, seed, g, slant, vec2f(ball.w, crowded), groundDetail.y, sun, f1.xyz, f2.xyz, f3.xyz);

  // Dark plains and pale highlands.
  let plains = smoothstep(-0.07, 0.10, broad.x + 0.45 * middling.x + 0.15 * f1.x + 0.08 * f2.x);
  let patches = 1.0 + 0.5 * middling.y + 0.33 * f4.y;
  let hue = vec3f(1.0 + 0.12 * broad.z, 1.0, 1.0 - 0.12 * broad.z);
  var surface = colour * hue * mix(0.56, 1.12, plains) * clamp(patches, 0.4, 1.6) * (1.0 + min(dents.bright, 1.2));
  let cap = smoothstep(0.945, 0.965 + g, abs(p.y) + 0.14 * middling.z + 0.07 * f1.z + 0.04 * f2.z) * ball.w;
  surface = mix(surface, vec3f(0.74, 0.70, 0.67), cap);

  // The relief only tilts the surface, so it shows where the light falls at a slant. Between the craters lie bumps:
  // the slope of a height towards the sun, from a second read a little that way, turned as each band of noise is.
  let high = dot(p, sun);
  let level = sun - p * high;
  let sunward = level / max(length(level), 1e-4);
  var steep = 0.0;
  let rough = CRATER_ROUGH * groundDetail.x;
  if (rough > 0.0 && high > -0.1) {
    let nudge = TURN * sunward * CRATER_REACH;
    let turned = TURN * nudge;
    // Mostly fine grain. Each band fades out, and is not read, where its bumps are too small for the pixels.
    let rise = 0.8 * (detail(noise, s, t * 41.0 + seed.yxz + nudge, 41.0 * g).w - f2.w)
      + detail(noise, s, TURN * t * 150.0 + seed.zyx + turned, 150.0 * g).w - f3.w
      + detail(noise, s, t * 520.0 + seed + nudge, 520.0 * g).w - f4.w;
    // Gentler as the sun sinks, alike on both sides of a bump, so that the shaded side keeps its shape.
    let low = 0.05 + max(high, 0.0);
    steep = rough * CRATER_GRADE / CRATER_REACH * rise * min(low / 0.3, 1.0);
    steep /= 1.0 + abs(steep) / (2.0 * low);
  }
  let tilted = normalize(p - (dents.slope + sunward * steep) * (1.0 - 0.6 * cap));
  let day = max((dot(tilted, sun) + 0.03) / 1.03, 0.0) * smoothstep(-0.10, 0.10, high) * mix(dents.sunlit, 1.0, 0.6 * cap);
  let light = surface * (day * SUNLIGHT + 0.0012) * mix(0.75, 1.0, smoothstep(0.0, 0.5, m.facing));
  return vec4f(light, 1.0) * m.cover * ball.z;
}`, [craters]);

export const ringParts = wgsl(/* wgsl */ `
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

// What Saturn's own rings hide at a distance from the axis, in km, broadly: enough to agree with rings.wgsl.ts.
fn saturnHides(r: f32, soft: f32) -> f32 {
  var hides = 0.29 * smoothstep(74660.0 - soft, 74660.0 + soft, r);
  hides = mix(hides, 0.75, smoothstep(92000.0 - soft, 92000.0 + soft, r));
  hides = mix(hides, 0.97, smoothstep(99000.0 - soft, 106000.0 + soft, r));
  hides = mix(hides, 0.22, smoothstep(117580.0 - soft, 117580.0 + soft, r));
  hides = mix(hides, 0.68, smoothstep(122170.0 - soft, 122170.0 + soft, r));
  return hides * (1.0 - smoothstep(136775.0 - soft, 136775.0 + soft, r));
}

// Sunlight left on the planet below the rings.
fn ringShade(noise: texture_3d<f32>, s: sampler, p: vec3f, sun: vec3f, rings: vec2f, seed: vec3f, grain: f32) -> f32 {
  let height = -p.y * sun.y;
  if (height <= 0.0) { return 1.0; }
  let r = length((p + sun * (height / max(sun.y * sun.y, 1e-6))).xz);
  if (rings.x < 0.0) {
    let under = saturnHides(r * ${SATURN_KM}.0, (0.004 + 2.0 * grain) * ${SATURN_KM}.0);
    return 1.0 - 0.8 * (1.0 - pow(1.0 - under, 1.0 / max(abs(sun.y), 0.2))) * smoothstep(0.0, 0.012, abs(sun.y));
  }
  let soft = 0.03 + 2.0 * grain;
  let inside = smoothstep(rings.x - soft, rings.x + soft, r) * (1.0 - smoothstep(rings.y - soft, rings.y + soft, r));
  if (inside <= 0.0) { return 1.0; }
  let hides = 1.0 - exp(-ringMatter(noise, s, clamp(r, rings.x, rings.y), rings, seed, soft) / max(abs(sun.y), 0.2));
  return 1.0 - 0.8 * inside * hides * smoothstep(0.0, 0.06, abs(sun.y));
}`, [common]);

/**
 * A great storm in the clouds. storm: its longitude, latitude and half-widths east to west and north to south, or all
 * 0 without one. tint: its colour, and how far its inside has turned. e below is east and north of its middle in
 * half-widths, so that 1 is its red edge.
 */
const storms = wgsl(/* wgsl */ `
const STORM_ROUND = 1.45; // the bands part round a cylinder of this radius

struct Parted {
  p: vec3f,   // where the bands are to be read
  e: vec2f,
  f: vec2f,   // and the same for p
  curl: vec2f,   // how far the eddies west of it have carried this point, in half-widths and half-heights
  squeeze: f32, // and how much closer together they bring what is read there, at least 1
}

fn stormWay(longitude: f32, latitude: f32) -> vec3f {
  return vec3f(cos(latitude) * cos(longitude), sin(latitude), -cos(latitude) * sin(longitude));
}

// Takes the bands round the storm, as a flow goes round a cylinder, which stretches no noise. West of it, where the
// belt is torn up, curls ruffle them as well.
fn partBands(noise: texture_3d<f32>, s: sampler, p: vec3f, storm: vec4f, g: f32) -> Parted {
  let away = atan2(-p.z, p.x) - storm.x;
  let east = away - 6.2831853 * round(away / 6.2831853);
  let e = vec2f(east * cos(storm.y), asin(clamp(p.y, -1.0, 1.0)) - storm.y) / storm.zw;
  // Short of the whole way, or the bands inside would be read along one line, and streak.
  // Fully only to the north: to the south the bands, bent hard, would ring it like a target.
  let side = mix(0.2, 0.6, smoothstep(-0.7, 0.7, e.y / max(length(e), 0.3)));
  let k = side * STORM_ROUND * STORM_ROUND / max(dot(e, e), STORM_ROUND * STORM_ROUND);
  var f = e + e * vec2f(k, -k) * (1.0 - smoothstep(2.5, 5.0, length(e)));
  var curl = vec2f(0.0);
  var squeeze = 1.0;
  if (stormWest(e) > 0.0 && e.y > -0.5 && e.y < 4.0) {
    // Faded to nothing at the edges of the area, which would show as lines.
    let within = smoothstep(-0.5, 0.6, e.y) * (1.0 - smoothstep(3.0, 4.0, e.y));
    let wound = eddies(noise, s, e, storm.z / storm.w, g / storm.w);
    curl = (wound.xy - e) * within;
    squeeze = 1.0 + (wound.z - 1.0) * within;
    f += curl;
  }
  let at = storm.xy + f * storm.zw / vec2f(cos(storm.y), 1.0);
  return Parted(stormWay(at.x, at.y), e, f, curl, squeeze);
}

// How much the belt is torn up here: from the storm's north-west shoulder westwards, fading out further on.
fn stormWest(e: vec2f) -> f32 {
  return smoothstep(-12.0, -6.0, e.x) * (1.0 - smoothstep(-2.0, -0.6, e.x));
}

// Where a point of the torn belt came from: wound round eddies of unlike sizes, scattered through its height, and
// sheared along the flow. aspect: the storm's width for its height, so that eddies are round. z: how much closer the
// winding brings what is read there.
fn eddies(noise: texture_3d<f32>, s: sampler, e: vec2f, aspect: f32, pixel: f32) -> vec3f {
  // East, north, radius in half-heights, and how far round. Three that show from afar, the rest small.
  var each = array<vec4f, 8>(
    vec4f(-1.6, 1.8, 0.42, 1.6), vec4f(-4.4, 1.15, 0.78, -1.3), vec4f(-7.7, 1.55, 0.6, 1.0), vec4f(-2.5, 1.1, 0.2, -2.0),
    vec4f(-3.1, 1.75, 0.16, 2.0), vec4f(-5.9, 1.8, 0.28, 1.7), vec4f(-6.3, 0.75, 0.18, -2.0), vec4f(-9.3, 1.0, 0.24, 1.5),
  );
  var w = vec2f(e.x * aspect, e.y);
  var squeeze = 1.0;
  for (var i = 0; i < 8; i++) {
    let middle = vec2f(each[i].x * aspect, each[i].y);
    let away = w - middle;
    let size = each[i].z;
    if (any(abs(away) > vec2f(2.0 * size))) { continue; }
    // Down to exactly nothing further out: a jump would show as a line.
    let far = dot(away, away) / (size * size);
    let strength = max(exp(-far) - 0.02, 0.0);
    let a = each[i].w * strength;
    squeeze += abs(a) * far;
    w = middle + vec2f(away.x * cos(a) - away.y * sin(a), away.x * sin(a) + away.y * cos(a));
  }
  let shear = detail(noise, s, vec3f(w * vec2f(0.2, 0.45), 0.37), 0.45 * pixel * squeeze);
  let small = detail(noise, s, vec3f(w * vec2f(0.55, 1.1) + shear.xy * 0.5, 0.81), 1.1 * pixel * squeeze);
  w += stormWest(e) * (shear.zw * vec2f(2.4, 0.6) + small.xy * vec2f(0.8, 0.4));
  return vec3f(w.x / aspect, w.y, min(squeeze + 0.3 * stormWest(e), 2.0));
}

// Paints the belt that arches over the storm, its torn part to the west, the pale collar and the storm itself over the
// bands. ruffle: how far the bends of the bands have moved this latitude, in half-heights. tone: and their brightness.
fn paintStorm(
  noise: texture_3d<f32>, s: sampler, below: vec3f, planet: vec3f, at: Parted, storm: vec4f, tint: vec4f, g: f32,
  ruffle: f32, tone: f32,
) -> vec3f {
  let e = at.e;
  let f = at.f;
  let pixel = g / storm.w; // in half-heights
  var c = below;

  // One belt, ruffled like the others. It arches over the storm, which sits in the hollow, stays thin over the top,
  // thickens to the east, and fades into the ordinary bands far off.
  let q = e + at.curl;
  // Less ruffled over the top, where it is thin and must not slip under the collar.
  let y = q.y + ruffle * (0.7 - 0.45 * exp(-q.x * q.x / 3.0));
  let east = smoothstep(0.2, 3.5, q.x);
  let middle = 1.22 + 0.3 * east + 0.73 * exp(-q.x * q.x / 3.2);
  let thick = 0.6 + 0.32 * east - 0.14 * exp(-q.x * q.x / 2.0);
  let reach = smoothstep(-12.0, -7.0, e.x) * (1.0 - smoothstep(6.0, 12.0, e.x));
  let off = abs(y - middle);
  let belt = reach * (1.0 - smoothstep(thick - 0.2, thick + 0.2 + pixel, off));
  let shade = clamp(1.0 + 1.1 * (tone - 1.0), 0.65, 1.18);
  let deep = smoothstep(0.3, 2.5, e.x);
  let brown = planet * shade * mix(vec3f(0.54, 0.32, 0.21), vec3f(0.49, 0.26, 0.18), deep);
  c = mix(c, brown, 0.94 * belt);

  // West of it the belt is torn into curls of brown and cream, with flecks of bluish white, calmer further west. Each
  // noise bends the next only a little, or it would be drawn finer than it says.
  let torn = stormWest(e) * (1.0 - smoothstep(thick, thick + 0.7 + pixel, off));
  if (torn > 0.0) {
    let w = vec2f(q.x * storm.z / storm.w, y);
    let size = pixel; // already widened by the squeeze
    let broad = detail(noise, s, vec3f(w * vec2f(0.25, 0.7), 0.59), 0.45 * size);
    let fine = detail(noise, s, vec3f(w * vec2f(0.8, 1.7) + broad.zw * 0.3, 0.23), 0.85 * size);
    let grit = detail(noise, s, vec3f(w * vec2f(2.5, 5.0) + fine.xy * 0.25, 0.9), 6.0 * size);
    let finer = detail(noise, s, vec3f(w * vec2f(9.0, 17.0) + grit.xy * 0.15, 0.4), 20.0 * size);
    let calm = mix(0.35, 1.0, smoothstep(-9.0, -2.5, e.x));
    let soft = 0.3 * size;
    let pale = smoothstep(-0.14 - soft, 0.34 + soft, broad.x + 1.3 * fine.x + 0.7 * grit.x + 0.4 * finer.x);
    var curls = mix(brown, planet * vec3f(0.96, 0.85, 0.74), pale);
    let fleck = smoothstep(0.08 - soft, 0.2 + soft, fine.y + 0.8 * grit.y);
    curls = mix(curls, planet * vec3f(0.98, 1.04, 1.18), 0.6 * fleck);
    curls *= 1.0 + 0.25 * grit.z + 0.2 * finer.y;
    // Calmer, it is the plain belt again.
    c = mix(c, mix(mix(c, curls, 0.35), curls, calm), 0.9 * torn);
  }

  let r = length(e);
  if (r >= 4.6) { return c; }
  // Turned with the flow, and wound more the further out, so that strands trail as it goes round anticlockwise. Read
  // in these coordinates, which have no seam, and are smooth in the middle.
  let angle = 2.6 * sqrt(r * r + 0.1) - tint.w;
  let turned = vec2f(e.x * cos(angle) - e.y * sin(angle), e.x * sin(angle) + e.y * cos(angle));
  let around = vec3f(turned * 0.22, sqrt(r * r + 0.04) * 0.75);
  let broad = detail(noise, s, around, 0.9 * pixel);
  // Broad arms, which still show from where a flight ends.
  let arms = detail(noise, s, around * vec3f(0.65, 0.65, 0.6) + 0.15, 0.55 * pixel);
  let strands = detail(noise, s, around * 2.7 + broad.xyz * 0.25 + 0.4, 3.2 * pixel);
  let fine = detail(noise, s, around * 9.0 + strands.xyz * 0.3 + 0.7, 11.0 * pixel);
  let finest = detail(noise, s, around * 34.0 + fine.xyz * 0.3 + 0.2, 41.0 * pixel);
  let wobble = 0.16 * broad.w + 0.1 * strands.w + 0.04 * fine.w;

  // The collar: the planet's own cream, a little paler. It shows where it presses into the belt, in the north and
  // north-east, and elsewhere melts away into the zone round it, unevenly.
  let north = smoothstep(-0.3, 0.8, (e.y + 0.5 * e.x) / max(r, 0.5));
  // Its unevenness comes from noise that is not wound, which would draw rings round the storm.
  let lumps = detail(noise, s, vec3f(e * vec2f(0.3, 0.42), 0.71), 0.42 * pixel);
  let wide = r + 0.7 * lumps.x;
  let collar = 1.0 - smoothstep(mix(0.9, 1.3, north) - pixel, mix(2.4, 1.65, north) + pixel, wide);
  let cream = planet * vec3f(1.09, 1.08, 1.05) * (1.0 + 0.6 * lumps.y);
  c = mix(c, cream, collar * clamp(mix(0.42, 0.88, north) + 1.7 * lumps.z, 0.0, 1.0));
  // Orange drifts off the edge in places, drawn out by the flow.
  let drift = smoothstep(0.02, 0.17, strands.y + 0.8 * broad.x) * (1.0 - smoothstep(1.0, 1.75 + pixel, r));
  c = mix(c, tint.rgb * vec3f(1.2, 1.7, 2.0), 0.6 * drift);
  let low = e.y + 0.35 + wobble - 0.06 * e.x;
  let tongue = smoothstep(0.5, 1.6, e.x) * (1.0 - smoothstep(2.0, 4.5, e.x)) * exp(-low * low * (3.0 + 2.0 * e.x));
  c = mix(c, planet * vec3f(1.14, 1.08, 1.0), 0.8 * tongue);

  // The storm: red-orange, darker in the middle, paler towards its soft edge.
  let soft = clamp(pixel, 0.09, 0.9);
  let edge = r + 0.6 * wobble + 0.09 * strands.x;
  let red = 1.0 - smoothstep(1.0 - soft, 1.0 + soft, edge);
  if (red > 0.0) {
    var inside = mix(tint.rgb, tint.rgb * vec3f(0.80, 0.62, 0.60), 0.8 * (1.0 - smoothstep(0.0, 0.75, r + wobble)));
    inside = mix(inside, tint.rgb * vec3f(1.15, 1.6, 1.9), 0.45 * smoothstep(0.65, 1.05, edge));
    inside *= clamp(1.0 + 1.3 * arms.x + 1.0 * broad.x + 1.6 * strands.x + 0.8 * fine.x + 0.45 * finest.x, 0.5, 1.5);
    inside = mix(inside, tint.rgb * vec3f(0.62, 0.45, 0.45), 0.6 * smoothstep(0.02, 0.17, strands.z + 0.7 * arms.y));
    inside = mix(inside, tint.rgb * vec3f(1.2, 1.75, 2.0), 0.45 * smoothstep(0.03, 0.18, arms.z + 0.6 * strands.y));
    // Thin darker threads wound along the flow.
    inside *= 1.0 - 0.22 * (1.0 - smoothstep(0.0, 0.1 + pixel, abs(strands.z + 0.4 * fine.z))) * (1.0 - smoothstep(0.015, 0.05, 3.2 * pixel));
    c = mix(c, inside, red);
  }
  return c;
}`, [common]);

/** Worlds of cloud, with bands around their axis, and rings if they have any. ball.w: how strongly the bands show. */
export const gas = wgslFn(/* wgsl */ `
fn gasLight(
  ${PARAMETERS}, storm: vec4f, tint: vec4f,
) -> vec4f {
  let m = meetBall(ray, forward, toward, ball, pixelAngle);
  var planet = vec4f(0.0);
  if (m.cover > 0.0) {
    var p = m.normal;
    let g = m.grain;
    let contrast = ball.w;

    // A few long-lived storms, which wind up the bands around them. None near the great one.
    var great = vec3f(0.0);
    if (storm.z > 0.0) { great = stormWay(storm.x, storm.y); }
    var oval = 0.0;
    for (var i = 0; i < 4; i++) {
      let k = f32(i);
      let height = 0.16 + 0.40 * fract(k * 0.618 + seed.x);
      let middle = pointAt(select(-height, height, (i & 1) == 1), fract(k * 0.7549 + seed.y));
      if (dot(p, middle) < 0.7 || (storm.z > 0.0 && dot(middle, great) > 0.85)) { continue; }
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

    // Only near the great storm is there anything more to do.
    var at: Parted;
    let near = storm.z > 0.0 && dot(m.normal, great) > 0.4;
    if (near) {
      at = partBands(noise, s, p, storm, g);
      p = at.p;
    }
    // The eddies squeeze the bands together, so read them as for coarser pixels there.
    var blur = g;
    if (near) { blur = g * at.squeeze; }

    let bend = detail(noise, s, p * 0.8 + seed, 0.8 * blur);
    let curl = detail(noise, s, TURN * p * 2.9 + bend.xyz * 0.3 + seed.yzx, 2.9 * blur);
    // Drawn out along the bands.
    let drawn = p * vec3f(1.0, 5.0, 1.0) + curl.xyz * vec3f(0.12, 0.4, 0.12);
    let wisps = detail(noise, s, drawn * 1.6 + seed.zxy, 8.0 * blur);
    let threads = detail(noise, s, drawn * 6.1 + seed.yxz, 30.5 * blur);
    let hairs = detail(noise, s, drawn * 23.0 + seed, 115.0 * blur);
    let y = p.y + 0.045 * bend.w + 0.07 * curl.w + 0.05 * wisps.w + 0.02 * threads.w;
    let bands = detail(noise, s, vec3f(seed.x, y * 0.95 + seed.y, seed.z), 0.95 * blur);
    let stripes = detail(noise, s, vec3f(seed.z, y * 3.1 + seed.x, seed.y), 3.1 * blur);

    let tone = 1.0 + contrast * (1.7 * bands.x + 1.2 * stripes.y + 0.7 * wisps.x + 0.6 * threads.x + 0.5 * hairs.x);
    // Where the bands are too fine to see, their average remains.
    let dark = contrast * mix(smoothstep(-0.03, 0.20, bands.z + 0.6 * stripes.z + 0.3 * wisps.z), 0.35, smoothstep(0.015, 0.06, 3.1 * blur));
    var surface = colour * clamp(tone, 0.4, 1.5) * mix(vec3f(1.0), vec3f(0.80, 0.58, 0.42), dark);
    surface = mix(surface, colour * vec3f(1.05, 0.72, 0.55), 0.6 * contrast * smoothstep(0.35, 0.9, oval));
    if (near) { surface = paintStorm(noise, s, surface, colour, at, storm, tint, blur, (y - p.y) / storm.w, tone); }

    let lit = dot(m.normal, sun);
    var day = max((lit + 0.06) / 1.06, 0.0);
    if (rings.y > 0.0) { day *= ringShade(noise, s, m.normal, sun, rings, seed, g); }
    let light = surface * (day * SUNLIGHT + 0.0010) * mix(0.38, 1.0, pow(m.facing, 0.6));
    planet = vec4f(light, 1.0) * m.cover;
  }
  if (rings.x > 0.0) {
    let ring = meetRings(noise, s, ray, toward, ball.x, sun, colour, seed, rings, m.pixel);
    // The plane of the rings holds the centre, so this alone tells which is in front.
    if (ring.distance < m.middle) { planet = ring.light + planet * (1.0 - ring.light.a); }
    else { planet = planet + ring.light * (1.0 - planet.a); }
  }
  return planet * ball.z;
}`, [ringParts, storms]);

/** A star's glow and surface, which the bent sky beside a small black hole draws too (bare.wgsl.ts). */
export const starLooks = wgsl(/* wgsl */ `
// Thin gas around the star, added up along the ray: 1 at the edge of the disc seen from afar. distance: in its radii.
fn starAir(angle: f32, distance: f32, colour: vec3f) -> vec3f {
  let gas = (3.14159265 - angle) / (3.14159265 * max(distance * sin(angle), 1e-3));
  let fade = smoothstep(1.0 / ${wgslNumber(CORONA)}, 2.6 / ${wgslNumber(CORONA)}, gas);
  return colour * mix(vec3f(1.0), colour, 0.5) * 0.10 * ${wgslNumber(STARLIGHT)} * pow(clamp(gas, 0.0, 1.0), 2.6) * fade;
}

// Only Cygnus X-1's blue giant, of those shown this way.
fn starIsHot(colour: vec3f) -> bool { return colour.b > colour.r; }

// How much of the thin gas's glow a star keeps: one with a face less than others, and a hot one a little more again.
fn starGas(colour: vec3f, face: f32) -> f32 {
  return select(1.0, select(0.4, 0.55, starIsHot(colour)), face > 0.0);
}

// p: the point of the surface, along the star's own axes. g: the size of a pixel there. face: as Body.face, or 0.
fn starFace(noise: texture_3d<f32>, s: sampler, p: vec3f, facing: f32, g: f32, colour: vec3f, seed: vec3f, slow: f32, face: f32) -> vec3f {
  let drift = vec3f(0.0, slow, 0.0);
  if (face > 0.0 && starIsHot(colour)) {
    // A hot giant: cells of rising gas at two sizes, bright within and parted by darker lanes, all of low contrast.
    let bend = detail(noise, s, p * 0.5 + seed + drift, 0.5 * g);
    let t = TURN * p + bend.xyz * 0.12;
    let great = detail(noise, s, t * 3.0 + seed.yzx - drift, 3.0 * g);
    let small = detail(noise, s, TURN * t * 12.0 + seed.zxy + drift, 12.0 * g);
    let grains = smoothstep(-0.1, 0.1, small.y) + smoothstep(-0.1, 0.1, small.w) - 1.0;
    let cells = 1.0 + 0.09 * (smoothstep(-0.12, 0.12, great.x) - 0.5) * smoothstep(0.0, 0.01, abs(great.x) + abs(great.y))
      + 0.075 * grains + 0.015 * great.z + 0.015 * bend.w;
    // White-hot in the middle, and falling smoothly to a deeper blue at the edge.
    let deep = mix(vec3f(0.04, 0.11, 0.5), colour * colour, smoothstep(0.0, 0.8, facing));
    let tint = mix(deep, vec3f(0.72, 0.86, 1.0), pow(facing, 3.0));
    return tint * (0.34 + 0.6 * facing * facing) * cells * ${wgslNumber(STARLIGHT)} * 1.15 * face;
  }
  if (face > 0.0) {
    // Few, large, soft cells with smaller ones within, and an edge that is darker and deeper in colour.
    // detail has 64 cells to each unit of its point.
    let bend = detail(noise, s, p * 0.08 + seed + drift, 0.08 * g);
    let t = TURN * p + bend.xyz * 0.25;
    let great = detail(noise, s, t * 0.22 + seed.yzx - drift, 0.22 * g);
    let small = detail(noise, s, TURN * t * 0.7 + seed.zxy + drift, 0.7 * g);
    let cells = clamp(1.0 + 1.9 * great.x + 1.4 * small.y + 0.8 * bend.w, 0.5, 1.5);
    let rim = mix(vec3f(0.1, 0.2, 0.48), vec3f(1.0), pow(facing, 0.8));
    return colour * colour * rim * cells * ${wgslNumber(STARLIGHT)} * 1.15 * face;
  }
  let broad = detail(noise, s, p * 0.9 + seed + drift, 0.9 * g);
  let q = TURN * p + broad.xyz * 0.2;
  let cells = detail(noise, s, q * 4.0 + seed.yzx - drift, 4.0 * g);
  let r = TURN * q;
  let grains = detail(noise, s, r * 17.0 + seed.zxy + drift, 17.0 * g);
  let fine = detail(noise, s, q * 70.0 + seed - drift, 70.0 * g);
  let shimmer = 1.0 + 0.35 * broad.x + 0.45 * cells.x + 0.5 * grains.x + 0.5 * fine.x;
  // The edge is dimmer and warmer.
  let edge = 1.0 - vec3f(0.42, 0.56, 0.72) * (1.0 - facing);
  return colour * edge * clamp(shimmer, 0.5, 1.5) * ${wgslNumber(STARLIGHT)} * 1.15;
}`, [common]);

/** A shining disc with a soft glow around it. ball.w: slow drift of its grains, 0..1. */
export const star = wgslFn(/* wgsl */ `
fn starLight${INPUTS} {
  let m = meetBall(ray, forward, toward, ball, pixelAngle);
  // rings.x: Body.face, as a star has no rings.
  let glow = starAir(m.angle, ball.x, colour) * starGas(colour, rings.x);
  if (m.cover <= 0.0) { return vec4f(glow * ball.z, 0.0); }
  let light = starFace(noise, s, m.normal, m.facing, m.grain, colour, seed, ball.w, rings.x);
  return vec4f(mix(glow, light, m.cover), m.cover) * ball.z;
}`, [common, starLooks]);

/** A body too small to resolve: a soft point like those of StarLayer. spot: its centre in pixels. */
export const point = wgslFn(/* wgsl */ `
fn pointLight(pixel: vec2f, spot: vec2f, light: vec3f, softness: f32) -> vec4f {
  let away = pixel - spot;
  return vec4f(light * exp(-0.5 * dot(away, away) / (softness * softness)), 0.0);
}`);
