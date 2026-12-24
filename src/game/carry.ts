/**
 * Moves the planets on, and takes the camera along with one of them: the goal of a flight, or else the planet it is
 * close to. Its share comes and goes over a second, so that nothing jerks, and the camera's own speed knows nothing of
 * it: flight works beside a moving planet as beside one that stands.
 */
import { displacement, type Position } from '../space/frames';
import { add, length, scale, sub, type Vec3 } from '../space/vec3';
import { smooth } from '../world/galaxyShape';
import { orbitTo } from '../world/orbiting';
import type { Place } from '../world/types';

/** Seconds for the camera to take up a planet's motion, or to let go of it. */
const EASE = 1;
/** A planet takes along a camera within this many radii, or within this many seconds of its way: beyond, it can be caught. */
const RADII = 60, SECONDS = 3;
/** And the goal of a flight from this many sizes of its orbit, while its motion still looks small. */
const ORBITS = 4;
/** During a flight, the planet being left carries the camera until it is this many of its radii away. */
const LEAVING = 30;
/** The one carrying holds on until this much further. */
const HOLD = 1.25;

export class Carry {
  /** How far each has taken over, 0..1. */
  private readonly shares = new Map<Place, number>();
  private held?: Place;

  /** After a jump: at once with the goal, if it moves. */
  snap(goal: Place): void {
    this.shares.clear();
    this.held = goal.orbit && goal;
    if (this.held) this.shares.set(this.held, 1);
  }

  private choose(places: readonly Place[], at: Position, goal?: Place): Place | undefined {
    const { held } = this;
    if (goal && held && held !== goal) {
      // Not where the goal is that near to it too, as its moons are: the camera could never leave for them.
      const near = LEAVING * held.radius;
      if (length(displacement(held.position, at)) < near && length(displacement(held.position, goal.position)) > near) return held;
    }
    let best: Place | undefined, least = Infinity;
    for (const place of goal ? [goal] : places) {
      const { orbit, radius, position } = place;
      if (!orbit) continue;
      const distance = length(displacement(position, at)), size = orbit.radius * position.frame.unit;
      let reach = goal ? Math.max(ORBITS * size, RADII * radius) : Math.max(RADII * radius, SECONDS * orbit.rate * size);
      if (place === this.held) reach *= HOLD;
      // The nearest for its size.
      const nearness = distance / radius / (place === this.held ? HOLD : 1);
      if (distance < reach && nearness < least) { best = place; least = nearness; }
    }
    return best;
  }

  /**
   * Moves every planet to where it is at this time, and says how far the camera goes with them, in metres.
   * goal: that of the automatic flight under way.
   */
  step(places: readonly Place[], at: Position, goal: Place | undefined, seconds: number, time: number): Vec3 {
    this.held = this.choose(places, at, goal);
    if (this.held && !this.shares.has(this.held)) this.shares.set(this.held, 0);
    // Copied, as the offsets are written over.
    const before = new Map([...this.shares.keys()].map((place) => [place, add(place.position.offset, [0, 0, 0])]));
    for (const place of places) if (place.orbit) orbitTo(place.orbit, time);
    let moved: Vec3 = [0, 0, 0], all = 0;
    for (const [place, share] of this.shares) {
      const next = Math.min(1, Math.max(0, share + ((place === this.held ? 1 : -1) * seconds) / EASE));
      if (!next) { this.shares.delete(place); continue; }
      this.shares.set(place, next);
      const weight = smooth(0, 1, next);
      moved = add(moved, scale(sub(place.position.offset, before.get(place)!), weight * place.position.frame.unit));
      all += weight;
    }
    return scale(moved, 1 / Math.max(1, all));
  }
}
