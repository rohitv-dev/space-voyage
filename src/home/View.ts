/** The clock home, the travel line and the Sun's marker on the page. */
import type { Pose } from '../render/view';
import { displacement } from '../space/frames';
import { LIGHT_YEAR, MEGAPARSEC } from '../space/units';
import { length } from '../space/vec3';
import { speedGoal } from '../world/cells';
import { earth, milkyWay, sun } from '../world/handcrafted';
import type { Space } from '../world/space';
import type { Place } from '../world/types';
import { placeWords, type Rect, type Size } from '../ui/placing';
import './home.css';
import { nearestThing } from './nearest';
import { clockText, Faintness, IN_SYSTEM, markerSpot, markOpacity, travelText } from './numbers';

const LOOK_EVERY = 500; // milliseconds between looks for the nearest thing
const LOOK_SOONEST = 100; // and when the speed has changed, as every frame while it ramps
const INSET = 36, GAP = 8, DOT = 5; // pixels

export interface Seen {
  readonly flight: Pose;
  readonly places: readonly Place[];
  readonly space: Space;
  /** Flying at light speed. */
  readonly light: boolean;
  /** Metres a second. */
  readonly speed: number;
  /** Nothing is shown, as during a jump. */
  readonly off: boolean;
  /** The line above the bar can be read. */
  readonly canSay: boolean;
  /** What the marker at the edge must not cover. */
  avoid(): readonly Rect[];
}

export class HomeView {
  private readonly faintness = new Faintness();
  private readonly words: HTMLElement;
  private readonly clock: HTMLElement;
  private readonly travel: HTMLElement;
  private readonly mark: HTMLElement;
  private readonly name: HTMLElement;
  private looked = -Infinity;
  /** The speed the travel line was made for. */
  private lookedSpeed = 0;
  private rects: readonly Rect[] = [];
  private measured = -Infinity;
  /** Of the marker, measured when its name changes: measuring every frame lays the page out. */
  private size = { width: 0, height: 0 };

  constructor(element: HTMLElement) {
    const part = (selector: string) => element.querySelector<HTMLElement>(selector)!;
    this.words = part('#home-words');
    this.clock = part('.clock');
    this.travel = part('.travel');
    this.mark = part('#home-mark');
    this.name = part('#home-mark span');
  }

  /** Call it every frame. Returns what is to be said once. */
  frame(now: number, { flight, places, space, light, speed, off, canSay, avoid }: Seen): string | undefined {
    this.words.hidden = off;
    if (off) {
      this.mark.hidden = true;
      return undefined;
    }
    write(this.clock, clockText(length(displacement(flight.position, earth.position))));
    if (!light) {
      write(this.travel, '');
      this.looked = -Infinity;
    } else if (now - this.looked >= LOOK_EVERY
      || (now - this.looked >= LOOK_SOONEST && Math.abs(speed - this.lookedSpeed) > 0.1 * this.lookedSpeed)) {
      this.looked = now;
      this.lookedSpeed = speed;
      // So fast that the nearer stars or galaxies are not made, the nearest thing is not known.
      const unknown = (space.starsInReach && speedGoal(space.stars.sizes[0]!, speed / LIGHT_YEAR) < 1)
        || speedGoal(space.galaxies.sizes[0]!, speed / MEGAPARSEC) < 1;
      const nearest = unknown ? undefined : nearestThing(space, places, flight.position);
      write(this.travel, nearest ? travelText(nearest.metres, nearest.noun, speed) : '');
    }

    const way = displacement(flight.position, sun.position), metres = length(way);
    const { hollow, galaxy, say } = this.faintness.frame(metres, length(displacement(flight.position, milkyWay.position)), canSay);
    const window = { width: innerWidth, height: innerHeight };
    const spot = markerSpot(flight, way, window.width, window.height, INSET);
    this.mark.hidden = !spot.edge && metres < IN_SYSTEM;
    if (this.mark.hidden) return say;
    const named = write(this.name, galaxy ? 'Sun · Milky Way' : 'Sun');
    this.mark.classList.toggle('hollow', hollow);
    this.mark.style.opacity = markOpacity(metres).toFixed(2);
    if (named || !this.size.width) this.size = { width: this.mark.offsetWidth, height: this.mark.offsetHeight };
    const { size } = this;
    let at = { x: spot.x - size.width / 2, y: spot.y - DOT };
    if (spot.edge) {
      if (now - this.measured >= 125) { this.measured = now; this.rects = avoid(); }
      at = placeMark(at, size, window, this.rects);
    }
    this.mark.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
    return say;
  }
}

/** The top left corner of the marker at the edge: where it is wanted, inside the window and clear of the rectangles. */
export function placeMark(
  at: { readonly x: number; readonly y: number }, size: Size, window: Size, avoid: readonly Rect[],
): { x: number; y: number } {
  // placeWords sets words right of a ring, a gap away: so the ring is put that far left of where they are wanted. Words
  // that would not fit there it flips to the ring's other side, so they are not wanted past the window's edge.
  const x = Math.min(at.x, window.width - GAP - size.width);
  return placeWords({ x: x - GAP, y: at.y + size.height / 2, radius: 0 }, size, window, avoid);
}

/** Whether it changed. */
function write(element: HTMLElement, text: string): boolean {
  if (element.textContent === text) return false;
  element.textContent = text;
  return true;
}
