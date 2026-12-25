/** The black hole at the heart of the galaxy the camera is in, offered to fly to. */
import { displacement, type Position } from '../space/frames';
import { length } from '../space/vec3';
import { milkyWay, sagittariusA } from '../world/handcrafted';
import { quasar, quasarGalaxy } from '../world/quasar';
import type { Place } from '../world/types';

export interface Heart { readonly galaxy: Place; readonly hole: Place }

/** Only holes that are drawn are listed. Others join as they are made. */
const HEARTS: readonly Heart[] = [{ galaxy: milkyWay, hole: sagittariusA }, { galaxy: quasarGalaxy, hole: quasar }];

/** Radii of a galaxy: once inside, the camera counts as inside up to here, so that the offer cannot flicker at the edge. */
const LEFT = 1.05;
/** Arrival distances of a hole: nearer than NEAR it is no longer offered, until the camera is FAR from it again. */
const NEAR = 3, FAR = 4;

/** What is read of the game. */
interface Ship {
  readonly space: { readonly home: { readonly place: Place } };
  readonly flight: { readonly position: Position };
  readonly trip?: { readonly goal: Place };
}

export class HeartOffer {
  private inside?: Heart;
  private near = false;

  /** Call it every frame. */
  offer({ space, flight: { position }, trip }: Ship): Heart | undefined {
    const { place } = space.home, heart = HEARTS.find((one) => one.galaxy === place);
    const within = heart && length(displacement(place.position, position)) <= place.radius * (this.inside === heart ? LEFT : 1);
    this.inside = within ? heart : undefined;
    if (!this.inside) {
      this.near = false;
      return undefined;
    }
    const { hole } = this.inside;
    this.near = length(displacement(hole.position, position)) < (this.near ? FAR : NEAR) * hole.arrival.distance * hole.radius;
    return this.near || trip?.goal === hole ? undefined : this.inside;
  }
}
