import type { Place } from '../world/types';
import type { NearestGalaxy } from '../world/whereabouts';
import { distanceText, nameInside, nearestText, originText, speedText, timeText } from './words';

const PAUSE = 125; // milliseconds between updates
const LINGER = 6000; // milliseconds before the label fades
const FIELD_NOTE = 'The field lines are drawn to show what is invisible.';

export interface LabelState {
  /** Where the camera is, by whereabouts(). */
  readonly place?: Place;
  /** Distance to `flyingTo` during an automatic flight, otherwise to `place`. */
  readonly metres: number;
  /** Metres per second. */
  readonly speed: number;
  readonly flyingTo?: Place;
  /** Inside an empty region: takes the place of the distance to it. */
  readonly nearest?: NearestGalaxy;
  /** How many times faster than really time runs at `place`, where anything moves. */
  readonly faster?: number;
  /** Field lines are drawn round `place`. */
  readonly drawn?: boolean;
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
  private drawn = false;

  constructor(private readonly element: HTMLElement) {
    element.replaceChildren(...this.lines.map((line) => line.element));
  }

  /** Call it every frame. It touches the page only when the words change. */
  show({ place, metres, speed, flyingTo, nearest, faster, drawn = false }: LabelState): void {
    const now = performance.now();
    if (now - this.updated < PAUSE) return;
    this.updated = now;

    const subject = flyingTo ?? place, pace = speedText(speed);
    if (subject !== this.place || pace || flyingTo || drawn !== this.drawn) this.changed = now;
    this.place = subject;
    this.drawn = drawn;
    const quiet = now - this.changed > LINGER;
    if (quiet !== this.quiet) {
      this.quiet = quiet;
      this.element.classList.toggle('quiet', quiet);
    }

    // In flight the line is about the goal, and has no room for more. An empty region is real, so it needs no mark.
    const around = flyingTo ? undefined : nearest;
    const detail = subject ? [around ? nearestText(around) : distanceText(metres), pace, around ? '' : originText(subject)] : [pace];
    this.write(0, flyingTo ? `Flying to ${nameInside(flyingTo)}` : place?.name ?? '');
    this.write(1, detail.filter(Boolean).join(' · '));
    const about = place && metres < (place.aboutWithin ?? Infinity) ? place.about : undefined;
    this.write(2, flyingTo ? 'Press Stop or F to stop here' : [about, faster && timeText(faster), drawn && FIELD_NOTE].filter(Boolean).join(' '));
  }

  private write(index: number, text: string): void {
    const line = this.lines[index];
    if (line.text === text) return;
    line.text = text;
    line.element.textContent = text;
  }
}
