// @ts-expect-error the game has no Node types; only this test reads files
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cross, dot, length, normalize, scale, add, type Vec3 } from '../src/space/vec3';
import { readGalaxies, readStars } from '../src/world/catalogue/read';
import { celestial } from '../src/world/directions';

const file = (name: string) => readFileSync(new URL(`../public/catalogue/${name}`, import.meta.url));
const bytes = (name: string) => new Uint8Array(file(name)).buffer;
const list = (name: string) => JSON.parse(String(file(name))) as unknown;
const starBytes = bytes('stars.bin'), starNames = list('star-names.json');
const galaxyBytes = bytes('galaxies.bin'), galaxyNames = list('galaxy-names.json');
const stars = readStars(starBytes, starNames), galaxies = readGalaxies(galaxyBytes, galaxyNames);

const degrees = (radians: number) => (radians * 180) / Math.PI;
const apart = (a: Vec3, b: Vec3) => degrees(Math.acos(Math.max(-1, Math.min(1, dot(a, b)))));
const vector = (values: Float32Array, i: number): Vec3 => [values[3 * i], values[3 * i + 1], values[3 * i + 2]];

const starRows = new Map([...stars.id].map((id, i) => [id, i]));
function star(name: string): number {
  const found = [...stars.names].find(([, names]) => names.includes(name));
  if (!found) throw new Error(`No star ${name}`);
  return starRows.get(found[0])!;
}
function galaxy(name: string): number {
  const i = galaxies.names.findIndex((names) => names.includes(name));
  if (i < 0) throw new Error(`No galaxy ${name}`);
  return i;
}
/** Is it where it should be, and as far? Right ascension and declination in degrees. */
function expectAt(at: Vec3, ra: number, dec: number, distance: number) {
  expect(apart(normalize(at), celestial(ra, dec))).toBeLessThan(0.05);
  expect(Math.abs(length(at) / distance - 1)).toBeLessThan(0.1);
}

describe('the catalogue files', () => {
  it('refuses damaged ones', () => {
    const damaged = (buffer: ArrayBuffer, at: number) => {
      const copy = new Uint8Array(buffer.slice(0));
      copy[at] ^= 0xff;
      return copy.buffer;
    };
    for (const at of [0, 4, 8]) {
      expect(() => readStars(damaged(starBytes, at), starNames)).toThrow(/catalogue/);
      expect(() => readGalaxies(damaged(galaxyBytes, at), galaxyNames)).toThrow(/catalogue/);
    }
    expect(() => readStars(starBytes.slice(0, -1), starNames)).toThrow(/catalogue/);
    expect(() => readStars(starBytes.slice(0, 5), starNames)).toThrow(/catalogue/);
    expect(() => readStars(galaxyBytes, starNames)).toThrow(/catalogue/);
    expect(() => readStars(starBytes, {})).toThrow(/catalogue/);
    expect(() => readGalaxies(galaxyBytes, (galaxyNames as unknown[]).slice(1))).toThrow(/catalogue/);
  });

  // Positions of the year 2000, and distances from the parallaxes of Hipparcos (van Leeuwen 2007), in light-years.
  it.each([
    ['Sirius', 101.287, -16.716, 8.6], ['Betelgeuse', 88.793, 7.407, 498], ['Rigel', 78.634, -8.202, 863],
    ['Vega', 279.235, 38.784, 25.0], ['Polaris', 37.955, 89.264, 433], ['Aldebaran', 68.980, 16.509, 65],
    ['Antares', 247.352, -26.432, 554], ['Rigil Kentaurus', 219.902, -60.834, 4.37], ['Canopus', 95.988, -52.696, 310],
    ['Arcturus', 213.915, 19.182, 36.7],
  ])('has %s in its place', (name, ra, dec, distance) => expectAt(vector(stars.at, star(name)), ra, dec, distance));

  it.each([
    ['M31', 10.685, 41.269, 0.778], ['M33', 23.462, 30.660, 0.85], ['M51', 202.470, 47.195, 8.6],
    ['M104', 189.998, -11.623, 9.55], ['M101', 210.802, 54.349, 6.8], ['M81', 148.888, 69.065, 3.63],
    ['M87', 187.706, 12.391, 16.4], ['NGC 1300', 49.921, -19.411, 20], ['LMC', 80.894, -69.756, 0.0496],
    ['Centaurus A', 201.365, -43.019, 3.7],
  ])('has %s in its place', (name, ra, dec, distance) => expectAt(vector(galaxies.at, galaxy(name)), ra, dec, distance));

  it('keeps the shape of Orion\'s belt', () => {
    const seen = (name: string) => normalize(vector(stars.at, star(name)));
    expect(apart(seen('Mintaka'), seen('Alnilam'))).toBeCloseTo(1.39, 1);
    expect(apart(seen('Alnilam'), seen('Alnitak'))).toBeCloseTo(1.36, 1);
  });

  it('knows other names, and shows a double star as one', () => {
    const names = stars.names.get(stars.id[star('Sirius')])!;
    expect(names).toEqual(expect.arrayContaining(['Dog Star', 'Alpha Canis Majoris', 'Alp CMa', '9 Canis Majoris', 'Gliese 244']));
    expect(star('Toliman')).toBe(star('Alpha Centauri'));
    expect(star('HIP 71681')).toBe(star('Alpha Centauri'));
    expect(galaxies.names[galaxy('M31')]).toEqual(expect.arrayContaining(['Andromeda Galaxy', 'Andromeda', 'NGC 224']));
  });

  it('has sound numbers and unique keys', () => {
    expect(new Set(stars.id).size).toBe(stars.count);
    expect(new Set(galaxies.keys).size).toBe(galaxies.count);
    expect([...stars.names.keys()].every((id) => starRows.has(id))).toBe(true);
    for (const values of [stars.at, stars.magnitude, stars.colour, galaxies.at, galaxies.magnitude, galaxies.radius]) {
      expect(values.every(Number.isFinite)).toBe(true);
    }
    for (let i = 0; i < galaxies.count; i++) expect(length(vector(galaxies.axis, i))).toBeCloseTo(1, 5);
  });

  /** Degrees between the pole and the line of sight, whichever way round. */
  const inclination = (i: number) => degrees(Math.acos(Math.abs(dot(vector(galaxies.axis, i), normalize(vector(galaxies.at, i))))));

  it('tips the discs as they are seen', () => {
    expect(inclination(galaxy('M104'))).toBeGreaterThan(75);
    expect(inclination(galaxy('M101'))).toBeLessThan(30);
    const m31 = galaxy('M31'), pole = vector(galaxies.axis, m31), towards = normalize(vector(galaxies.at, m31));
    expect(Math.abs(inclination(m31) - 77)).toBeLessThan(3);
    const north = celestial(0, 90);
    const up = normalize(add(north, scale(towards, -dot(north, towards))));
    const east = cross(up, towards);
    expect(dot(east, celestial(100.685, 0))).toBeGreaterThan(0.9); // it really is east
    // The major axis is at right angles to the pole on the sky.
    const angle = (degrees(Math.atan2(dot(pole, east), dot(pole, up))) + 90 + 360) % 180;
    expect(Math.abs(angle - 35)).toBeLessThan(3);
    // The north-western side is the near one: going that way in the disc comes towards us.
    const northWest = add(up, scale(east, -1));
    const inDisc = add(northWest, scale(towards, -dot(northWest, pole) / dot(towards, pole)));
    expect(dot(inDisc, towards)).toBeLessThan(0);
  });

  it('keeps galaxies out of each other', () => {
    // Closer than half the sum of their radii. The largest radius allowed is 0.12 Mpc.
    const cells = new Map<string, number[]>(), pairs: [number, number][] = [];
    for (let i = 0; i < galaxies.count; i++) {
      const at = vector(galaxies.at, i), cell = at.map((v) => Math.floor(v / 0.12));
      for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) {
        for (const j of cells.get(`${cell[0] + x},${cell[1] + y},${cell[2] + z}`) ?? []) {
          const other = vector(galaxies.at, j);
          if (Math.hypot(at[0] - other[0], at[1] - other[1], at[2] - other[2]) < (galaxies.radius[i] + galaxies.radius[j]) / 2) pairs.push([j, i]);
        }
      }
      const key = cell.join(',');
      cells.set(key, [...(cells.get(key) ?? []), i]);
    }
    const named = ([a, b]: [number, number]) => `${galaxies.keys[a]} + ${galaxies.keys[b]}`;
    console.log(`${pairs.length} overlapping pairs: ${pairs.map(named).join('; ')}`);
    // Every one of them is a real pair: two halves of one entry, A and B, or known companions.
    expect(pairs.map(named).sort()).toEqual([
      'IC1259 NED01 + IC1259 NED02', 'IC5364 NED01 + IC5364 NED02', 'NGC0942 + NGC0943', 'NGC3550 NED01 + NGC3550 NED02',
      'NGC4933A + NGC4933B', 'NGC5194 + NGC5195', 'NGC5514 NED01 + NGC5514 NED02', 'NGC6027 + NGC6027E',
      'NGC6175 NED01 + NGC6175 NED02', 'NGC7204A + NGC7204B', 'NGC7287A + NGC7287B',
    ]);
  });
});
