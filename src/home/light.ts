/** Flying at the speed of light, or a power of ten times it, in a straight line, stopping short of anything solid. */
import { displacement, move, rebase, type Position } from '../space/frames';
import { dot, length, normalize, scale, sub, type Vec3 } from '../space/vec3';
import type { Place } from '../world/types';
import { LIGHT } from './numbers';

/** Seconds to come to rest before something solid, and the slowest share of light speed on the way there. */
const BRAKING = 0.5, SLOWEST = 0.02;
/**
 * Above light speed: the most the ship flies at, in shares of the way left to something solid ahead, a second. So it
 * comes down smoothly through all the powers of ten, and no frame's step is more than a small part of what is left.
 */
const APPROACH = 2.5;
/** Powers of ten a second that the speed follows a change of multiple, up and down. */
const RISES = 2.5, FALLS = 5;
/** The way flown is added up afresh once it is this many times what is left, or rounding would tell close to the goal. */
const AFRESH = 1000;
/** Metres to go that count as there. */
const THERE = 1;

/** Metres along a direction to where the game would hold the camera off a place, and that place. */
export function obstacle(at: Position, direction: Vec3, places: readonly Place[]): { metres: number; place?: Place } {
  let metres = Infinity, place: Place | undefined;
  for (const one of places) {
    const held = one.radius * one.closest;
    if (!held || one.trail) continue;
    const to = displacement(at, one.position), along = dot(to, direction);
    if (along <= 0) continue; // behind, or being left
    const miss = length(sub(to, scale(direction, along)));
    if (miss >= held) continue;
    const entry = Math.max(0, along - Math.sqrt((held - miss) * (held + miss)));
    if (entry < metres) { metres = entry; place = one; }
  }
  return { metres, place };
}

export class LightTravel {
  readonly direction: Vec3;
  /**
   * The position is worked out from where it began, or last changed frame: far from any origin a single frame's step is
   * lost to rounding, but their sum is not.
   */
  private from: Position;
  private travelled = 0;
  /** The power of ten times light speed that the ship has reached on its way to the one asked for. */
  private exponent = 0;

  constructor(at: Position, forward: Vec3) {
    this.from = at;
    this.direction = normalize(forward);
  }

  /**
   * One frame. wanted: the power of ten times light speed asked for. stopped: what it came to rest before, if it did.
   * The whole step is tested against what is solid, so however long it is, it cannot go through anything.
   */
  step(at: Position, seconds: number, places: readonly Place[], wanted = 0): { position: Position; velocity: Vec3; stopped?: Place } {
    const { metres: left, place } = obstacle(at, this.direction, places);
    this.exponent += Math.max(-FALLS * seconds, Math.min(RISES * seconds, wanted - this.exponent));
    const last = LIGHT * Math.max(SLOWEST, Math.min(1, Math.sqrt((2 * left) / (LIGHT * BRAKING))));
    const speed = Math.min(LIGHT * 10 ** this.exponent, Math.max(last, APPROACH * left));
    const step = Math.min(left, speed * seconds);
    this.travelled += step;
    const position = rebase(move(this.from, scale(this.direction, this.travelled)));
    if (position.frame !== this.from.frame || this.travelled > AFRESH * (left - step)) { this.from = position; this.travelled = 0; }
    const stopped = left - step <= THERE ? place : undefined;
    return { position, velocity: stopped ? [0, 0, 0] : scale(this.direction, speed), stopped };
  }
}
