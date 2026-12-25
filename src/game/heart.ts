/** The black hole at the heart of the galaxy the camera is in or has just reached, or beside its star, offered to fly to. */
import { COMPANION_REACH } from '../world/galaxyShape';
import { displacement, type Position } from '../space/frames';
import { length } from '../space/vec3';
import { handcrafted } from '../world/handcrafted';
import type { Place } from '../world/types';

export interface Heart { readonly galaxy: Place; readonly hole: Place }

/** The galaxies placed by hand that have a drawn hole (Place.heart). Visited galaxies bring their own. */
const HEARTS: readonly Heart[] = handcrafted.places().flatMap((galaxy) => (galaxy.heart ? [{ galaxy, hole: galaxy.heart }] : []));

/** The offer holds to the galaxy's radius, or this far past where a flight to it ends if that is further out. */
const BEYOND = 1.05;
/** Once offered, it holds this much further still, so that it cannot flicker at the edge. */
const LEFT = 1.05;
/** Arrival distances of a hole: nearer than NEAR it is no longer offered, until the camera is FAR from it again. */
const NEAR = 3, FAR = 4;

/** What is read of the game. */
interface Ship {
  readonly flight: { readonly position: Position };
  readonly trip?: { readonly goal: Place };
  readonly visited: readonly { readonly place: Place; readonly hole?: Place }[];
}

export class HeartOffer {
  private galaxy?: Place;
  /** Where the last automatic flight went, until the camera is out of its range. */
  private goal?: Place;
  private near = false;

  /** Call it every frame. */
  offer({ flight: { position }, trip, visited }: Ship): Heart | undefined {
    // First the smallest of the galaxies the camera is inside, or has flown to and is in range of: a small one may lie
    // in a big one, and a flight to it end outside its radius. Otherwise, as not only the home of the stars counts (a
    // flight may end further out than a galaxy becomes home), the nearest for its range. One without a hole counts too,
    // so that no neighbour's is offered there.
    this.goal = trip?.goal ?? this.goal;
    let galaxy: Place | undefined, hole: Place | undefined, least = Infinity;
    const consider = (one: Place, its?: Place) => {
      const held = this.galaxy === one ? LEFT : 1, away = length(displacement(one.position, position));
      const share = away / (one.radius * Math.max(1, one.arrival.distance * BEYOND) * held);
      const gone = this.goal !== undefined && (this.goal === one || this.goal === its);
      if (gone && !trip && share > 1) this.goal = undefined;
      // A companion is drawn, and holds its stars, well past its radius. A cluster's is only that of half its light.
      const reach = one.cluster ? one.arrival.distance * BEYOND : one.galaxy?.host === undefined ? 1 : COMPANION_REACH;
      const inside = away <= one.radius * reach * held;
      // Below 0 for those that come first, the smallest lowest.
      const rank = inside || (gone && share <= 1) ? -1 / one.radius : share;
      if (rank <= 1 && rank < least) { galaxy = one; hole = its; least = rank; }
    };
    for (const one of HEARTS) consider(one.galaxy, one.hole);
    for (const one of visited) if (one.place.galaxy) consider(one.place, one.hole);
    // By a star with a hole beside it, that one is meant.
    for (const { place, hole: its } of visited) {
      if (!place.galaxy && its && length(displacement(place.position, position)) < its.listedWithin!) { galaxy = place; hole = its; }
    }
    this.galaxy = galaxy;
    if (!galaxy || !hole) {
      this.near = false;
      return undefined;
    }
    this.near = length(displacement(hole.position, position)) < (this.near ? FAR : NEAR) * hole.arrival.distance * hole.radius;
    return this.near || trip?.goal === hole ? undefined : { galaxy, hole };
  }
}
