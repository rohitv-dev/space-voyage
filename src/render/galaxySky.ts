import type { Position } from '../space/frames';
import { length } from '../space/vec3';
import { clearOf } from '../world/brightness';
import { milkyWay } from '../world/handcrafted';
import type { Place } from '../world/types';
import type { Visited } from './Layer';
import { from } from './view';

/** An imagined ring galaxy is mostly empty: passing through it must not leave a black sky. */
const INSIDE_RING = 0.8;

/**
 * The share of another galaxy's light that gets through from inside one, whose own stars outshine it. inside: one of
 * GALAXY_SKY's. A visited galaxy counts by its share, so that nothing changes at once. own: the galaxy that is drawn,
 * which does not dim itself.
 */
export function clearSky(inside: number, visited: readonly Visited[], position: Position, own?: Place): number {
  let clear = own === milkyWay ? 1 : clearOf(inside, length(from(milkyWay, position)));
  for (const { place, kind, share } of visited) {
    // Nor does the companion it draws.
    if (kind !== 'galaxy' || place === own || (own?.galaxy?.companion && place.galaxy?.host !== undefined)) continue;
    // The handcrafted rings keep their settled looks.
    const through = place.origin === 'imagined' && place.galaxy?.wheel ? Math.max(inside, INSIDE_RING) : inside;
    clear = Math.min(clear, 1 - share * (1 - clearOf(through, length(from(place, position)))));
  }
  return clear;
}
