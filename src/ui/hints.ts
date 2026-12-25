import type { Seen } from './seen';

/** In the order they are offered. */
const HINTS = {
  stop: 'Press Stop whenever you like',
  look: 'Drag to look around',
  go: 'Click a star or planet to go there',
  fly: 'Hold Forward to fly where you look',
};
type Hint = keyof typeof HINTS;

const PAUSE = 1500; // milliseconds between two hints
const GIVE_UP = 20000; // milliseconds up, after which one not followed waits for the next visit
const STOP_READ = 8000; // milliseconds up, after which the one about Stop has been read
const TURNED = 100; // pixels of looking round that show it is known
const FLOWN = 1000; // milliseconds of flying by hand that show it is known

export interface Moment {
  /** No hint now. What the player does still counts. */
  readonly blocked: boolean;
  /** An automatic flight is under way. */
  readonly trip: boolean;
  /** Pixels the mouse turned the view by since the last frame. */
  readonly turned: number;
  /** Something is selected by a click. */
  readonly selected: boolean;
  /** The player is flying by hand. */
  readonly flying: boolean;
  /** Other words are where the hint would be, so its time stands still. */
  readonly covered: boolean;
}

/** One hint at a time about what the player has not done yet. */
export class Hints {
  private shown?: Hint;
  private readonly up: Partial<Record<Hint, number>> = {};
  private ended = -Infinity;
  private last?: number;
  private turned = 0;
  private flown = 0;
  private trip = false;

  constructor(private readonly seen: Seen) {}

  /** Call it every frame. Returns the hint to show, or nothing. */
  frame(now: number, { blocked, trip, turned, selected, flying, covered }: Moment): string {
    const step = Math.min(100, now - (this.last ?? now)); // a hidden tab counts for little
    this.last = now;
    if ((this.turned += turned) >= TURNED) this.seen.add('look');
    if (selected) this.seen.add('go');
    if (flying && (this.flown += step) >= FLOWN) this.seen.add('fly');
    if (this.trip && !trip) this.seen.add('stop');
    this.trip = trip;
    const { shown } = this;
    if (shown && (this.up[shown] = (this.up[shown] ?? 0) + (covered ? 0 : step)) >= STOP_READ && shown === 'stop') this.seen.add('stop');

    const suits: Record<Hint, boolean> = { stop: trip, look: true, go: !trip, fly: !trip };
    const next = blocked ? undefined : (Object.keys(HINTS) as Hint[])
      .find((hint) => suits[hint] && !this.seen.has(hint) && (this.up[hint] ?? 0) < GIVE_UP);
    if (next !== this.shown) {
      if (this.shown) this.ended = now;
      this.shown = now - this.ended >= PAUSE ? next : undefined;
    }
    return this.shown ? HINTS[this.shown] : '';
  }
}
