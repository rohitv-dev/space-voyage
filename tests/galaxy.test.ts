// @ts-expect-error the game has no Node types; only this test reads files
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BLUE_SIZE, blueNoise } from '../src/render/blueNoise';
import { add, cross, dot, normalize, scale, sub, type Vec3 } from '../src/space/vec3';
import type { Found } from '../src/world/cells';
import { sidesOf } from '../src/world/directions';
import { sunPosition } from '../src/world/handcrafted';
import { axesOf } from '../src/world/home';
import { RealGalaxies } from '../src/world/catalogue/galaxies';
import { M51_GLOW, PORTRAITS } from '../src/world/catalogue/portraits';
import { readGalaxies } from '../src/world/catalogue/read';
import { armStrength, BULGE_END, smooth, VOLUME_FROM } from '../src/world/galaxyShape';
import { galaxyPlace, galaxyShape } from '../src/world/imagined';
import { measure } from './measure';
import { follow, glow, portraitSprite, spriteView, trace, volumePicture } from './volumeModel';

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

function arms(px: number, py: number, start: number, own: number, fine: number): number {
  const x = px * Math.cos(start) - py * Math.sin(start), y = px * Math.sin(start) + py * Math.cos(start);
  const r = Math.hypot(x, y);
  const count = 2 + Math.floor(hash(1, 5, own) * 2.999), open = 1.7 + 1.2 * hash(2, 9, own);
  const wound = Math.log(Math.max(r, 0.03) * 10) * open, c = Math.cos(wound), s = Math.sin(wound);
  const flat = [x * c + y * s, y * c - x * s];
  const angle = (r > 1e-4 ? Math.atan2(flat[1], flat[0]) : 0) + (noise(flat[0] * 3.5 + 40, flat[1] * 3.5 + 40, own) - 0.5) * 1.9;
  const wave = 0.5 + 0.5 * Math.cos(count * angle);
  const sharp = smooth(3.5, 10, (6.28 * r * fine) / (count * open));
  return mix(0.375, wave * wave * (0.2 + 1.6 * noise(mix(x, flat[0], 0.6) * 4 + 90, mix(y, flat[1], 0.6) * 4 + 90, own)), sharp);
}

/** The picture a sprite has become once it is large, at (x, y) in radii. radius: in pixels. */
function sprite(own: number, face: number, radius: number, x: number, y: number, start = 1, toward = 1): Vec3 {
  let middle = [0.48, 0.049], body = [0.082, 0.576], thin = 0.007, gain = 0.715, inner = [1, 0.65, 0.4], outer = [0.92, 1, 1];
  if (own >= 0.85) {
    middle = [1.05, 0.012]; body = [0.084, 0.599]; thin = 0.143; gain = 0.58; inner = [1, 0.65, 0.53]; outer = [0.7, 0.77, 1];
  } else if (own >= 0.6) {
    middle = [0.252, 0.26]; body = [0.22, 0.453]; thin = 0.59; gain = 0.647; inner = [1, 0.67, 0.48]; outer = [1, 0.76, 0.64];
  }
  const ratio = Math.sqrt(thin * thin + (1 - thin * thin) * face * face), r = Math.hypot(x, y / ratio);
  const soft = 0.6 / radius, width = Math.max(middle[1], 1 / radius);
  const core = ((middle[0] * middle[1] ** 2) / width ** 2) * Math.exp(-Math.sqrt(r * r + soft * soft) / width);
  let broad = body[0] * Math.exp(-(r * r) / body[1] ** 2);
  let blue = 0;
  if (own < 0.6) {
    const arm = arms(x, (y * toward) / ratio, start, own, radius * ratio), out = smooth(0.04, 0.26, r);
    broad *= mix(1, 0.3 + (0.7 * arm) / 0.375, out);
    blue = 0.72 * out * Math.min(arm, 1);
  }
  const tint = inner.map((c, i) => mix(mix(c, outer[i], smooth(0, 0.5, r)), [0.62, 0.78, 1][i], blue));
  const light = (core + broad) * ratio ** -gain * (1 - smooth(0.7, 1.15, Math.hypot(x, y)));
  const scaled = light / (0.2126 * tint[0] + 0.7152 * tint[1] + 0.0722 * tint[2]);
  return [tint[0] * scaled, tint[1] * scaled, tint[2] * scaled];
}

type Picture = (x: number, y: number) => Vec3;

/** Holds the picture of a sprite to that of its volume, over the sizes of the hand-over. */
function agrees(what: string, volume: Picture, sprite: (radius: number) => Picture) {
  // From where its radius is about 65 pixels at 50 degrees and 1080 lines.
  const want = measure(volume, 44);
  for (const radius of [VOLUME_FROM[0], 65, VOLUME_FROM[1]]) {
    const small = measure(sprite(radius), 44), at = `${what}, ${radius} px`;
    expect(Math.abs(small.half / want.half - 1), `${at}: half-light radius`).toBeLessThan(0.2);
    expect(Math.abs(small.centre / want.centre - 1), `${at}: middle`).toBeLessThan(0.2);
    expect(Math.abs(small.flux / want.flux - 1), `${at}: all its light`).toBeLessThan(0.25); // bulges differ from galaxy to galaxy
    small.colour.forEach((c, i) => expect(Math.abs(c - want.colour[i]), `${at}: colour`).toBeLessThan(0.2));
  }
}

describe('the picture of a large sprite', () => {
  // Portraits are seen from the side of their photos (the Sombrero's: 6 degrees), from above, and between.
  for (const { key, shape, small, pair } of PORTRAITS) {
    // A companion's volume is the glow in its neighbour's.
    const companion = pair?.satellite === key;
    const own = companion ? { ...shape, companion: M51_GLOW, glow: PORTRAITS.find((one) => one.key === pair.host)!.shape.glow } : shape;
    it(`looks like the volume of the portrait ${key}`, () => {
      for (const face of [Math.sin((6 * Math.PI) / 180), 1, 0.5]) {
        agrees(`facing ${face.toFixed(2)}`, (x, y) => volumePicture(own, face, 18, x, y, companion ? glow : undefined), (radius) => (x, y) => portraitSprite(small, face, radius, x, y, shape));
      }
    });
  }

  // Each kind by the numbers that pick it, see galaxyKind. The shader knows that number only to 1/256.
  for (const [kind, low, high] of [['round', 0.6, 0.85], ['small', 0.85, 1], ['spiral', 0, 0.6]] as const) {
    it(`looks like the volume of a ${kind} galaxy in size, brightness and colour over the hand-over`, () => {
      const owns = [0.14, 0.43, 0.57, 0.86].map((share) => low + (high - low) * share);
      for (const face of [1, 0.6, 0.3]) {
        const average = (picture: (own: number, x: number, y: number) => Vec3) => (x: number, y: number) => {
          const all = owns.map((own) => picture(own, x, y));
          return [0, 1, 2].map((i) => all.reduce((sum, c) => sum + c[i], 0) / all.length) as unknown as Vec3;
        };
        agrees(`${kind}, facing ${face}`, average((own, x, y) => volumePicture(galaxyShape(own), face, 18, x, y)),
          (radius) => average((own, x, y) => sprite(own, face, radius, x, y)));
      }
    });
  }
});

describe('a ray along a ring', () => {
  // From about where a portrait is visited, towards points at the ring's ends, where a ray runs longest near it.
  for (const { key, shape } of PORTRAITS) {
    const ring = shape.ring;
    if (!ring) continue;
    it(`reaches its end in ${key}, from its plane too, at every quality`, () => {
      const lum = ([r, g, b]: Vec3) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
      let cut = 0, lost = 0;
      for (const elevation of [0, 2, 4, 6]) {
        const up = (elevation * Math.PI) / 180, eye: Vec3 = [1.85 * Math.cos(up), 1.85 * Math.sin(up), 0];
        for (const out of [-2, -1, 0, 1, 2]) {
          for (const high of [-1, 0, 1]) {
            const aim: Vec3 = [0, high * shape.thickness, ring.radius + out * ring.width];
            const ray = normalize(sub(aim, eye));
            // As the screen does over its frames, the light is averaged over where the samples lie in their steps.
            const mean = (steps: number, most: number) => Array.from({ length: 32 }, (_, i) => (i + 0.5) / 32).reduce((sum, jitter) => {
              const got = follow(shape, eye, ray, steps, most, jitter);
              if (got.cut) cut++;
              return sum + lum(got.light) / 32;
            }, 0);
            const fine = mean(500, Infinity);
            for (const steps of [22, 35, 53]) if (mean(steps, steps * 1.6) < 0.6 * fine - 0.003) lost++;
          }
        }
      }
      expect({ cut, lost }).toEqual({ cut: 0, lost: 0 });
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

describe('the arms of a spiral', () => {
  for (const key of ['NGC5194', 'NGC0598']) it(`lie in the same places far off and close by in ${key}`, () => {
    const file = (name: string) => readFileSync(new URL(`../public/catalogue/${name}`, import.meta.url));
    const catalogue = readGalaxies(new Uint8Array(file('galaxies.bin')).buffer, JSON.parse(String(file('galaxy-names.json'))) as string[][]);
    const { shape, small } = PORTRAITS.find((one) => one.key === key)!;
    const place = new RealGalaxies(catalogue).place(key), { x, y, z } = axesOf(place);
    const within = (v: Vec3): Vec3 => [dot(v, x), dot(v, y), dot(v, z)];
    // From where it is visited. To the sprite's right must be to the right of the viewer.
    const sight = scale(place.arrival.way!, -1), [across, above] = sidesOf(sight);
    const up = dot(cross(across, above), sight) < 0 ? above : scale(above, -1);
    const lean = [dot(y, across), dot(y, up)], tilt = Math.hypot(lean[0], lean[1]), way = [lean[0] / tilt, lean[1] / tilt];
    const side = sub(scale(across, way[1]), scale(up, way[0])), start = Math.atan2(dot(side, cross(y, x)), dot(side, x));
    const face = Math.abs(dot(y, sight)), toward = dot(y, sight) > 0 ? -1 : 1;
    for (const r of [0.25, 0.4, 0.55]) {
      const far: number[] = [], volume: number[] = [];
      for (let i = 0; i < 120; i++) {
        const a = (i / 120) * 2 * Math.PI, spot: Vec3 = [r * Math.cos(a), 0, r * Math.sin(a)];
        const world = add(scale(x, spot[0]), scale(z, spot[2])), u = dot(world, across), v = dot(world, up);
        far.push(lum(portraitSprite(small, face, 65, u * way[1] - v * way[0], u * way[0] + v * way[1], shape, start, toward)));
        const eye = within(scale(sight, -18));
        volume.push(lum(trace(shape, eye, normalize(sub(spot, eye)))));
      }
      expect(correlation(far, smoothed(volume)), `at ${r}`).toBeGreaterThan(0.6);
    }
  });

  const lum = ([r, g, b]: Vec3) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const correlation = (a: number[], b: number[]) => {
    const centred = (v: number[]) => { const mean = v.reduce((s, x) => s + x, 0) / v.length; return v.map((x) => x - mean); };
    const [p, q] = [centred(a), centred(b)], sum = (u: number[], v: number[]) => u.reduce((s, x, i) => s + x * v[i], 0);
    return sum(p, q) / Math.sqrt(sum(p, p) * sum(q, q));
  };
  /** Over five samples round the circle. */
  const smoothed = (v: number[]) => v.map((_, i) => [-2, -1, 0, 1, 2].reduce((s, j) => s + v[(i + j + v.length) % v.length], 0) / 5);

  // face: the cosine between the axis and the way to the viewer, below 0 when the axis points away.
  for (const [own, height, turn] of [[0.11, 0.3, 0.15], [0.33, -0.7, 0.62], [0.52, 0.95, 0.9]]) {
    for (const face of [1, 0.6, -0.8]) {
      it(`lie in the same places far off and close by (${own}, facing ${face})`, () => {
        const place = galaxyPlace(sunPosition, { id: { from: 'cells', level: 0, x: 0, y: 0, z: 0, index: 0 }, values: [0, 0, 0, 1, 0.02, height, turn, own] } as unknown as Found);
        const { x, y, z } = axesOf(place), shape = place.galaxy!, within = (v: Vec3): Vec3 => [dot(v, x), dot(v, y), dot(v, z)];
        const [side] = sidesOf(y), sight = normalize(add(scale(y, -face), scale(side, -Math.sqrt(1 - face * face))));
        const [across, above] = sidesOf(sight);
        // To the sprite's right must be to the right of the viewer.
        const up = dot(cross(across, above), sight) < 0 ? above : scale(above, -1);
        const view = spriteView(y, turn, sight, across, up);
        const eye = within(scale(sight, -18));
        for (const r of [0.25, 0.4, 0.55]) {
          const far: number[] = [], handed: number[] = [], volume: number[] = [], stars: number[] = [];
          for (let i = 0; i < 120; i++) {
            const a = (i / 120) * 2 * Math.PI, spot: Vec3 = [r * Math.cos(a), 0, r * Math.sin(a)];
            const world = add(scale(x, spot[0]), scale(z, spot[2]));
            const [along, high] = view.spot(dot(world, across), dot(world, up));
            const ratio = Math.sqrt(0.0064 + 0.9936 * face * face);
            far.push(arms(along, (high * view.toward) / ratio, view.start, own, 400));
            handed.push(lum(sprite(own, Math.abs(face), 65, along, high, view.start, view.toward)));
            volume.push(lum(trace(shape, eye, normalize(sub(spot, eye)))));
            stars.push(armStrength(shape, spot[0], spot[2]));
          }
          const at = `at ${r}`;
          expect(correlation(far, smoothed(volume)), `volume ${at}`).toBeGreaterThan(0.7);
          expect(correlation(far, handed), `hand-over ${at}`).toBeGreaterThan(0.7);
          expect(correlation(far, stars), `stars ${at}`).toBeGreaterThan(0.7);
        }
      });
    }
  }
});
