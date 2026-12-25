import { wgsl, wgslFn } from 'three/tsl';
import { common } from './common.wgsl';
import { INPUTS } from './inputs';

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
