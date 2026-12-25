/**
 * The one clock that Earth, the Moon, the planets and those of other stars move and turn by. It runs fast, and eases to
 * real speed near a solid surface and near Saturn's rings, so that what is close can be looked at.
 */
import { displacement, type Position } from '../space/frames';
import { KM } from '../space/units';
import { add, length, scale, sub, type Vec3 } from '../space/vec3';
import { axesAbout } from './directions';
import { smooth } from '../space/smooth';
import { ORBITS_MOVE } from './orbiting';
import { kmToRings } from './saturnRings';
import { UP, type Place } from './types';

/** Times faster than really that the solar system and TRAPPIST-1 run at full pace. */
export const FASTER = 1000;
/** Real speed from the first down, full pace from the second up: radii above a ball, and km from the rings. */
const ABOVE = [0.1, 2] as const, FROM_RINGS = [10000, 150000] as const;
/** And beside a small black hole, so that its star stands to be looked at: shares of the way from the hole to the star. */
const BESIDE = [0.02, 0.5] as const;

/** 0..1 between the two, evenly in ratios. */
const eased = (value: number, [from, to]: readonly [number, number]) =>
  smooth(Math.log(from), Math.log(to), Math.log(Math.max(value, 1e-9)));

/** The share of full pace that the clock runs at with the camera here. It depends on the place alone, so it is the same going in and out. */
export function shareAt(places: readonly Place[], at: Position): number {
  let least = 1, faster = FASTER;
  for (const { body, position, radius, axis, faster: own = FASTER, companion } of places) {
    if (companion) {
      const s = eased(length(displacement(position, at)) / length(displacement(position, companion.position)), BESIDE);
      if (s < least) { least = s; faster = own; }
    }
    if (!body || body.kind === 'star') continue;
    const way = displacement(position, at);
    let s = eased(length(way) / radius - 1, ABOVE);
    if (body.ownRings) s = Math.min(s, eased(kmToRings(scale(way, 1 / KM), axis!), FROM_RINGS));
    if (s < least) { least = s; faster = own; }
  }
  return faster ** (least - 1);
}

/** Radians that a body has turned by this time of the clock. day: see Body. */
export function turnAt(day: number, time: number): number {
  // The whole turns go first, to stay exact after a long while.
  return ORBITS_MOVE ? 2 * Math.PI * (((time * FASTER) / day) % 1) : 0;
}

/** A body's own axes, y its pole, once it has turned: eastwards is right-handed about the pole. */
export function turnedAxes([x, y, z]: readonly [Vec3, Vec3, Vec3], day: number, time: number): [Vec3, Vec3, Vec3] {
  const angle = turnAt(day, time), c = Math.cos(angle), s = Math.sin(angle);
  return [sub(scale(x, c), scale(z, s)), y, add(scale(z, c), scale(x, s))];
}

/** The way from the middle of a turning body to a point on it at this time of the clock, in degrees as for Storm. */
export function wayTo({ axis = UP, body }: Place, latitude: number, longitude: number, time: number): Vec3 {
  const [x, y, z] = body?.day ? turnedAxes(axesAbout(axis), body.day, time) : axesAbout(axis);
  const a = (latitude * Math.PI) / 180, b = (longitude * Math.PI) / 180;
  return add(add(scale(x, Math.cos(a) * Math.cos(b)), scale(y, Math.sin(a))), scale(z, -Math.cos(a) * Math.sin(b)));
}
