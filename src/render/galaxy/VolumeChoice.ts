import { dot, length, scale, type Vec3 } from '../../space/vec3';
import { smooth } from '../../space/smooth';
import { VOLUME_FROM, type GalaxyShape } from '../../world/galaxyShape';
import type { Place } from '../../world/types';
import type { StandIn, Visited } from '../Layer';
import { from, type Pose } from '../view';

/** The Milky Way has no small picture. It fades in as a point. */
const POINT_FROM = [1.5, 5] as const;
/** Seconds for one volume to fade out before another, and for that one to fade in. */
const SWAP = 0.3;
/** How much larger another galaxy must look to take the volume from the one shown, so that two cannot take turns. */
const CLEARLY = 1.15;
/** Radians beyond the edges of the picture that still count as in view, so that turning finds the volume already there. */
const MARGIN = (10 * Math.PI) / 180;

type Galaxy = Place & { readonly galaxy: GalaxyShape };

export interface Chosen {
  readonly galaxy: Galaxy;
  /** Apparent radius, in radians. */
  readonly size: number;
  /** How strongly the volume shows, 0..1. */
  readonly presence: number;
  /** The small picture it takes the place of by as much. */
  readonly standIn: readonly StandIn[];
}

/** Whether a ball shows in the picture, or nearly. size: its radius over its distance. view: tangents of half the field of view. */
function inView(toward: Vec3, size: number, pose: Pose, view: readonly [number, number]): boolean {
  if (size >= 1) return true; // from inside, as the Milky Way is seen, it is all around
  const reach = Math.asin(size) + MARGIN, ahead = dot(toward, pose.forward);
  return [[dot(toward, pose.right), view[0]], [dot(toward, pose.up), view[1]]].every(([side, tangent]) => {
    const half = Math.atan(tangent);
    return Math.asin(Math.max(-1, Math.min(1, ahead * Math.sin(half) - Math.abs(side) * Math.cos(half)))) >= -reach;
  });
}

/**
 * Chooses the one galaxy drawn as a volume: the largest in view, keeping the one shown while nothing in view is clearly
 * larger. One that can be seen is never swapped for another at once.
 */
export class VolumeChoice {
  private shown?: Galaxy;
  private fade = 1;
  /** After a jump there is nothing to fade from. */
  private cut = true;

  reset(): void { this.shown = undefined; this.cut = true; }

  choose(
    places: readonly Place[], visited: readonly Visited[], pose: Pose, view: readonly [number, number], pixelAngle: number, seconds: number,
  ): Chosen | undefined {
    const look = (galaxy: Galaxy) => {
      const eye = from(galaxy, pose.position), size = 1 / length(eye);
      const seen = inView(scale(eye, -size), size, pose, view);
      const visit = visited.find((one) => one.place === galaxy);
      // One visited from its sprite takes over from that.
      const [least, full] = visit ? VOLUME_FROM : POINT_FROM;
      const share = visit?.share ?? 1;
      return { galaxy, size, seen, visit, presence: smooth(least, full, size / pixelAngle) * share };
    };
    let best: ReturnType<typeof look> | undefined;
    for (const place of places) {
      // A companion is drawn by its larger neighbour, which is visited whenever it is (Visits.visit).
      if (!place.galaxy || place.galaxy.host !== undefined) continue;
      const one = look(place as Galaxy);
      // What does not show, or is out of view, is no reason to take another volume away.
      if (one.seen && one.presence > 0 && one.size > (best?.size ?? 0)) best = one;
    }
    const jumped = this.cut || seconds < 0;
    this.cut = false;

    const last = this.shown && places.includes(this.shown) ? look(this.shown) : undefined;
    const held = last && last.presence > 0 ? last : undefined;
    // With nothing in view, the last stays, so that turning back finds it.
    const wanted = held && (!best || (held.seen && best.size <= held.size * CLEARLY)) ? held : best;

    let chosen = wanted;
    if (!jumped && held?.seen && wanted?.galaxy !== held.galaxy && this.fade > seconds / SWAP) {
      this.fade -= seconds / SWAP;
      chosen = held;
    } else if (wanted && wanted.galaxy === this.shown) {
      this.fade = jumped ? 1 : Math.min(1, this.fade + seconds / SWAP);
    } else {
      this.fade = jumped ? 1 : 0;
    }
    this.shown = chosen?.galaxy;
    if (!chosen) return undefined;

    const presence = chosen.presence * smooth(0, 1, this.fade);
    const standIn: StandIn[] = chosen.visit ? [{ found: chosen.visit.found, share: presence }] : [];
    // A companion drawn with it steps aside by as much, visited or not.
    const other = chosen.galaxy.galaxy.companion?.key;
    if (other) standIn.push({ found: { id: { from: 'catalogue', key: other } }, share: presence });
    return { galaxy: chosen.galaxy, size: chosen.size, presence, standIn };
  }
}
