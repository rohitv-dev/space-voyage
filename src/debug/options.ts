import type { FixedQuality } from '../render/QualitySettings';
import type { View } from '../render/view';
import { dot } from '../space/vec3';
import { moves, type MoveName } from './autopilot';
import { RARE_IDS } from './rare';
import type { Place } from '../world/types';
import { basis, placeOf, shots, viewFromShot, type Shot, type ShotName } from './shots';

/** Settings read from the page address. Players never need them; the tools in tools/ do. */
export interface Options {
  /** Where the camera starts. From shot, with distance, elevation, round, yaw, pitch and fov to adjust it. */
  readonly opening: View;
  /** What the opening is measured from. */
  readonly beside: Place;
  /** A catalogue star or galaxy to start beside instead, by name, and the view of it once it is a place. hole: its black hole. */
  readonly named?: { readonly name: string; readonly hole: boolean; view(place: Place): View };
  /** The first imagined object near the start with this roll to start beside (rare.ts), and the view of it. */
  readonly rare?: { readonly id: string; view(place: Place): View };
  readonly stars: number;
  /** Hides the text on screen. */
  readonly clean: boolean;
  /** Runs each pass this often, so benchmarks keep the card at full clock speed. */
  readonly repeat: number;
  /** Plays this many frames of a known camera move, then stops. 0 for normal play. */
  readonly frames: number;
  readonly move: (view: View, seconds: number) => View;
  /** Renders only the last moment of the move, perfectly. */
  readonly truth: boolean;
  /** Fixes the time in the world. */
  readonly time?: number;
  /** Where the clock of the planets starts: seconds of the game at full pace. */
  readonly clock: number;
  /** Scripted runs move the planets on from there, which otherwise stand. */
  readonly turning: boolean;
  /** Starts with the field lines of neutron stars switched on. */
  readonly field: boolean;
  /** Shows 3C 273's jet with its knots where they are measured, a suggestion (world/quasar.ts). */
  readonly jet2: boolean;
  /** Adds places that are only suggestions, such as the Orion Nebula. */
  readonly extras: boolean;
  /** Runs as on a card that cannot filter 32-bit floats, as many phones cannot (render/floatTables.ts). */
  readonly unfiltered: boolean;
  readonly quality: FixedQuality;
}

/** Every name that the game reads from the address. Nothing else can be asked for below. */
const NAMES = [
  'shot', 'distance', 'elevation', 'round', 'yaw', 'pitch', 'fov', 'stars', 'clean', 'repeat', 'frames', 'move', 'truth', 'time',
  'width', 'height', 'scale', 'steps', 'ground', 'beside', 'hole', 'rare', 'clock', 'turning', 'field', 'jet2', 'extras', 'unfiltered',
] as const;
type Name = (typeof NAMES)[number];

/** Whether the address holds an option of the game's. Others, such as those that links add, do not count. */
export function asksForAnything(address: string): boolean {
  const query = new URLSearchParams(address);
  return NAMES.some((name) => query.has(name));
}

function reader(address: string) {
  const query = new URLSearchParams(address);
  return { has: (name: Name) => query.has(name), get: (name: Name) => query.get(name) };
}

/** The height and turn of a shot from the side where a flight ends, if the place has one. */
function sideOf(place: Place): { elevation: number; round: number } | undefined {
  const { way } = place.arrival;
  if (!way) return undefined;
  const [pole, out, side] = basis(place), degrees = 180 / Math.PI;
  // A round of exactly 0 means none was asked for (viewFromShot).
  return { elevation: Math.asin(dot(way, pole)) * degrees, round: Math.atan2(dot(way, side), dot(way, out)) * degrees || 1e-9 };
}

export function readOptions(address: string): Options {
  const query = reader(address);
  const number = (name: Name) => (query.has(name) ? Number(query.get(name)) : undefined);
  const pick = <T extends object>(from: T, name: Name, usual: keyof T & string): T[keyof T] => {
    const key = query.get(name) ?? usual;
    if (!Object.hasOwn(from, key)) throw new Error(`Unknown ${name} "${key}". Known: ${Object.keys(from).join(', ')}`);
    return from[key as keyof T];
  };
  const adjusted = Object.fromEntries((['distance', 'elevation', 'round', 'yaw', 'pitch', 'fov'] as const).filter((k) => query.has(k)).map((k) => [k, number(k)]));
  const shot = pick<Record<ShotName, Shot>>(shots, 'shot', 'earth');
  const beside = query.get('beside') ?? shot.named ?? null, rare = query.get('rare');
  if (rare !== null && !RARE_IDS.includes(rare)) throw new Error(`Unknown rare "${rare}". Known: ${RARE_IDS.join(', ')}`);
  const view = (place: Place) => {
    // A galaxy, its black hole or a rare thing is seen as a flight to it ends.
    const usual = place.galaxy || place.blackHole || rare !== null
      ? { ...shot, distance: place.arrival.distance, elevation: (place.arrival.elevation * 180) / Math.PI, round: 0, yaw: 0, pitch: 0, ...sideOf(place) }
      : shot;
    return viewFromShot({ ...usual, ...adjusted, place, look: undefined, toward: undefined });
  };
  return {
    opening: viewFromShot({ ...shot, ...adjusted }), beside: placeOf(shot),
    // Nothing of the shot that looks elsewhere applies to it.
    named: beside === null ? undefined : { name: beside, hole: query.has('hole'), view },
    rare: rare === null ? undefined : { id: rare, view },
    stars: number('stars') ?? 400000,
    clean: query.has('clean'),
    repeat: number('repeat') ?? 1,
    frames: number('frames') ?? 0,
    move: pick<Record<MoveName, (view: View, seconds: number) => View>>(moves, 'move', 'still'),
    truth: query.has('truth'),
    time: number('time'),
    clock: number('clock') ?? shot.clock ?? 0,
    turning: query.has('turning'),
    field: query.has('field'),
    jet2: query.has('jet2'),
    extras: query.has('extras'),
    unfiltered: query.has('unfiltered'),
    quality: {
      fixed: (['clean', 'repeat', 'frames', 'scale', 'steps', 'ground'] as const).some((name) => query.has(name)),
      width: number('width'), height: number('height'), scale: number('scale'), steps: number('steps'), ground: number('ground'),
    },
  };
}
