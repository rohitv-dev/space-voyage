import type { Vec3 } from '../../space/vec3';
import { celestial } from '../directions';

/** Real stars, one after another in every array. */
export interface StarCatalogue {
  readonly count: number;
  /** x, y, z of each: light-years from the Sun, on the game's axes. */
  readonly at: Float32Array;
  /** Absolute visual magnitude. */
  readonly magnitude: Float32Array;
  /** B-V colour. */
  readonly colour: Float32Array;
  /** Their number in the source, which lasts. */
  readonly id: Uint32Array;
  /** Hipparcos and Henry Draper numbers, 0 for none. */
  readonly hip: Uint32Array;
  readonly hd: Uint32Array;
  /** 1 if the distance is a guess. */
  readonly uncertain: Uint8Array;
  /** Spectral class, as world/catalogue/spectral.ts codes it. */
  readonly spectrum: Uint8Array;
  /** By id, best first. */
  readonly names: Map<number, string[]>;
}

/** Real galaxies, one after another in every array. */
export interface GalaxyCatalogue {
  readonly count: number;
  /** x, y, z of each: megaparsecs from the Sun (not the galaxy frame's origin), on the game's axes. */
  readonly at: Float32Array;
  /** Absolute blue magnitude. */
  readonly magnitude: Float32Array;
  /** Megaparsecs. */
  readonly radius: Float32Array;
  /** The pole of each disc, a unit vector on the game's axes. */
  readonly axis: Float32Array;
  /** Hubble stage, from -5 (elliptical) to 10 (irregular). */
  readonly stage: Int8Array;
  /** 0 none, 1 weak, 2 strong. */
  readonly bar: Uint8Array;
  readonly uncertain: Uint8Array;
  /** 1 if the distance was measured, 0 if it comes from the redshift. */
  readonly measured: Uint8Array;
  /** Lasting names in the source. */
  readonly keys: string[];
  /** Best first. */
  readonly names: string[][];
}

// Where the axes of the star charts point in the game.
const AXES: readonly Vec3[] = [celestial(0, 0), celestial(90, 0), celestial(0, 90)];

const READ = { f32: [4, 'getFloat32'], i16: [2, 'getInt16'], u32: [4, 'getUint32'], i8: [1, 'getInt8'], u8: [1, 'getUint8'] } as const;

/** Checks the header and length, and gives a reader for the columns in their order. */
function columns(buffer: ArrayBuffer, magic: string, bytesEach: number) {
  const view = new DataView(buffer);
  const wrong = (why: string) => new Error(`Bad ${magic} catalogue: ${why}`);
  if (buffer.byteLength < 12 || String.fromCharCode(...new Uint8Array(buffer, 0, 4)) !== magic) throw wrong('no header');
  if (view.getUint32(4, true) !== 1) throw wrong(`unknown version ${view.getUint32(4, true)}`);
  const count = view.getUint32(8, true);
  if (buffer.byteLength !== 12 + count * bytesEach) throw wrong(`${buffer.byteLength} bytes do not hold ${count} entries`);
  let at = 12;
  const next = <T extends Float32Array | Uint32Array | Int8Array | Uint8Array>(type: keyof typeof READ, into: T, scale = 1, stride = 1, first = 0): T => {
    const [size, get] = READ[type];
    for (let i = 0; i < count; i++, at += size) into[i * stride + first] = view[get](at, true) * scale;
    return into;
  };
  return { count, next, wrong };
}

/** Turns x, y, z from the chart's axes to the game's, in place. */
function turn(values: Float32Array) {
  for (let i = 0; i < values.length; i += 3) {
    const x = values[i], y = values[i + 1], z = values[i + 2];
    for (let k = 0; k < 3; k++) values[i + k] = x * AXES[0][k] + y * AXES[1][k] + z * AXES[2][k];
  }
}

const isNamed = (entry: unknown, first: 'number' | 'string') =>
  Array.isArray(entry) && typeof entry[0] === first && entry.slice(1).every((name) => typeof name === 'string');

export function readStars(buffer: ArrayBuffer, names: unknown): StarCatalogue {
  const { count, next, wrong } = columns(buffer, 'SVST', 30);
  if (!Array.isArray(names) || !names.every((entry) => isNamed(entry, 'number'))) throw wrong('names are not a list');
  const at = new Float32Array(count * 3);
  for (let k = 0; k < 3; k++) next('f32', at, 1, 3, k);
  turn(at);
  return {
    count, at,
    magnitude: next('i16', new Float32Array(count), 0.001),
    colour: next('i16', new Float32Array(count), 0.001),
    id: next('u32', new Uint32Array(count)),
    hip: next('u32', new Uint32Array(count)),
    hd: next('u32', new Uint32Array(count)),
    uncertain: next('u8', new Uint8Array(count)).map((flags) => flags & 1),
    spectrum: next('u8', new Uint8Array(count)),
    names: new Map((names as [number, ...string[]][]).map(([id, ...rest]) => [id, rest])),
  };
}

export function readGalaxies(buffer: ArrayBuffer, names: unknown): GalaxyCatalogue {
  const { count, next, wrong } = columns(buffer, 'SVGX', 33);
  if (!Array.isArray(names) || names.length !== count || !names.every((entry) => isNamed(entry, 'string'))) throw wrong('names do not match');
  const at = new Float32Array(count * 3), axis = new Float32Array(count * 3);
  for (let k = 0; k < 3; k++) next('f32', at, 1, 3, k);
  const magnitude = next('i16', new Float32Array(count), 0.001);
  const radius = next('f32', new Float32Array(count));
  for (let k = 0; k < 3; k++) next('f32', axis, 1, 3, k);
  turn(at);
  turn(axis);
  const stage = next('i8', new Int8Array(count));
  const bar = next('u8', new Uint8Array(count));
  const flags = next('u8', new Uint8Array(count));
  const entries = names as string[][];
  return {
    count, at, magnitude, radius, axis, stage, bar,
    uncertain: flags.map((f) => f & 1),
    measured: flags.map((f) => (f >> 1) & 1),
    keys: entries.map((entry) => entry[0]),
    names: entries.map((entry) => entry.slice(1)),
  };
}
