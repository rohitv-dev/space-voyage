/**
 * The arithmetic of rockLight and its craters in bodies.wgsl.ts, copied, with the real noise, to check that craters are
 * whole, to count them, and to see the ground without the card. Names and order follow the shader.
 */
import { createNoise } from '../src/render/blackhole/noise';
import { shots, viewFromShot, type Shot, type ShotName } from '../src/debug/shots';
import { displacement } from '../src/space/frames';
import { add, cross, dot, length, normalize, scale, type Vec3 } from '../src/space/vec3';
import { sidesOf } from '../src/world/directions';
import { seededRandom } from '../src/world/random';
import { handcrafted } from '../src/world/handcrafted';

export const DENSITY = 1.0, CLUMPS = 0.85, FRESH = 0.1, DEPTH = 0.42, FLAT_DEPTH = 0.22, BIG_DEPTH = 0.05, RIM = 0.09,
  SHADOW_SOFT = 0.05, BEND = 0.06, WARP = 0.45, UNEVEN = 2.5, APRON = 0.9, RAYS = 0.8, ROUGH = 1.0, GRADE = 0.045,
  REACH = 0.025, LARGEST = 0.27, STEP = 2.35, SMALLEST = LARGEST / STEP, EVEN = 0.2, FADE_FROM = 2.6, FADE_FULL = 5.5, LATE = 4;

/** What the ground may cost, as the shader is told: the slopes of its bumps, and how early second craters show. */
export interface Ground { readonly bumps: number; readonly pairs: number }
export const FULL: Ground = { bumps: 1, pairs: 1 };
/** How many times larger in pixels the second crater of a cell must be to show. */
export const lateFor = (pairs: number) => LATE ** (1 - pairs);

export interface World { readonly seed: Vec3; readonly colour: Vec3; readonly worn: number; readonly crowded: number }

const fract = (x: number) => x - Math.floor(x);
const clamp = (x: number, low: number, high: number) => Math.min(high, Math.max(low, x));
export const smoothstep = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const each = (a: Vec3, f: (x: number, i: number) => number): Vec3 => [f(a[0], 0), f(a[1], 1), f(a[2], 2)];
/** p.yzx and the like, plus a shift. */
const from = (p: Vec3, by: Vec3): Vec3 => add(p, by);
const yzx = ([x, y, z]: Vec3): Vec3 => [y, z, x];
const zxy = ([x, y, z]: Vec3): Vec3 => [z, x, y];

/** A world of rock as BodiesLayer describes it to the shader. */
export function worldOf(seed: number, colour: Vec3, worn = seed % 5 === 3 ? 1 : 0): World {
  const random = seededRandom(seed);
  return { seed: [random(), random(), random()], colour, worn, crowded: smoothstep(0.03, 0.06, colour[0] - colour[2]) * (1 - worn) };
}

export function namedWorld(name: string): World {
  const { body } = handcrafted.places().find((place) => place.name === name)!;
  return worldOf(body!.seed, body!.colour);
}

const data = createNoise(7).image.data as Uint8Array;
/** Reads of the noise so far, places in cells tried for a crater, and craters of the cells worked out. */
export const tally = { reads: 0, places: 0, craters: 0 };

type Noise = readonly [number, number, number, number];
const NOTHING: Noise = [0, 0, 0, 0];

export function detail(p: Vec3, size: number): Noise {
  const shows = 1 - smoothstep(0.015, 0.06, size);
  if (shows <= 0) return NOTHING;
  tally.reads++;
  const x = p[0] * 64 - 0.5, y = p[1] * 64 - 0.5, z = p[2] * 64 - 0.5;
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  const eased = (f: number) => f * f * f * (f * (f * 6 - 15) + 10);
  const u = eased(x - i), v = eased(y - j), w = eased(z - k);
  const out: [number, number, number, number] = [0, 0, 0, 0];
  for (let c = 0; c < 8; c++) {
    const a = c & 1, b = (c >> 1) & 1, d = c >> 2;
    const weight = (a ? u : 1 - u) * (b ? v : 1 - v) * (d ? w : 1 - w) / 255;
    const at = ((((k + d) & 63) * 64 + ((j + b) & 63)) * 64 + ((i + a) & 63)) * 4;
    for (let n = 0; n < 4; n++) out[n] += data[at + n] * weight;
  }
  for (let n = 0; n < 4; n++) out[n] = (out[n] - 0.5) * shows;
  return out;
}

const xyz = (n: Noise): Vec3 => [n[0], n[1], n[2]];
/** The shader's matrix TURN. */
export const turn = ([x, y, z]: Vec3): Vec3 => [-0.8 * y - 0.6 * z, 0.8 * x + 0.36 * y - 0.48 * z, 0.6 * x - 0.48 * y + 0.64 * z];

export function hash3(cell: Vec3): Vec3 {
  let x = (Math.imul(cell[0], 1664525) + 1013904223) | 0, y = (Math.imul(cell[1], 1664525) + 1013904223) | 0, z = (Math.imul(cell[2], 1664525) + 1013904223) | 0;
  const stir = () => { x = (x + Math.imul(y, z)) | 0; y = (y + Math.imul(z, x)) | 0; z = (z + Math.imul(x, y)) | 0; };
  stir();
  x ^= x >>> 16; y ^= y >>> 16; z ^= z >>> 16;
  stir();
  return [(x >>> 0) / 4294967296, (y >>> 0) / 4294967296, (z >>> 0) / 4294967296];
}

/** How crowded the ground around a point is: highland or plain, and the clumps. */
export function craterGround(p: Vec3, seed: Vec3): [number, number] {
  const bend = detail(from(scale(p, 0.6), seed), 0);
  const q = add(turn(p), scale(xyz(bend), 0.35));
  const broad = detail(from(scale(q, 0.8), yzx(seed)), 0), middling = detail(from(scale(q, 3.1), zxy(seed)), 0);
  return [smoothstep(-0.07, 0.1, broad[0] + 0.45 * middling[0]), clamp(0.85 + 4 * middling[3], 0.3, 1)];
}

/** One range of crater sizes. */
export interface Range { readonly frequency: number; readonly share: number; readonly own: Vec3 }

export function ranges(world: World): Range[] {
  const fewer = mix(1, 0.45, world.worn);
  return Array.from({ length: 8 }, (_, layer) => ({
    frequency: 2.4 * STEP ** layer,
    share: [0.25, 0.5, 0.8, 1, 1, 1, 0.5, 0.45][layer] * fewer,
    own: each(world.seed, (s, i) => fract(s + layer * [0.37, 0.59, 0.83][i])),
  }));
}

/** What is fixed about one crater, wherever it is seen from. */
export interface Crater {
  readonly frequency: number;
  /** The point of its cell, from the middle of the world, in cells, and the ground below it. */
  readonly middle: Vec3;
  readonly n: Vec3;
  /** In cells, and in the world's radii. */
  readonly radius: number;
  readonly size: number;
  readonly chance: number;
  readonly age: number;
  readonly young: number;
  readonly wear: number;
  readonly k: Vec3;
  /** The second of its cell. */
  readonly second: boolean;
}

export const shiftOf = ({ own }: Range): Vec3 => each(own, (o) => o * 19 + 3);

/** The craters of a cell, or nothing for those that the ground there does not allow. */
export function cratersIn(world: World, range: Range, cell: Vec3, wanted: (radius: number, middle: Vec3, young: number, j: number) => boolean = () => true, places = 2): Crater[] {
  const { frequency } = range, shift = shiftOf(range), most = range.share * DENSITY, found: Crater[] = [];
  const bare = frequency < 20 ? 0.03 : frequency > 300 ? (world.worn > 0.5 ? 0.05 : 0.1) : 0.15;
  const skew = 1 - (SMALLEST * SMALLEST) / (LARGEST * LARGEST);
  const hashed = hash3(cell);
  for (let j = 0; j < places; j++) {
    const h = j === 0 ? hashed : each(hashed, (_, i) => fract(zxy(hashed)[i] * 127.1 + [hashed[1], hashed[0], hashed[2]][i] * 311.7));
    const chance = fract(h[0] * 7.31 + h[1] * 13.7 + h[2] * 3.3);
    if (chance >= most) continue;
    const k = each(h, (_, i) => fract(zxy(h)[i] * 61.7 + yzx(h)[i] * 23.3));
    const radius = SMALLEST / Math.sqrt(1 - skew * k[0] * (1 + EVEN * (1 - k[0])));
    const middle = sub(add(cell, h), shift), far = length(middle), off = far - frequency;
    const n = scale(middle, 1 / far), age = k[2], size = radius / frequency;
    const young = age < FRESH && world.worn < 0.5 && size < 0.04 ? 1 : 0;
    if (off * off > 0.19 - 1.5625 * radius * radius || !wanted(radius, middle, young, j)) continue;
    let land = 1;
    if (world.crowded < 1) {
      const ground = craterGround(n, world.seed);
      land = Math.max(ground[0], world.crowded);
      if (chance >= most * ground[1] * mix(bare, 1, land)) continue;
    } else if (chance >= most * CLUMPS) continue;
    const old = Math.min(0.3 + 0.9 * Math.sqrt(Math.max(age - FRESH, 0) / (1 - FRESH)), 1);
    let wear = (young ? (age / FRESH) * 0.15 : old) * mix(0.4, 1, land);
    if (size >= 0.04) wear = Math.max(wear, 0.6);
    wear = mix(wear, 1, 0.5 * world.worn);
    found.push({ frequency, middle, n, radius, size, chance, age, young, wear, k: each(k, (x, i) => fract(x * 17.3 + h[i])), second: j === 1 });
  }
  return found;
}

/** The share of a crater that is there at a point: the fade at the limit of the cells searched. */
export const windowAt = (crater: Crater, p: Vec3): number => 1 - smoothstep(0.43, 0.5, length(sub(scale(p, crater.frequency), crater.middle)));

interface Relief { slope: Vec3; sunlit: number; bright: number }
const flat = (): Relief => ({ slope: [0, 0, 0], sunlit: 1, bright: 0 });
const addRelief = (a: Relief, slope: Vec3, sunlit: number, bright: number) => { a.slope = add(a.slope, slope); a.sunlit *= sunlit; a.bright += bright; };

export function crater(v: Vec3, sunward: Vec3, climb: number, size: number, pixels: number, blur: number, wear: number, young: number, k: Vec3, lumps: Vec3, worn: number) {
  const shows = smoothstep(FADE_FROM, FADE_FULL, pixels);
  const r = Math.max(length(v), 1e-4), outward = scale(v, 1 / r);
  const large = smoothstep(0.006, 0.012, size);
  const axis = normalize([k[0] - 0.5, k[1] - 0.5, k[2] - 0.5 + 1e-3]);
  const two = dot(outward, axis), three = dot(outward, yzx(axis));
  const broken = smoothstep(5, 9, pixels) * mix(0.4, 1, wear);
  const round = BEND * (0.5 + 0.5 * wear + 0.4 * large) * (2 * two * two - 1 + 0.8 * three * (4 * three * three - 3));
  const wave = clamp(round + WARP * broken * lumps[0], -0.18, 0.18);
  const t = r * (1 + wave);
  const big = smoothstep(0.012, 0.08, size);
  const shallow = mix(FLAT_DEPTH, BIG_DEPTH, big);
  const soft = worn > 0.5;
  const kept = soft ? mix(0.15, 1, k[0] * k[0] * k[0]) : mix(0.25, 1, smoothstep(0.08, 0.4, k[0]));
  const filled = mix(kept, 1, Math.max(large, young));
  const deep = mix(DEPTH, shallow, large) * mix(1, mix(soft ? 0.22 : 0.35, 0.6, big), wear) * filled;
  const rim = RIM * mix(1, shallow / FLAT_DEPTH, large) * mix(1, mix(soft ? 0.12 : 0.2, 0.5, big), wear) * Math.sqrt(filled) * clamp(1 + UNEVEN * broken * lumps[1], 0.35, 1.8);
  const start = 0.55 * large;
  const u = Math.max((t - start) / (1 - start), 0), w = Math.min(u, 1), shelf = 0.12 * large;
  let inside = -deep + (deep + rim) * (u * u + shelf * 16 * w * w * (1 - w) * (1 - w));
  let insideSlope = ((deep + rim) * (2 * u + shelf * 32 * w * (1 - w) * (1 - 2 * w))) / (1 - start);
  const peak = 0.35 * deep * large * (k[1] > 0.5 ? 1 : 0) * smoothstep(5, 10, pixels);
  const hill = Math.max(1 - (t * t) / 0.05, 0);
  inside += peak * hill * hill;
  insideSlope -= (peak * 4 * hill * t) / 0.05;
  const fall = Math.max((1.5 - t) / 0.5, 0);
  const outside = rim * fall * fall, outsideSlope = -4 * rim * fall;
  const wide = Math.max(large, worn);
  const rounded = mix(mix(0.04, 0.45, wear), mix(0.06, 0.6, wear), wide);
  const slumped = 1 + mix(3, 5, wide) * broken * Math.max(lumps[2], 0);
  const crest = Math.min(Math.max(rounded * slumped, blur), 0.5);
  const x = clamp((t - 1 + crest) / (2 * crest), 0, 1), blend = x * x * (3 - 2 * x);
  const height = mix(inside, outside, blend);
  const slope = mix(insideSlope, outsideSlope, blend) + ((3 * x * (1 - x)) / crest) * (outside - inside);
  let sunlit = 1;
  if (t < 1) {
    const along = dot(v, sunward) * (1 + wave);
    const reach = Math.sqrt(Math.max(along * along + 1 - t * t, 0)) - along;
    const edge = Math.min(Math.max(SHADOW_SOFT, blur), 1);
    const lit = clamp((reach * climb - (rim - height)) / (edge * (climb + Math.abs(slope)) + 1e-4) + 0.5, 0, 1);
    sunlit = 1 - (1 - mix(lit, 1, smoothstep(1 - edge, 1, t))) * shows;
  }
  const apron = clamp(2 - t, 0, 1);
  return { slope: scale(outward, slope * shows), sunlit, bright: young * APRON * apron * apron * shows };
}

/** A point on the ball as the shader works on it. */
interface Spot { readonly p: Vec3; readonly grain: number; readonly slant: number; readonly sunward: Vec3; readonly climb: number }

function craterLayer(sum: Relief, world: World, range: Range, spot: Spot, late: number, lumps: Vec3) {
  const { p, grain, slant, sunward, climb } = spot, { frequency } = range;
  const q = add(scale(p, frequency), shiftOf(range));
  const first = each(q, (x) => Math.floor(x - 0.5));
  const places = LARGEST > FADE_FROM * late * frequency * grain ? 2 : 1;
  for (let i = 0; i < 8; i++) {
    const cell: Vec3 = [first[0] + (i & 1), first[1] + ((i >> 1) & 1), first[2] + ((i >> 2) & 1)];
    const gap = each(q, (x, a) => Math.max(Math.abs(x - cell[a] - 0.5) - 0.5, 0));
    if (dot(gap, gap) >= 0.25) continue;
    let v: Vec3 = [0, 0, 0];
    tally.places += places;
    const pixelsOf = (radius: number, second: boolean) => radius / (frequency * grain * (second ? late : 1));
    // The tests that depend on the pixel, before the ground is read.
    const near = (radius: number, middle: Vec3, young: number, j: number) => {
      if (pixelsOf(radius, j === 1) <= FADE_FROM) return false;
      const n = normalize(middle), away = scale(sub(p, n), frequency);
      v = scale(sub(away, scale(p, dot(away, p))), 1 / radius);
      return dot(v, v) <= (young ? 6 : 3.4) && length(sub(scale(p, frequency), middle)) < 0.5;
    };
    for (const one of cratersIn(world, range, cell, near, places)) {
      near(one.radius, one.middle, one.young, one.second ? 1 : 0); // sets v again, for this crater
      tally.craters++;
      const window = windowAt(one, p);
      const made = crater(v, sunward, climb, one.size, pixelsOf(one.radius, one.second), (1.5 * slant) / one.size, one.wear, one.young, one.k, lumps, world.worn);
      addRelief(sum, scale(made.slope, window), mix(1, made.sunlit, window), made.bright * window);
    }
  }
}

function rayCraters(sum: Relief, world: World, { p, grain, slant, sunward, climb }: Spot, lumps: Vec3) {
  const { seed } = world;
  for (let j = 0; j < 4; j++) {
    const spot = each(seed, (s, i) => fract(s * 7.13 + j * [0.618, 0.755, 0.414][i]));
    const n = normalize([spot[0] - 0.5, spot[1] - 0.5, spot[2] - 0.5 + 1e-3]);
    const size = 0.012 + 0.018 * fract(j * 0.618 + seed[1]);
    if (dot(p, n) < 1 - 35.2 * size * size) continue;
    const away = sub(p, n), level = sub(away, scale(p, dot(away, p))), v = scale(level, 1 / size), reach = length(v);
    if (reach > 8) continue;
    let one = flat();
    if (reach < 2.3) one = crater(v, sunward, climb, size, size / grain, (1.5 * slant) / size, 0, 1, each(spot, (s) => fract(s * 31.7)), lumps, 0);
    if (reach > 1) {
      const streak = detail(add(scale(level, 1.1 / Math.max(length(level), 1e-6)), scale(n, 5)), 0);
      one.bright += RAYS * smoothstep(0.04, 0.17, streak[0]) * clamp(0.7 + 3 * streak[1], 0.2, 1)
        * smoothstep(1, 1.8, reach) * (1 - smoothstep(3, 8, reach)) * smoothstep(FADE_FROM, FADE_FULL, size / grain);
    }
    addRelief(sum, one.slope, one.sunlit, one.bright);
  }
}

/** rockLight at a point of the ball, without the edge of the ball. facing: 1 where the surface faces the camera. */
export function shade(world: World, p: Vec3, grain: number, facing: number, sun: Vec3, ground: Ground = FULL): Vec3 {
  const { seed, colour } = world, g = grain;
  const bend = detail(from(scale(p, 0.6), seed), 0.6 * g);
  const q = add(turn(p), scale(xyz(bend), 0.35));
  const broad = detail(from(scale(q, 0.8), yzx(seed)), 0.8 * g);
  const middling = detail(from(scale(q, 3.1), zxy(seed)), 3.1 * g);
  const r = turn(q), t = turn(p);
  const at1 = from(scale(r, 11), seed), at2 = from(scale(t, 41), [seed[1], seed[0], seed[2]]);
  const at3 = from(scale(turn(t), 150), [seed[2], seed[1], seed[0]]), at4 = from(scale(t, 520), seed);
  const f1 = detail(at1, 11 * g), f2 = detail(at2, 41 * g), f3 = detail(at3, 150 * g), f4 = detail(at4, 520 * g);
  const slant = g / Math.pow(Math.max(facing, 0.02), 0.3);
  const high = dot(p, sun);
  const level = sub(sun, scale(p, high)), flatness = Math.max(length(level), 1e-4), sunward = scale(level, 1 / flatness);

  const dents = flat();
  if (high >= -0.1) {
    const spot: Spot = { p, grain: g, slant, sunward, climb: Math.max(high, 0) / flatness };
    if (world.worn < 0.5) rayCraters(dents, world, spot, xyz(f1));
    for (const range of ranges(world)) {
      if (range.frequency * g * FADE_FROM > LARGEST) break;
      craterLayer(dents, world, range, spot, lateFor(ground.pairs), xyz(range.frequency < 8 ? f1 : range.frequency < 40 ? f2 : f3));
    }
    dents.bright *= smoothstep(0.05, 0.6, high);
  }

  const plains = smoothstep(-0.07, 0.1, broad[0] + 0.45 * middling[0] + 0.15 * f1[0] + 0.08 * f2[0]);
  const patches = 1 + 0.5 * middling[1] + 0.33 * f4[1];
  const hue: Vec3 = [1 + 0.12 * broad[2], 1, 1 - 0.12 * broad[2]];
  const cap = smoothstep(0.945, 0.965 + g, Math.abs(p[1]) + 0.14 * middling[2] + 0.07 * f1[2] + 0.04 * f2[2]) * world.worn;
  let surface = each(colour, (c, i) => c * hue[i] * mix(0.56, 1.12, plains) * clamp(patches, 0.4, 1.6) * (1 + Math.min(dents.bright, 1.2)));
  surface = each(surface, (c, i) => mix(c, [0.74, 0.7, 0.67][i], cap));

  let steep = 0;
  const rough = ROUGH * ground.bumps;
  if (rough > 0 && high > -0.1) {
    const nudge = scale(turn(sunward), REACH), turned = turn(nudge);
    const rise = 0.8 * (detail(add(at2, nudge), 41 * g)[3] - f2[3]) + detail(add(at3, turned), 150 * g)[3] - f3[3]
      + detail(add(at4, nudge), 520 * g)[3] - f4[3];
    const low = 0.05 + Math.max(high, 0);
    steep = ((rough * GRADE) / REACH) * rise * Math.min(low / 0.3, 1);
    steep /= 1 + Math.abs(steep) / (2 * low);
  }
  const tilted = normalize(sub(p, scale(add(dents.slope, scale(sunward, steep)), 1 - 0.6 * cap)));
  const day = Math.max((dot(tilted, sun) + 0.03) / 1.03, 0) * smoothstep(-0.1, 0.1, high) * mix(dents.sunlit, 1, 0.6 * cap);
  return scale(surface, (day * 0.65 + 0.0012) * mix(0.75, 1, smoothstep(0, 0.5, facing)));
}


/**
 * Points of the ball as a camera looking straight down from a distance in radii sees them, on a grid of the pixels of a
 * 1920 x 1080 window with a field of view of 50 degrees. sun: 20 degrees up at the middle of the picture.
 */
export function lookDown(distance: number, step: number): { p: Vec3; grain: number; facing: number; sun: Vec3 }[] {
  const toward = normalize([-0.4, -0.25, -0.88]), pixel = (2 * Math.tan((25 * Math.PI) / 180)) / 1080;
  const right = normalize([toward[2], 0, -toward[0]]), up = normalize([
    right[1] * toward[2] - right[2] * toward[1], right[2] * toward[0] - right[0] * toward[2], right[0] * toward[1] - right[1] * toward[0],
  ]);
  const high = (20 * Math.PI) / 180, sun = normalize(add(scale(toward, -Math.sin(high)), scale(right, -Math.cos(high))));
  const seen = [];
  for (let y = step / 2; y < 1080; y += step) for (let x = step / 2; x < 1920; x += step) {
    const ray = normalize(add(toward, add(scale(right, (x - 960) * pixel), scale(up, (540 - y) * pixel))));
    const cosine = dot(ray, toward), middle = distance * cosine, miss = distance * Math.sqrt(1 - cosine * cosine);
    if (miss >= 1) continue;
    const facing = Math.sqrt(1 - miss * miss);
    seen.push({
      p: normalize(add(scale(toward, -distance), scale(ray, middle - facing))),
      grain: (pixel * cosine ** 1.5 * Math.max(middle - facing, 1e-3)) / Math.max(facing, 0.02) ** 0.7,
      facing, sun,
    });
  }
  return seen;
}

/** The camera of a fixed shot beside a world of rock, in the world's own axes, as BodiesLayer hands it to the shader. */
export function viewOf(name: ShotName, adjust: Partial<Shot> = {}, width = 1920, height = 1080) {
  const shot: Shot = { ...shots[name], ...adjust }, view = viewFromShot(shot), place = shot.place!;
  const y = place.axis!, x = sidesOf(y)[0], z = cross(x, y);
  const local = (v: Vec3): Vec3 => [dot(v, x), dot(v, y), dot(v, z)];
  const eye = local(view.position), right = local(view.right), up = local(view.up), forward = local(view.forward);
  const sun = local(normalize(displacement(place.position, place.body!.sun!)));
  const tangent = Math.tan((view.fov * Math.PI) / 360), pixel = (2 * tangent) / height;
  /** The ball at a pixel, counted from the top left, or nothing beside it. */
  const at = (px: number, py: number) => {
    const ray = normalize(add(forward, add(scale(right, (px - width / 2) * pixel), scale(up, (height / 2 - py) * pixel))));
    const middle = -dot(eye, ray), miss = length(add(eye, scale(ray, middle)));
    if (miss >= 1 || middle <= 0) return undefined;
    const facing = Math.sqrt(1 - miss * miss);
    return {
      p: normalize(add(eye, scale(ray, middle - facing))), facing, sun,
      grain: (pixel * dot(ray, forward) ** 1.5 * Math.max(middle - facing, 1e-3)) / Math.max(facing, 0.02) ** 0.7,
    };
  };
  /** The pixel where a point of the ball shows, if it faces the camera and lies in the picture. */
  const find = (n: Vec3) => {
    const way = sub(n, eye), ahead = dot(way, forward);
    if (ahead <= 0 || dot(way, n) >= 0) return undefined;
    const px = width / 2 + dot(way, right) / ahead / pixel, py = height / 2 - dot(way, up) / ahead / pixel;
    return px >= 0 && px < width && py >= 0 && py < height ? ([px, py] as const) : undefined;
  };
  return { at, find, sun };
}
