import { describe, expect, it } from 'vitest';
import { BLUE_SIZE, blueNoise } from '../src/render/blueNoise';
import type { Vec3 } from '../src/space/vec3';
import { BULGE_END, smooth, VOLUME_FROM } from '../src/world/galaxyShape';
import { galaxyShape } from '../src/world/imagined';
import { measure } from './measure';
import { volumePicture } from './volumeModel';

// The arithmetic of galaxyHash, galaxyNoise, galaxyArms and galaxyVolume in web.wgsl.ts, copied.

const fract = (x: number) => x - Math.floor(x);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

function hash(x: number, y: number, seed: number): number {
  let h = (Math.imul(Math.floor(x), 0x8da6b343) ^ Math.imul(Math.floor(y), 0xd8163841) ^ Math.imul(Math.floor(seed * 256), 0xcb1ab31f)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) & 65535) / 65535;
}

function noise(x: number, y: number, seed: number): number {
  const tx = fract(x) * fract(x) * (3 - 2 * fract(x)), ty = fract(y) * fract(y) * (3 - 2 * fract(y));
  return mix(mix(hash(x, y, seed), hash(x + 1, y, seed), tx), mix(hash(x, y + 1, seed), hash(x + 1, y + 1, seed), tx), ty);
}

function arms(x: number, y: number, start: number, own: number, fine: number): number {
  const r = Math.hypot(x, y);
  const count = 2 + Math.floor(hash(1, 5, own) * 2.999), open = 1.7 + 1.2 * hash(2, 9, own);
  const wound = Math.log(Math.max(r, 0.03) * 10) * open, c = Math.cos(start - wound), s = Math.sin(start - wound);
  const flat = [x * c - y * s, x * s + y * c];
  const angle = (r > 1e-4 ? Math.atan2(flat[1], flat[0]) : 0) + (noise(flat[0] * 3.5 + 40, flat[1] * 3.5 + 40, own) - 0.5) * 1.9;
  const wave = 0.5 + 0.5 * Math.cos(count * angle);
  const sharp = smooth(3.5, 10, (6.28 * r * fine) / (count * open));
  return mix(0.375, wave * wave * (0.2 + 1.6 * noise(mix(x, flat[0], 0.6) * 4 + 90, mix(y, flat[1], 0.6) * 4 + 90, own)), sharp);
}

/** The picture a sprite has become once it is large, at (x, y) in radii. radius: in pixels. */
function sprite(own: number, face: number, radius: number, x: number, y: number): Vec3 {
  let middle = [0.57, 0.058], body = [0.097, 0.576], thin = 0.005, gain = 0.715, inner = [1, 0.66, 0.49], outer = [0.7, 0.77, 1];
  if (own >= 0.85) {
    middle = [1.05, 0.012]; body = [0.084, 0.599]; thin = 0.143; gain = 0.58; inner = [1, 0.65, 0.53];
  } else if (own >= 0.6) {
    middle = [0.252, 0.26]; body = [0.22, 0.453]; thin = 0.59; gain = 0.647; inner = [1, 0.67, 0.48]; outer = [1, 0.76, 0.64];
  }
  const ratio = Math.sqrt(thin * thin + (1 - thin * thin) * face * face), r = Math.hypot(x, y / ratio);
  const soft = 0.6 / radius, width = Math.max(middle[1], 1 / radius);
  const core = ((middle[0] * middle[1] ** 2) / width ** 2) * Math.exp(-Math.sqrt(r * r + soft * soft) / width);
  let broad = body[0] * Math.exp(-(r * r) / body[1] ** 2);
  if (own < 0.6) broad *= mix(1, arms(x, y / ratio, 1, own, radius * ratio) / 0.375, 0.5 * smooth(0.04, 0.26, r));
  const tint = inner.map((c, i) => mix(c, outer[i], smooth(0, 0.5, r)));
  const light = (core + broad) * ratio ** -gain * (1 - smooth(0.7, 1.15, Math.hypot(x, y)));
  const scaled = light / (0.2126 * tint[0] + 0.7152 * tint[1] + 0.0722 * tint[2]);
  return [tint[0] * scaled, tint[1] * scaled, tint[2] * scaled];
}

describe('the picture of a large sprite', () => {
  // Each kind by the numbers that pick it, see galaxyKind. The shader knows that number only to 1/256.
  for (const [kind, low, high] of [['round', 0.6, 0.85], ['small', 0.85, 1], ['spiral', 0, 0.6]] as const) {
    it(`looks like the volume of a ${kind} galaxy in size, brightness and colour over the hand-over`, () => {
      const owns = [0.14, 0.43, 0.57, 0.86].map((share) => low + (high - low) * share);
      for (const face of [1, 0.6, 0.3]) {
        const average = (picture: (own: number, x: number, y: number) => Vec3) => (x: number, y: number) => {
          const all = owns.map((own) => picture(own, x, y));
          return [0, 1, 2].map((i) => all.reduce((sum, c) => sum + c[i], 0) / all.length) as unknown as Vec3;
        };
        // From where its radius is about 65 pixels at 50 degrees and 1080 lines.
        const volume = measure(average((own, x, y) => volumePicture(galaxyShape(own), face, 18, x, y)), 44);
        for (const radius of [VOLUME_FROM[0], 65, VOLUME_FROM[1]]) {
          const small = measure(average((own, x, y) => sprite(own, face, radius, x, y)), 44);
          const what = `${kind}, facing ${face}, ${radius} px`;
          expect(Math.abs(small.half / volume.half - 1), `${what}: half-light radius`).toBeLessThan(0.2);
          expect(Math.abs(small.centre / volume.centre - 1), `${what}: middle`).toBeLessThan(0.2);
          expect(Math.abs(small.flux / volume.flux - 1), `${what}: all its light`).toBeLessThan(0.25); // bulges differ from galaxy to galaxy
          small.colour.forEach((c, i) => expect(Math.abs(c - volume.colour[i]), `${what}: colour`).toBeLessThan(0.2));
        }
      }
    });
  }
});

describe('the bulge of a volume', () => {
  it('has ended before the walls of what is traced, and leaves a small one as it was', () => {
    const faded = (r: number, y: number, top: number) => 1 - smooth(BULGE_END.from, BULGE_END.to, Math.hypot(r / BULGE_END.radius, y / top));
    for (const top of [0.084, 0.6, 0.86]) {
      for (let y = 0; y <= top; y += top / 20) expect(faded(1.05, y, top)).toBe(0);
      for (let r = 0; r <= 1.05; r += 0.05) expect(faded(r, top, top)).toBe(0);
    }
    // The Milky Way's: wherever it keeps a thousandth of its middle.
    const bulge = 0.045, top = bulge * 3.6;
    for (let r = 0; r < 0.4; r += 0.01) for (let y = 0; y < top; y += 0.005) {
      const light = Math.exp(-Math.hypot(r, y * 1.5) / bulge);
      expect(light * Math.abs(faded(r, y, top) - (1 - smooth(0.55 * top, top, y)))).toBeLessThan(0.001);
    }
  });
});

describe('the picture of a volume on what moves', () => {
  /** As in placeCellGalaxy. moved: per frame. solid: true radius in pixels. */
  const near = (solid: number, moved: number, d: number, seconds: number) =>
    smooth(8, 40, solid) * (1 - smooth(2.1, 4.2, (moved * (1 / seconds)) / d));
  /** Seconds to reach it, below which a galaxy is not visited: SLOW in game/Voyage.ts. */
  const SLOW = 0.5;

  it('is full at any pace at which a galaxy is visited, and gone on the fast flights, at any frame rate', () => {
    for (const rate of [30, 60, 144]) {
      const at = (pace: number) => near(65, (pace * 0.6) / rate, 0.6, 1 / rate);
      expect(at(0)).toBe(1);
      expect(at(1 / SLOW)).toBe(1);
      expect(at(0.07 * 60)).toBeCloseTo(0, 12);
      expect(at(100)).toBe(0);
      expect(at(3)).toBeGreaterThan(0);
      expect(at(3)).toBeLessThan(1);
    }
  });
});

describe('the starting offsets of the galaxy\'s rays', () => {
  it('are blue noise, across the edges of the repeated tile too', () => {
    const table = blueNoise(), count = BLUE_SIZE * BLUE_SIZE;
    expect([...table].map((v) => Math.floor(v * count)).sort((a, b) => a - b)).toEqual(Array.from({ length: count }, (_, i) => i));

    // Averages over small squares keep only the coarse part, of which blue noise has far less than random values.
    const side = 4, random = 1 / 12 / side ** 2;
    const spread = (crossing: boolean) => {
      let sum = 0, squares = 0;
      for (let y = 0; y < BLUE_SIZE; y++) for (let x = 0; x < BLUE_SIZE; x++) {
        if (crossing && x <= BLUE_SIZE - side && y <= BLUE_SIZE - side) continue;
        let mean = 0;
        for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) mean += table[((y + j) % BLUE_SIZE) * BLUE_SIZE + ((x + i) % BLUE_SIZE)] / side ** 2;
        sum += (mean - 0.5) ** 2;
        squares++;
      }
      return sum / squares;
    };
    expect(spread(false)).toBeLessThan(random / 4);
    expect(spread(true)).toBeLessThan(random / 4);
  });
});
