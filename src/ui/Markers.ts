import { isDark, seenRadius, UNSEEN, type Sight } from '../game/lookedAt';
import { halfTangent, onScreen, rayThrough, type Pose } from '../render/view';
import { displacement, type Position } from '../space/frames';
import { dot, length, type Vec3 } from '../space/vec3';
import type { Place } from '../world/types';
import { metresTo } from './groups';
import { placeWords, type Rect } from './placing';
import { onPress } from './press';
import { distanceText, originMark } from './words';

const PAUSE = 125; // milliseconds between picks, and between measurings
const STILL = 4000; // milliseconds after the pointer last moved until nothing is marked under it
const REACH = 16; // pixels from the pointer that still count
const LEAST = 12; // pixels, the smallest ring
const LARGEST = 0.4; // of the window's smaller side: anything larger has no ring

/** What is read of the game. */
export interface Seeing {
  readonly flight: Pose;
  readonly trip?: object;
  pointedAt(direction: Vec3, reach: number): Sight | undefined;
}

type Marked = { readonly position: Position; readonly radius: number; readonly name: string };
type Spot = { readonly x: number; readonly y: number };

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

const focal = (fov: number, height: number) => height / 2 / halfTangent(fov);

/** A ring round an object, and the words beside it. */
export class Mark {
  private readonly ring = make('div', 'ring');
  private readonly words = make('div', 'words');
  private readonly name = make('span', 'name');
  private readonly detail = make('span', 'detail');
  /** What the page was last told, so that it is told only of changes. */
  private readonly told = new Map<string, string>();
  private size = { width: 0, height: 0 };
  private measured = -Infinity;
  /** Where the words were last put. */
  at?: Rect;

  constructor(parent: HTMLElement, className: string, button?: HTMLElement) {
    this.words.append(this.name, this.detail, ...(button ? [button] : []));
    for (const element of [this.ring, this.words]) {
      element.classList.add(className);
      element.hidden = true;
    }
    parent.append(this.ring, this.words);
  }

  /** pointer: where the pointer was, for what is too large to ring. */
  show(object: Marked, detail: string, pointer: Spot, aim: Pose, avoid: () => readonly Rect[], now: number): void {
    const window = { width: innerWidth, height: innerHeight };
    const way = displacement(aim.position, object.position), distance = length(way);
    const angle = Math.asin(distance > object.radius ? object.radius / distance : 1);
    const scale = focal(aim.fov, window.height);
    const radius = Math.max(LEAST, Math.round(angle < Math.PI / 2 ? scale * Math.tan(angle) + 4 : Infinity));
    const large = radius > LARGEST * Math.min(window.width, window.height);
    let spot: Spot | undefined;
    if (large) {
      // Seen while any of it is within the corners of the view.
      const off = Math.acos(Math.max(-1, Math.min(1, dot(way, aim.forward) / distance)));
      if (off - angle < Math.atan(Math.hypot(window.width, window.height) / 2 / scale)) spot = pointer;
    } else {
      const seen = onScreen(aim, way, window.width, window.height);
      if (seen && seen.x >= 0 && seen.y >= 0 && seen.x <= window.width && seen.y <= window.height) spot = seen;
    }
    this.toggle(this.words, !!spot);
    this.toggle(this.ring, !!spot && !large);
    if (!spot) return;
    const changed = [this.write(this.name, object.name), this.write(this.detail, detail)].includes(true);
    if (changed || now - this.measured >= PAUSE || !this.size.width) {
      this.measured = now;
      this.size = { width: this.words.offsetWidth, height: this.words.offsetHeight };
    }
    if (!large) {
      this.style(this.ring, 'width', `${2 * radius}px`);
      this.style(this.ring, 'height', `${2 * radius}px`);
      this.style(this.ring, 'transform', `translate(${(spot.x - radius).toFixed(1)}px, ${(spot.y - radius).toFixed(1)}px)`);
    }
    const at = placeWords({ ...spot, radius: large ? 0 : radius }, this.size, window, avoid());
    this.at = { left: at.x, top: at.y, right: at.x + this.size.width, bottom: at.y + this.size.height };
    this.style(this.words, 'transform', `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`);
  }

  hide(): void {
    this.toggle(this.ring, false);
    this.toggle(this.words, false);
  }

  private toggle(element: HTMLElement, shown: boolean): void {
    if (element.hidden === shown) element.hidden = !shown;
  }

  private write(element: HTMLElement, text: string): boolean {
    if (element.textContent === text) return false;
    element.textContent = text;
    return true;
  }

  private style(element: HTMLElement, property: 'width' | 'height' | 'transform', value: string): void {
    const key = `${element.className} ${property}`;
    if (this.told.get(key) === value) return;
    this.told.set(key, value);
    element.style[property] = value;
  }
}

/** Marks what is under the pointer, and what was clicked, with a button to fly there. */
export class Markers {
  private readonly under: Mark;
  private readonly chosen: Mark;
  /** Round a lone black hole that is hinted at. */
  private readonly hinted: Mark;
  private chosenNow?: { readonly place: Place; readonly key: string; readonly pointer: Spot };
  private hover?: Sight;
  /** The pointer over the canvas, and when it last moved. */
  private pointer?: Spot & { readonly time: number };
  private picked = -Infinity;
  private measured = -Infinity;
  private rects: readonly Rect[] = [];
  private trip?: object;
  private off = false;

  constructor(
    element: HTMLElement, private readonly canvas: HTMLElement, private readonly seeing: Seeing,
    onFly: () => void, private readonly avoid: () => readonly Rect[],
  ) {
    const button = make('button', 'fly', 'Fly there');
    button.type = 'button';
    onPress(button, onFly);
    this.under = new Mark(element, 'under');
    this.hinted = new Mark(element, 'under');
    this.chosen = new Mark(element, 'chosen', button);
    canvas.addEventListener('pointermove', (event) => { this.pointer = { x: event.clientX, y: event.clientY, time: performance.now() }; });
    canvas.addEventListener('pointerleave', () => { this.pointer = undefined; });
  }

  get selected(): Place | undefined { return this.chosenNow?.place; }

  /** A click: selects what is under it, or nothing. */
  select(x: number, y: number): void {
    if (this.off) return;
    const sight = this.pick(x, y);
    this.chosenNow = sight && { place: sight.place(), key: sight.key, pointer: { x, y } };
  }

  clear(): void { this.chosenNow = undefined; }

  /** Call it every frame. off: nothing is marked, as during a jump. unseen: a lone black hole to mark. */
  frame(now: number, off: boolean, pressed: boolean, unseen?: Place): void {
    this.off = off;
    const { trip, flight } = this.seeing;
    if (off || (trip && trip !== this.trip)) this.clear();
    this.trip = trip;
    const pointer = !off && !pressed && this.pointer && now - this.pointer.time < STILL ? this.pointer : undefined;
    if (!pointer) this.hover = undefined;
    else if (now - this.picked >= PAUSE) {
      this.picked = now;
      this.hover = this.pick(pointer.x, pointer.y);
    }
    const cursor = this.hover ? 'pointer' : '';
    if (this.canvas.style.cursor !== cursor) this.canvas.style.cursor = cursor;

    const avoid = () => {
      if (now - this.measured >= PAUSE) {
        this.measured = now;
        this.rects = this.avoid();
      }
      return this.rects;
    };
    const chosen = this.chosenNow;
    if (chosen) {
      const { place } = chosen;
      const detail = [distanceText(metresTo(place, flight.position)), place.origin === 'imagined' ? originMark(place) : ''];
      this.chosen.show({ name: isDark(place) ? UNSEEN : place.name, position: place.position, radius: seenRadius(place) }, detail.filter(Boolean).join(' · '), chosen.pointer, flight, avoid, now);
    } else this.chosen.hide();
    if (this.hover && pointer && this.hover.key !== chosen?.key) this.under.show(this.hover, '', pointer, flight, avoid, now);
    else this.under.hide();
    if (unseen && !off && unseen !== chosen?.place) this.hinted.show({ name: '', position: unseen.position, radius: 0 }, '', { x: 0, y: 0 }, flight, avoid, now);
    else this.hinted.hide();
  }

  private pick(x: number, y: number): Sight | undefined {
    const { flight } = this.seeing, width = this.canvas.clientWidth, height = this.canvas.clientHeight;
    return this.seeing.pointedAt(rayThrough(flight, x, y, width, height), Math.atan(REACH / focal(flight.fov, height)));
  }
}
