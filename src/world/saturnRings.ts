/**
 * Saturn's rings by distance from the planet's middle, in km: how much they hide and in what colour, the Keeler gap
 * with the waves its moon Daphnis raises, and the light they are seen in. Edges and gaps are real; broad colours are
 * set by eye after Cassini's pictures; the finer ringlets are imagined.
 */
import { add, dot, length, normalize, scale, sub, type Vec3 } from '../space/vec3';
import { smooth } from '../space/smooth';
import { seededRandom } from './random';

/** The radius of the game's Saturn. The rings keep their real radii. */
export const SATURN_KM = 58232;
/** All that the table covers. */
export const RINGS = { from: 66900, to: 140500 } as const;
export const KEELER = { middle: 136505, half: 21 } as const;
/** Where the rings that can be seen well begin, and where they end. */
const SOLID = [74660, RINGS.to] as const;

/** Km from a point to the flat rings. eye: km from Saturn's middle. pole: the axis they lie across. */
export function kmToRings(eye: Vec3, pole: Vec3): number {
  const height = dot(eye, pole), out = length(sub(eye, scale(pole, height)));
  return Math.hypot(Math.max(0, SOLID[0] - out, out - SOLID[1]), height);
}
/** Half its size: away from Saturn, along the pole, and along its orbit. */
export const DAPHNIS_HALF: Vec3 = [3.7, 3.2, 4.6];

type Stop = readonly [km: number, value: number];
/** How much of the light from straight above each part stops. */
const HIDES: readonly Stop[] = [
  [66900, 0], [67300, 0.015], [74500, 0.02], [74660, 0.22], [84000, 0.32], [91800, 0.36], [92000, 0.55], [95000, 0.66], [99000, 0.78],
  [104000, 0.93], [105000, 0.98], [110000, 0.985], [113000, 0.95], [117400, 0.93], [117580, 0.34], [118300, 0.22], [120400, 0.3],
  [120600, 0.14], [122000, 0.2], [122170, 0.62], [124000, 0.74], [129000, 0.66], [133000, 0.6], [134000, 0.64], [136600, 0.68],
  [136774, 0.72], [136776, 0], [140500, 0],
];
/** Colours as seen, 0..255. */
const COLOURS: readonly (readonly [number, readonly [number, number, number]])[] = [
  [66900, [66, 60, 56]], [74660, [98, 86, 79]], [84000, [118, 102, 92]], [89000, [134, 116, 104]], [91900, [146, 126, 113]],
  [93500, [172, 142, 128]], [98000, [190, 155, 137]], [103000, [208, 175, 148]], [106000, [227, 196, 166]], [110000, [232, 204, 173]],
  [114000, [217, 187, 160]], [117500, [196, 167, 150]], [118000, [112, 98, 90]], [121500, [124, 110, 102]], [122200, [178, 158, 142]],
  [125000, [190, 170, 150]], [128000, [170, 152, 130]], [132000, [166, 150, 130]], [134500, [182, 166, 148]], [136600, [190, 174, 160]],
  [140100, [214, 204, 196]], [140500, [200, 190, 182]],
];
/** Empty lanes: middle and width. The Keeler gap is not among them: it is worked out exactly where it is drawn. */
const GAPS: readonly (readonly [number, number])[] = [
  [77870, 150], [87491, 270], [117755, 350], [118210, 40], [118260, 30], [119845, 100], [120250, 130], [133589, 325],
];
/** Narrow bright ringlets and plateaus: from, to, what they hide, and how much brighter they are. */
const NARROW: readonly (readonly [number, number, number, number])[] = [
  [75850, 75900, 0.45, 1.3], [77850, 77890, 0.6, 1.35], [79220, 79270, 0.42, 1.25], [84750, 84950, 0.45, 1.45], [85660, 85900, 0.48, 1.45],
  [86370, 86600, 0.46, 1.4], [87490, 87550, 0.62, 1.4], [88710, 88790, 0.5, 1.35], [89200, 89290, 0.46, 1.35], [89900, 89940, 0.5, 1.3],
  [90600, 90730, 0.48, 1.3], [117806, 117840, 0.5, 1.4], [120035, 120070, 0.45, 1.2], [126900, 126960, 0.85, 0.8], [129300, 129380, 0.5, 1.1],
  [140155, 140205, 0.62, 1.1], [140060, 140300, 0.05, 1],
];
/** How uneven each part is: from there on, as a share. */
const RINGLETS: readonly Stop[] = [
  [66900, 0.5], [74660, 0.24], [92000, 0.26], [99000, 0.45], [104000, 0.38], [110000, 0.42], [117580, 0.4], [122170, 0.14], [125000, 0.1],
  [134000, 0.22],
];

function between(stops: readonly Stop[], km: number): number {
  let i = 1;
  while (i < stops.length - 1 && stops[i][0] < km) i++;
  const [a, va] = stops[i - 1], [b, vb] = stops[i];
  return va + (vb - va) * Math.min(1, Math.max(0, (km - a) / (b - a)));
}
const straight = (byte: number) => (byte / 255) ** 2.2;
const colourStops = [0, 1, 2].map((i) => COLOURS.map(([km, rgb]): Stop => [km, straight(rgb[i])]));

/** Smooth noise along the radius, about -1..1, with lumps of about `size` km. */
const LUMPS = 4096;
const lumps = (() => { const random = seededRandom(1610); return Float32Array.from({ length: LUMPS }, () => random() * 2 - 1); })();
function noise(km: number, size: number): number {
  const x = km / size, i = Math.floor(x), f = x - i, t = f * f * (3 - 2 * f);
  return lumps[i & (LUMPS - 1)] * (1 - t) + lumps[(i + 1) & (LUMPS - 1)] * t;
}

/** What the rings are at one distance: their colour, straight from light, and what they hide. */
export function saturnRingAt(km: number): { colour: Vec3; hides: number } {
  if (km < RINGS.from || km > RINGS.to || GAPS.some(([middle, width]) => Math.abs(km - middle) < width / 2)) return { colour: [0, 0, 0], hides: 0 };
  let hides = between(HIDES, km), tone = 1;
  const uneven = between(RINGLETS, km);
  const rough = noise(km, 730) * 0.5 + noise(km + 311, 241) * 0.55 + noise(km + 977, 83) * 0.6 + noise(km + 53, 29) * 0.45;
  hides *= 1 + uneven * rough * (hides > 0.9 ? 0.25 : 1);
  tone += uneven * (0.55 * rough + 0.3 * noise(km + 1999, 131) + 0.25 * noise(km + 7, 19));
  for (const [from, to, most, bright] of NARROW) if (km >= from && km < to) { hides = Math.max(hides, most); tone *= bright; }
  return { colour: colourStops.map((stops) => between(stops, km) * tone) as unknown as Vec3, hides: Math.min(0.995, Math.max(0, hides)) };
}

export const TABLE = 8192;
export const LEVELS = 14; // halved down to one
/** Km that one entry of the finest level covers. */
export const TEXEL = (RINGS.to - RINGS.from) / TABLE;
const SAMPLES = 12;

/**
 * The rings as a table: a row for each level, each entry of a row the true average of two below it, so that a pixel can
 * read the average of what it covers. Colour is held times what is hidden, so that empty parts add no colour.
 */
export function ringTable(): Float32Array {
  const table = new Float32Array(TABLE * LEVELS * 4);
  for (let i = 0; i < TABLE; i++) {
    for (let s = 0; s < SAMPLES; s++) {
      const { colour, hides } = saturnRingAt(RINGS.from + (i + (s + 0.5) / SAMPLES) * TEXEL);
      for (let c = 0; c < 3; c++) table[i * 4 + c] += (colour[c] * hides) / SAMPLES;
      table[i * 4 + 3] += hides / SAMPLES;
    }
  }
  for (let level = 1, width = TABLE / 2; level < LEVELS; level++, width /= 2) {
    const below = (level - 1) * TABLE * 4, here = level * TABLE * 4;
    for (let i = 0; i < width; i++) {
      for (let c = 0; c < 4; c++) table[here + i * 4 + c] = (table[below + i * 8 + c] + table[below + i * 8 + 4 + c]) / 2;
    }
  }
  return table;
}

/** The waves Daphnis raises on the edges of its gap. Lengths in km. rings.wgsl.ts has the same form. */
export const WAVE = { length: 3 * Math.PI * KEELER.half, shift: 10, height: 1.5, first: 1.15, rises: 22, fades: 2.2, ends: 5, lean: 0.8, sharp: 3 } as const;

/** down: how far from the moon, the way the waves run. shift: of the edge into the gap. height: of the crest above the rings. */
export function wave(down: number): { shift: number; height: number } {
  const { length, shift, height, first, rises, fades, ends, lean, sharp } = WAVE;
  const size = smooth(0, rises, down) * Math.exp(-down / (fades * length)) * (1 - smooth((ends - 1) * length, ends * length, down));
  const phase = (2 * Math.PI * down) / length - first;
  const crest = (0.5 + 0.5 * Math.cos(phase - lean * Math.sin(phase))) ** sharp;
  return { shift: shift * size * (crest - 0.3), height: height * size * crest };
}

/**
 * The wave on one edge of the gap, -1 inner and 1 outer. along: km ahead of the moon on its way round. Matter inside
 * its orbit is faster, so there the waves run ahead of it; outside they trail behind.
 */
// Only tests/rings.test.ts calls this and wave: the game draws waveAt in render/rings/rings.wgsl.ts. Change both together.
export const edgeWave = (side: -1 | 1, along: number) => wave(-side * along);

/** The Sun's height over the rings near the gap, in degrees: close to Saturn's equinox of August 2009. */
export const SUN_HEIGHT = 1;
/** Km from Daphnis within which the light is that of the equinox, and beyond which it is that of the game's date. */
const EQUINOX = [1500, 120000] as const;

/**
 * The way to the Sun, as seen with the camera so far from Daphnis. Near, it sinks to `low` degrees over the rings, on
 * the side it truly lights. It depends on the distance alone, so it is the same going in and out.
 */
export function ringSun(sun: Vec3, pole: Vec3, km: number, low: number = SUN_HEIGHT): Vec3 {
  const height = dot(sun, pole), level = normalize(sub(sun, scale(pole, height)));
  const near = 1 - smooth(Math.log(EQUINOX[0]), Math.log(EQUINOX[1]), Math.log(Math.max(km, 1)));
  const angle = Math.asin(Math.abs(height)) * (1 - near) + ((low * Math.PI) / 180) * near;
  return add(scale(level, Math.cos(angle)), scale(pole, Math.sign(height || 1) * Math.sin(angle)));
}
