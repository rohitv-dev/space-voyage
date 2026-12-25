/**
 * Moves the places on, and takes the camera along with one of them: the goal of a flight, or else the one it is close
 * to. Its share comes and goes over a second, so that nothing jerks, and the camera's own speed knows nothing of it:
 * flight works beside a moving planet as beside one that stands.
 */
import { displacement, type Frame, type Position } from '../space/frames';
import { add, length, scale, sub, type Vec3 } from '../space/vec3';
import { smooth } from '../world/galaxyShape';
import { orbitTo } from '../world/orbiting';
import type { Place } from '../world/types';

/** Seconds for the camera to take up a planet's motion, or to let go of it. */
const EASE = 1;
/** The one carrying holds on until this much further. */
const HOLD = 1.25;
const STILL: Vec3 = [0, 0, 0];

export class Carry {
  /** How far each has taken over, 0..1. */
  private readonly shares = new Map<Place, number>();
  private held?: Place;
  /** A hold brought back from further than it would take: it lasts to this many metres. */
  private stretched?: { readonly place: Place; readonly within: number };

  get holding(): Place | undefined { return this.held; }

  /**
   * After a jump: at once with the goal if it moves, and otherwise with what would be chosen here. held: what had hold
   * here before, which holds on further than it takes hold. A flight may have had it take or keep hold from further
   * still, and then it does so from here.
   */
  snap(places: readonly Place[], at: Position, goal?: Place, held?: Place): void {
    this.shares.clear();
    this.held = held;
    const orbit = held?.orbit, distance = orbit ? length(displacement(held!.position, at)) : 0;
    // No further than any flight holds from.
    this.stretched = orbit && distance > orbit.within && distance < HOLD * Math.max(orbit.goalWithin, orbit.leaveWithin)
      ? { place: held!, within: distance } : undefined;
    this.held = goal?.orbit ? goal : this.choose(places, at);
    if (this.held) this.shares.set(this.held, 1);
  }

  private choose(places: readonly Place[], at: Position, goal?: Place): Place | undefined {
    const { held } = this;
    if (goal && held && held !== goal) {
      // Not where the goal is that near to it too, or it to the goal, as moons are: the camera could never leave for them.
      const near = held.orbit!.leaveWithin, both = Math.max(near, goal.orbit?.leaveWithin ?? 0);
      if (length(displacement(held.position, at)) < near && length(displacement(held.position, goal.position)) > both) return held;
    }
    let best: Place | undefined, least = Infinity;
    for (const place of goal ? [goal] : places) {
      const { orbit, radius, position } = place;
      if (!orbit || (!goal && orbit.clear && length(displacement(orbit.clear.of, at)) < orbit.clear.within)) continue;
      const distance = length(displacement(position, at));
      const within = this.stretched?.place === place ? this.stretched.within : orbit.within;
      const reach = (goal ? orbit.goalWithin : within) * (place === held ? HOLD : 1);
      // The nearest for its size.
      const nearness = distance / radius / (place === held ? HOLD : 1);
      if (distance < reach && nearness < least) { best = place; least = nearness; }
    }
    return best;
  }

  /**
   * Moves every place to where it is at this time of the clock, and says how far to move the camera, in metres. It may
   * be inside a frame that moves, which takes it along by itself: that much is taken off.
   * goal: that of the automatic flight under way. seconds: of the game.
   */
  step(places: readonly Place[], at: Position, goal: Place | undefined, seconds: number, time: number): Vec3 {
    this.held = this.choose(places, at, goal);
    // Over once let go, or once back within the usual reach.
    const kept = this.stretched;
    if (kept && (kept.place !== this.held || length(displacement(kept.place.position, at)) < kept.place.orbit!.within)) this.stretched = undefined;
    if (this.held && !this.shares.has(this.held)) this.shares.set(this.held, 0);
    // How far each frame and each place in its frame went, in metres.
    const frames = new Map<Frame, Vec3>(), own = new Map<Place, Vec3>();
    for (const place of places) {
      const { orbit, position } = place;
      if (!orbit) continue;
      const before = add(orbit.at, STILL); // copied, as it is written over
      orbitTo(orbit, time);
      const went = sub(orbit.at, before);
      if (orbit.frame) frames.set(orbit.frame, scale(went, orbit.frame.parent!.unit));
      else own.set(place, scale(went, position.frame.unit));
    }
    const carried = (frame: Frame | null): Vec3 => {
      let sum = STILL;
      for (; frame; frame = frame.parent) sum = add(sum, frames.get(frame) ?? STILL);
      return sum;
    };
    let moved = STILL, weights = 0, shares = 0;
    for (const [place, share] of this.shares) {
      const next = Math.min(1, Math.max(0, share + ((place === this.held ? 1 : -1) * seconds) / EASE));
      if (!next) { this.shares.delete(place); continue; }
      this.shares.set(place, next);
      const weight = smooth(0, 1, next);
      moved = add(moved, scale(add(own.get(place) ?? STILL, carried(place.position.frame)), weight));
      weights += weight;
      shares += next;
    }
    // By the shares together, so that the hold does not weaken while it passes from one to another.
    if (weights) moved = scale(moved, smooth(0, 1, Math.min(1, shares)) / weights);
    return sub(moved, carried(at.frame));
  }
}
