/** The imagined nebula near the camera, if any: found, made a place and forgotten again. Only one is kept. */
import { displacement, removeFrame, type Position } from '../space/frames';
import { LIGHT_YEAR } from '../space/units';
import { length, scale } from '../space/vec3';
import { milkyWay } from '../world/handcrafted';
import { imaginedNebula, NEBULAE, nebulaIn, type Cloud } from '../world/imaginedNebulae';
import type { Place } from '../world/types';

const { cell, range } = NEBULAE;
/** One kept stays until this much further, so that it does not come and go. */
const HOLD = 1.1;

type Cell = readonly [number, number, number];

export class ImaginedNebulae {
  private kept?: Place;
  /** What the cells looked in hold. Only those lately near. */
  private readonly looked = new Map<string, Cloud | null>();

  /** The one that is one of the places now. */
  get place(): Place | undefined { return this.kept; }

  /** Call it every frame. goal: of the automatic flight under way. */
  look(at: Position, goal?: Place): void {
    if (goal?.imaginedNebula) {
      this.keep(goal);
      return;
    }
    const eye = scale(displacement(milkyWay.position, at), 1 / LIGHT_YEAR);
    let best: Cell | undefined, found: Cloud | undefined, least = Infinity;
    const first = eye.map((n) => Math.floor((n - range) / cell)), last = eye.map((n) => Math.floor((n + range) / cell));
    for (let i = first[0]; i <= last[0]; i++) {
      for (let j = first[1]; j <= last[1]; j++) {
        for (let k = first[2]; k <= last[2]; k++) {
          const cloud = this.of([i, j, k]);
          if (!cloud) continue;
          const distance = Math.hypot(cloud.at[0] - eye[0], cloud.at[1] - eye[1], cloud.at[2] - eye[2]);
          if (distance < range && distance < least) { best = [i, j, k]; found = cloud; least = distance; }
        }
      }
    }
    const { kept } = this;
    if (best) {
      if (kept?.imaginedNebula!.join() !== best.join()) this.keep(imaginedNebula(best, found!));
    } else if (kept && length(displacement(kept.position, at)) > HOLD * range * LIGHT_YEAR) this.clear();
  }

  /** The one of a cell again, for a saved spot or a jump. */
  recall(at: Cell): Place | undefined {
    const cloud = this.of(at);
    if (!cloud) return undefined;
    this.keep(imaginedNebula(at, cloud));
    return this.kept;
  }

  keep(place: Place): void {
    if (place === this.kept) return;
    this.clear();
    this.kept = place;
    // One picked before it was forgotten, and flown to now, gets its frame back.
    const { frame } = place.position;
    if (!frame.parent!.children.includes(frame)) frame.parent!.children.push(frame);
  }

  clear(): void {
    if (this.kept) removeFrame(this.kept.position.frame);
    this.kept = undefined;
  }

  private of(at: Cell): Cloud | undefined {
    const name = at.join();
    let cloud = this.looked.get(name);
    if (cloud === undefined) {
      if (this.looked.size >= 512) this.looked.clear();
      this.looked.set(name, cloud = nebulaIn(at) ?? null);
    }
    return cloud ?? undefined;
  }
}
