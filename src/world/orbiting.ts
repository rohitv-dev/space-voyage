/**
 * Places that move while the game runs, by the clock (clock.ts). A place's offset is written anew as time passes, or,
 * for a planet of the Sun, the origin of its own frame. game/carry.ts takes the camera along.
 */
import type { Frame, Position } from '../space/frames';
import { LIGHT_YEAR } from '../space/units';
import { add, scale, type Vec3 } from '../space/vec3';

/** false: everything stands where it began and does not turn, and nothing else changes. */
export const ORBITS_MOVE = true;
/** Metres: from further than this a planet is too small to see, so neither the label nor F takes it. */
export const PLANET_SEEN = 0.02 * LIGHT_YEAR;
/** A place takes along a camera within this many of its radii, at least. */
export const RADII = 60;
/** On a circle: or within this many seconds of its way, beyond which it can be caught. */
const SECONDS = 3;
/** And the goal of a flight from this many sizes of its orbit, while its motion still looks small. */
export const ORBITS = 4;
/** On a circle: a flight that leaves it is taken along until this many of its radii away. */
const LEAVING = 30;

/** A way to move. Distances are in metres, but for the offset itself. */
export interface Orbiting {
  /** What moves: the very offset of the place's position, or the origin of its frame. */
  readonly at: [number, number, number];
  /** What that is at a time of the clock, in its own units. */
  readonly path: (time: number) => Vec3;
  /** How near a camera must be to be taken along: by itself, as the goal of a flight, and when a flight leaves it. */
  readonly within: number;
  readonly goalWithin: number;
  readonly leaveWithin: number;
  /** The frame whose origin `at` is, if the planet has one of its own. */
  readonly frame?: Frame;
  /** Metres: a camera this near that place is not taken along, unless this is the goal of its flight. */
  readonly clear?: { readonly of: Position; readonly within: number };
  /** Of a circle: radians each second of the game at full pace. */
  readonly rate?: number;
}

/** A circle round the middle of a frame. Lengths are in the frame's units. */
interface Circle {
  readonly radius: number;
  readonly rate: number;
  readonly phase: number;
  /** Two directions in the plane of the circle, a quarter turn apart. */
  readonly x: Vec3;
  readonly z: Vec3;
  /** A moon stands beside its planet, this far off. */
  readonly aside?: Vec3;
}

/** unit: of the frame, in metres. size: the radius of the place itself, in metres. */
export function circling({ radius, rate, phase, x, z, aside }: Circle, unit: number, size: number): Orbiting {
  const round = radius * unit;
  return {
    at: [0, 0, 0], rate,
    path: (time) => {
      const angle = phase + rate * time;
      const offset = add(scale(x, radius * Math.cos(angle)), scale(z, radius * Math.sin(angle)));
      return aside ? add(offset, aside) : offset;
    },
    within: Math.max(RADII * size, SECONDS * rate * round),
    goalWithin: Math.max(ORBITS * round, RADII * size),
    leaveWithin: LEAVING * size,
  };
}

/**
 * Puts a place where it is at this time of the clock. This moves the place itself, which everyone shares, so a test
 * that moves one sets it back.
 */
export function orbitTo({ at, path }: Orbiting, time: number): void {
  [at[0], at[1], at[2]] = path(ORBITS_MOVE ? time : 0);
}
