/**
 * A jet whose direction swings round a cone, as SS 433's. Its gas flies ballistically: each blob goes straight on, at
 * the jet's speed, the way the jet pointed when it left. The blobs together draw a corkscrew that moves outwards; it does
 * not turn as one rigid thing. The delay of light from the blobs' different distances is left out: it is drawn as the
 * gas is now.
 */
import { add, cross, normalize, scale, type Vec3 } from '../space/vec3';
import { ORBITS_MOVE } from './orbiting';

export interface Precession {
  /** Radians between the jet and the middle of its cone. */
  readonly angle: number;
  /** Days for one swing round. */
  readonly days: number;
  /** How far round it is at time 0 of the clock, in turns. */
  readonly start: number;
  /** How many times faster than really it runs at the clock's full pace (Place.faster). */
  readonly faster: number;
}

/** How far round the jet is at this time of the clock, in turns, 0..1. */
export function turnsAt({ days, start, faster }: Precession, clock: number): number {
  const turns = start + ((ORBITS_MOVE ? clock : 0) * faster) / (days * 86400);
  return turns - Math.floor(turns);
}

/** Light-years that gas goes in one swing: the length of one turn of the corkscrew. speed: as a share of light's. */
export const turnLength = ({ days }: Precession, speed: number): number => (speed * days) / 365.25;

/**
 * The way, along the jet's axes (y the middle of the cone), to the gas that is now `far` light-years out: the way the
 * jet pointed when it left. turns: how far round the jet is now. 
 */
export function jetWay(precession: Precession, speed: number, turns: number, far: number): Vec3 {
  const round = 2 * Math.PI * (turns - far / turnLength(precession, speed)), lean = Math.sin(precession.angle);
  return [lean * Math.cos(round), Math.cos(precession.angle), lean * Math.sin(round)];
}

/** Straight pieces in each jet of a corkscrew as drawn, in bunches that a ray can pass by at once. */
export const HELIX_BUNCHES = 10, HELIX_PIECES = 16;
export const HELIX_POINTS = HELIX_BUNCHES * HELIX_PIECES + 1;

/**
 * The points of one jet now, hole-centred in the jet's axes and in light-years, four numbers each: the place and how far
 * along the jet it is. They crowd towards the root. The other jet is opposite. length: of the jet. into: HELIX_POINTS * 4.
 */
export function jetPoints(precession: Precession, speed: number, turns: number, length: number, into: Float32Array): void {
  for (let i = 0; i < HELIX_POINTS; i++) {
    const s = i / (HELIX_POINTS - 1), far = length * s * Math.sqrt(s), way = jetWay(precession, speed, turns, far);
    into.set([far * way[0], far * way[1], far * way[2], far], 4 * i);
  }
}

/** The axes of a disc that stands across the jet as it leaves now, in the world's directions: y the jet's way. */
export function discAcross(
  [x, y, z]: readonly [Vec3, Vec3, Vec3], precession: Precession, speed: number, clock: number,
): [Vec3, Vec3, Vec3] {
  const [a, b, c] = jetWay(precession, speed, turnsAt(precession, clock), 0);
  const way = add(add(scale(x, a), scale(y, b)), scale(z, c));
  const side = normalize(cross(way, z));
  return [side, way, cross(side, way)];
}
