import type { Destination } from '../world/types';

/** Seconds to wait for the cells at most. Later ones fill in while the player looks. */
const LOAD_LIMIT = 8;

/** What a jump needs from the game. */
export interface Ways {
  /** Fades to black, or back. */
  cover(dark: boolean): Promise<void>;
  /** Puts the camera at the goal. */
  move(goal: Destination): void;
  /** Makes what is around it. */
  load(): Promise<void>;
  /** Draws it afresh, enough frames for past ones and the eye to settle. */
  redraw(): Promise<void>;
  /** The game goes on: the time spent meanwhile must not count as a slow frame, nor anything pressed meanwhile act. */
  resume(): void;
  report(error: unknown): void;
}

/** A jump behind a black screen, one at a time. */
export class Jump {
  /** From the choice until the picture is back: no keys, and no second jump. */
  busy = false;
  /** While the screen is black: the game must neither step nor draw by itself. */
  held = false;

  constructor(private readonly ways: Ways) {}

  async to(goal: Destination): Promise<void> {
    if (this.busy) return;
    const { ways } = this;
    this.busy = true;
    try {
      await ways.cover(true);
      this.held = true;
      ways.move(goal);
      await this.atMost(ways.load()).catch((error: unknown) => ways.report(error)); // what there is can still be drawn
      await ways.redraw();
    } catch (error) {
      ways.report(error);
    }
    // Whatever went wrong, the game goes on and the screen comes back.
    this.held = false;
    try {
      ways.resume();
      await ways.cover(false);
    } catch (error) {
      ways.report(error);
    } finally {
      this.busy = false;
    }
  }

  private async atMost(loading: Promise<void>): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<void>((_, fail) => { timer = setTimeout(() => fail(new Error('The cells took too long')), LOAD_LIMIT * 1000); });
    try { await Promise.race([loading, late]); } finally { clearTimeout(timer); }
  }
}
