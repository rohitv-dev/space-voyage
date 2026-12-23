import type { Place } from '../world/types';
import { distanceText, nameInside, originText, speedText } from './words';

const PAUSE = 125; // milliseconds between updates
const LINGER = 6000; // milliseconds before the label fades

export interface LabelState {
  /** What is near, or being looked at. */
  readonly place?: Place;
  /** Distance to `flyingTo` during an automatic flight, otherwise to `place`. */
  readonly metres: number;
  /** Metres per second. */
  readonly speed: number;
  readonly flyingTo?: Place;
}

/** A quiet caption: what is there, how far, how fast, and whether it is real. */
export class Label {
  private readonly lines = ['name', 'detail', 'about'].map((className) => {
    const element = document.createElement('div');
    element.className = className;
    return { element, text: '' };
  });
  private place?: Place;
  private updated = -Infinity;
  private changed = -Infinity;
  private quiet = false;

  constructor(private readonly element: HTMLElement) {
    element.replaceChildren(...this.lines.map((line) => line.element));
  }

  /** Call it every frame. It touches the page only when the words change. */
  show({ place, metres, speed, flyingTo }: LabelState): void {
    const now = performance.now();
    if (now - this.updated < PAUSE) return;
    this.updated = now;

    const subject = flyingTo ?? place, pace = speedText(speed);
    if (subject !== this.place || pace || flyingTo) this.changed = now;
    this.place = subject;
    const quiet = now - this.changed > LINGER;
    if (quiet !== this.quiet) {
      this.quiet = quiet;
      this.element.classList.toggle('quiet', quiet);
    }

    const detail = subject ? [distanceText(metres), pace, originText(subject)] : [pace];
    this.write(0, flyingTo ? `Flying to ${nameInside(flyingTo)}` : place?.name ?? '');
    this.write(1, detail.filter(Boolean).join(' · '));
    this.write(2, flyingTo ? 'Steer to take over' : place?.about ?? '');
  }

  private write(index: number, text: string): void {
    const line = this.lines[index];
    if (line.text === text) return;
    line.text = text;
    line.element.textContent = text;
  }
}
