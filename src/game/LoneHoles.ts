/** The lone black hole near the camera, if any: found, hinted at and forgotten again. Only one is kept. */
import { displacement, removeFrame, type Position } from '../space/frames';
import { LIGHT_YEAR } from '../space/units';
import { length, scale } from '../space/vec3';
import type { Home } from '../world/home';
import { loneIn, lonePlace, SMALL_HOLES, type Lone } from '../world/imaginedHoles';
import type { Space } from '../world/space';
import type { Place } from '../world/types';

const { cell, hint, slow } = SMALL_HOLES.lone;
/** A hint given holds until this much further. */
const HOLD = 1.2;
/** Light-years past which the one kept is forgotten. */
const FORGET = 2 * hint;
/** Light-years: none is this near a real star. */
const CLEAR = 0.5;

type Cell = readonly [number, number, number];

export class LoneHoles {
  private kept?: Place;
  private hinting = false;
  private open = false;
  /** What the cells looked in hold, by home and cell. Only those lately near. */
  private readonly looked = new Map<string, Lone | null>();
  /** Whether a real star is where one would be. Asked once, as it takes the whole catalogue. */
  private readonly taken = new WeakMap<Lone, boolean>();

  constructor(private readonly space: Space) {}

  /** The one that is one of the places now: hinted at, flown to, or right here. */
  get place(): Place | undefined { return this.open ? this.kept : undefined; }
  /** The one to hint at. */
  get hinted(): Place | undefined { return this.hinting ? this.kept : undefined; }

  /** Call it every frame. speed: metres per second. goal: of the automatic flight under way. */
  look(at: Position, speed: number, goal?: Place): void {
    if (goal?.unseen) this.keep(goal);
    else this.find(at);
    const { kept } = this;
    if (!kept) {
      this.hinting = this.open = false;
      return;
    }
    const distance = length(displacement(kept.position, at)), here = distance < kept.speaksWithin!;
    this.hinting = !here && goal !== kept && speed < slow * LIGHT_YEAR
      && distance < hint * LIGHT_YEAR * (this.hinting ? HOLD : 1) && kept.unseen!.home === this.space.home.place;
    this.open = this.hinting || here || goal === kept;
  }

  /** The one of a cell again, for a saved spot. */
  recall(home: Home, at: Cell): Place | undefined {
    const lone = this.of(home, at);
    if (!lone) return undefined;
    this.keep(lonePlace(home, at, lone));
    this.open = true;
    return this.kept;
  }

  clear(): void {
    this.forget();
    this.hinting = this.open = false;
  }

  private find(at: Position): void {
    const { home } = this.space;
    const [x, y, z] = scale(displacement(home.place.position, at), 1 / LIGHT_YEAR), reach = hint * HOLD;
    let best: Cell | undefined, found: Lone | undefined, least = reach;
    for (let i = Math.floor((x - reach) / cell); i <= Math.floor((x + reach) / cell); i++) {
      for (let j = Math.floor((y - reach) / cell); j <= Math.floor((y + reach) / cell); j++) {
        for (let k = Math.floor((z - reach) / cell); k <= Math.floor((z + reach) / cell); k++) {
          const lone = this.of(home, [i, j, k]);
          if (!lone) continue;
          const distance = Math.hypot(lone.at[0] - x, lone.at[1] - y, lone.at[2] - z);
          if (distance < least && !this.onStar(home, lone)) { best = [i, j, k]; found = lone; least = distance; }
        }
      }
    }
    const { kept } = this;
    const stale = kept && kept.unseen!.home !== home.place;
    if (best) {
      if (stale || kept?.unseen!.cell.join() !== best.join()) this.keep(lonePlace(home, best, found!));
    } else if (kept && (stale || length(displacement(kept.position, at)) > FORGET * LIGHT_YEAR)) this.forget();
  }

  private of(home: Home, at: Cell): Lone | undefined {
    const name = `${home.key} ${at.join()}`;
    let lone = this.looked.get(name);
    if (lone === undefined) {
      if (this.looked.size >= 64) this.looked.clear();
      this.looked.set(name, lone = loneIn(home, at) ?? null);
    }
    return lone ?? undefined;
  }

  /** Whether a real star is there: only among the Milky Way's, which are measured from its centre. */
  private onStar(home: Home, lone: Lone): boolean {
    let taken = this.taken.get(lone);
    if (taken === undefined) {
      this.taken.set(lone, taken = home.key === '' && !!this.space.realStars?.anyWithin(lone.at, CLEAR));
    }
    return taken;
  }

  private keep(place: Place): void {
    if (place === this.kept) return;
    this.forget();
    this.kept = place;
    // One picked before it was forgotten, and flown to now, gets its frame back.
    const system = place.position.frame.parent!;
    if (!system.parent!.children.includes(system)) system.parent!.children.push(system);
  }

  private forget(): void {
    if (this.kept) removeFrame(this.kept.position.frame.parent!);
    this.kept = undefined;
  }
}
