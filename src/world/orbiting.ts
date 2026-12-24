/**
 * Planets that go round their star while the game runs: circles, sped up so that the motion can be seen. A planet has no
 * frame of its own. Its place is in its system's frame, where 64 bits still hold millimetres, and the offset is written
 * anew as time passes. game/carry.ts takes the camera along. The solar system stands still, at its date (solarSystem.ts).
 */
import { LIGHT_YEAR } from '../space/units';
import { add, scale, type Vec3 } from '../space/vec3';

/** false: every orbit stands where it began, and nothing else changes. */
export const ORBITS_MOVE = true;
/** Metres: from further than this a planet is too small to see, so neither the label nor F takes it. */
export const PLANET_SEEN = 0.02 * LIGHT_YEAR;

/** A circle round the middle of the system's frame. Lengths are in the frame's units. */
export interface Orbiting {
  /** The very offset of the place's position, which is what moves. */
  readonly at: [number, number, number];
  readonly radius: number;
  /** Radians each second of the game. */
  readonly rate: number;
  readonly phase: number;
  /** Two directions in the plane of the circle, a quarter turn apart. */
  readonly x: Vec3;
  readonly z: Vec3;
  /** A moon stands beside its planet, this far off. */
  readonly aside?: Vec3;
}

/** Puts an orbit where it is after so many seconds of the game. */
export function orbitTo({ at, radius, rate, phase, x, z, aside }: Orbiting, seconds: number): void {
  const angle = phase + (ORBITS_MOVE ? rate * seconds : 0);
  let offset = add(scale(x, radius * Math.cos(angle)), scale(z, radius * Math.sin(angle)));
  if (aside) offset = add(offset, aside);
  [at[0], at[1], at[2]] = offset;
}

/** What the label says of the speed. times: how many times faster than really. */
export const fasterText = (times: number): string =>
  (ORBITS_MOVE ? ` Orbits run ${times.toLocaleString('en')} times faster here.` : '');
