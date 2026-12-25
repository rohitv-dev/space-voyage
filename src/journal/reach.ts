import { displacement } from '../space/frames';
import { dot, length } from '../space/vec3';
import type { Destination, Place } from '../world/types';
import { crop } from './picture';
import type { Camera, Page } from './types';

/** Seconds a place must be reached without a break, and the most that one look may count of them. */
const STAY = 2, LONGEST_LOOK = 0.5;
/** A page is filled from within this many times the distance where an automatic flight ends. */
const ENOUGH = 2;
/** Whether this is the place of a page. Names count only for what is placed by hand: others may share them. */
export function isOf({ of }: Page, place: Destination): boolean {
  if (typeof of !== 'string') return place.catalogue?.kind === of.kind && place.catalogue.key === of.key;
  return !place.catalogue && place.origin !== 'imagined' && place.name === of;
}

/** Near enough to the page's place, wherever the camera looks. */
export function within(page: Page, place: Place, camera: Camera): boolean {
  const distance = length(displacement(camera.position, place.position));
  return distance <= ENOUGH * place.arrival.distance * place.radius && !(page.outside && distance <= place.radius);
}

/**
 * Near enough to the page's place, and with some of it on screen. aspect: the screen's width over its height.
 * pictured: only what a picture would keep of the screen counts (picture.ts).
 */
export function reached(page: Page, place: Place, camera: Camera, aspect: number, pictured = false): boolean {
  if (!within(page, place, camera)) return false;
  const way = displacement(camera.position, place.position), distance = length(way);
  if (distance <= place.radius) return true;
  const tangent = Math.tan((camera.fov * Math.PI) / 360);
  const kept = pictured ? crop(aspect, 1) : { width: aspect, height: 1 };
  const wide = tangent * kept.width, high = tangent * kept.height;
  const x = dot(way, camera.right) / distance, y = dot(way, camera.up) / distance, z = dot(way, camera.forward) / distance;
  // The middle is on the screen. No angle is needed, and a tiny far place has none that could be told from rounding.
  if (z > 0 && Math.abs(x) <= wide * z && Math.abs(y) <= high * z) return true;
  // The point of the screen's rectangle nearest to the place's middle, one step ahead of the camera.
  const ahead = Math.max(z, 1e-9);
  const u = Math.max(-wide, Math.min(wide, x / ahead)), v = Math.max(-high, Math.min(high, y / ahead));
  // By the tangent, which keeps small angles exact, as the cosine does not.
  const off = Math.atan2(Math.hypot(y - z * v, z * u - x, x * v - y * u), x * u + y * v + z);
  return off <= Math.asin(place.radius / distance);
}

/**
 * Holds back the places that are near already at the first look, as Earth is at the start, until each has once been
 * out of reach by distance: looking away does not count. close: the ids of the pages within reach, seen or not.
 * near: those reached. Returns those of near that count.
 */
export function arrivals(): (close: readonly string[], near: readonly string[]) => string[] {
  let held: Set<string> | undefined;
  return (close, near) => {
    const still = new Set(held ? close.filter((id) => held!.has(id)) : close);
    held = still;
    return near.filter((id) => !still.has(id));
  };
}

/** Times the stays, so that a place only rushed past fills no page. */
export class Watch {
  private stays = new Map<string, { time: number; told: boolean }>();

  /**
   * near: the ids of the pages reached now. seconds: since the last look. Returns those that have now stayed long enough.
   * wait: none is returned yet, though the stays still count. atOnce: those reached now need stay no longer.
   */
  look(near: readonly string[], seconds: number, wait = false, atOnce = false): string[] {
    const stays = new Map<string, { time: number; told: boolean }>(), due: string[] = [];
    for (const id of near) {
      if (stays.has(id)) continue;
      const before = this.stays.get(id);
      // A first sighting counts nothing: the time since the last look was not spent there.
      const stay = before ?? { time: 0, told: false };
      if (before) stay.time += Math.max(0, Math.min(seconds, LONGEST_LOOK));
      if (atOnce) stay.time = STAY;
      if (!wait && !stay.told && stay.time >= STAY) {
        stay.told = true;
        due.push(id);
      }
      stays.set(id, stay);
    }
    this.stays = stays;
    return due;
  }
}
