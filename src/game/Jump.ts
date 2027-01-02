import type { Destination } from '../world/types';

/** Seconds to wait for the cells at most. Later ones fill in while the player looks. */
const LOAD_LIMIT = 8;

/** What hides the work of a jump: the fade to black, or the warp. */
export interface Cover {
  /** Hides the view, or shows it again. */
  cover(dark: boolean): Promise<void>;
  /** Takes it away at once, whatever has happened. */
  clear?(): void;
}

/** What a jump needs from the game. Its own cover is the fade. */
export interface Ways extends Cover {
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

/** A jump behind a cover, one at a time. */
export class Jump {
  /** From the choice until the picture is back: no keys, and no second jump. */
  busy = false;
  /** While the view is covered: the game must neither step nor draw the scene by itself. */
  held = false;

  constructor(private readonly ways: Ways) {}

  async to(goal: Destination, cover: Cover = this.ways): Promise<void> {
    if (this.busy) return;
    const { ways } = this;
    this.busy = true;
    try {
      await cover.cover(true);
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
      await cover.cover(false);
    } catch (error) {
      ways.report(error);
    } finally {
      cover.clear?.();
      this.busy = false;
    }
  }

  private async atMost(loading: Promise<void>): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<void>((_, fail) => { timer = setTimeout(() => fail(new Error('The cells took too long')), LOAD_LIMIT * 1000); });
    try { await Promise.race([loading, late]); } finally { clearTimeout(timer); }
  }
}
