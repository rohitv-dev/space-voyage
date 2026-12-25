/**
 * Reads the game into a Mood. It only reads: the world, flight and drawing know nothing of sound.
 */
import { displacement, type Position } from '../space/frames';
import { AU } from '../space/units';
import { length } from '../space/vec3';
import { smooth } from '../space/smooth';
import { COMPANION_REACH } from '../world/galaxyShape';
import type { Place } from '../world/types';
import type { Mood, Near, Scale } from './mood';

/** Metres from a star or planet within which one is in its system. */
const SYSTEM = 200 * AU;
/** A galaxy holds the camera to this many of its radii. */
const AROUND = 1.2;
/** In arrival distances: a thing is wholly close by here, and unheard from here on. */
const CLOSE = 1.5, FAR = 100;
/**
 * A black hole or neutron star is tiny, so by its own size it would be heard only from right beside it: it is heard
 * from at least this many metres off. Short of the stars that circle the real ones.
 */
const HEARD = 0.1 * AU;
/** A black hole or neutron star at least this close by goes before any star, which is far larger and so seems nearer. */
const FAINT = 0.05;
/**
 * Metres per second: flight by hand swells from the first, above the speed of light, and until it falls under the
 * second. Two, so that it does not come and go at one speed.
 */
const WARP = 1e9, WARP_ENDS = 3e8;
/** Metres per second, as powers of ten: the swell's speed is 0 at the first and 1 at the second. */
const SLOW = 6, FAST = 18;

const kindOf = (place: Place): Near =>
  place.neutronStar ? 'neutronStar' : place.blackHole ? 'blackHole' : place.body?.kind === 'star' ? 'star' : 'none';

/** speed: metres per second. flying: an automatic flight is under way. was: whether the last mood was flying. */
export function readMood(places: readonly Place[], at: Position, speed: number, flying: boolean, was = false): Mood {
  let near: Near = 'none', closeness = 0, turn: number | undefined, best = 0;
  let system = false, galaxy = false, empty = false;
  for (const place of places) {
    const distance = length(displacement(place.position, at));
    if (place.body && distance < SYSTEM) system = true;
    else if (place.galaxy) galaxy ||= distance < place.radius * (place.galaxy.host === undefined ? AROUND : COMPANION_REACH);
    else if (place.empty) empty ||= distance < place.radius;
    const kind = kindOf(place);
    if (kind === 'none') continue;
    const whole = CLOSE * place.arrival.distance * place.radius;
    const compact = kind !== 'star', far = (whole / CLOSE) * FAR;
    // By the ratios of distances, as they span so many.
    const by = 1 - smooth(Math.log(whole), Math.log(compact ? Math.max(far, HEARD) : far), Math.log(distance));
    const rank = compact && by > FAINT ? 1 + by : by;
    if (rank > best) {
      best = rank;
      closeness = by;
      near = kind;
      turn = place.neutronStar?.turn;
    }
  }
  const scale: Scale = system ? 'system' : galaxy ? 'stars' : empty ? 'void' : 'galaxies';
  const warp = Math.min(Math.max((Math.log10(speed) - SLOW) / (FAST - SLOW), 0), 1) || 0;
  return { scale, near, closeness, turn, speed: warp, flying: flying || speed > (was ? WARP_ENDS : WARP) };
}
