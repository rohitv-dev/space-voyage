import { DROP, STRETCH, TUNNEL, warpAt, type WarpLook, type WarpPhase } from '../flight/warpJump';
import type { Cover } from './Jump';

/**
 * The warp as a way for a jump to hide its work, in place of the fade. The game's loop moves it on, a frame at a
 * time, and draws what step() gives. The drop out of the tunnel is asked for only once all is ready.
 */
export class WarpCover implements Cover {
  private phase?: WarpPhase;
  private seconds = 0;
  private tunnelled = 0;
  private leaving = false;
  /** Ends the wait of whoever asked for the cover, or for it to be taken away. */
  private done?: () => void;

  get active(): boolean { return !!this.phase; }
  /** Where it has got to, for the sound. */
  get at(): { readonly phase: WarpPhase; readonly seconds: number } | undefined {
    return this.phase && { phase: this.phase, seconds: this.seconds };
  }

  cover(dark: boolean): Promise<void> {
    if (dark) {
      this.phase = 'stretch';
      this.seconds = 0;
      this.leaving = false;
    } else {
      if (!this.phase) return Promise.resolve();
      this.leaving = true;
    }
    return new Promise((done) => { this.done = done; });
  }

  clear(): void {
    this.phase = undefined;
    this.finish();
  }

  /** Moves on by a frame. What to draw, or nothing once the view is as it is. */
  step(seconds: number): WarpLook | undefined {
    if (!this.phase) return undefined;
    // A long frame, such as one that loads, must not skip any of it.
    this.seconds += Math.min(0.05, Math.max(0, seconds));
    if (this.phase === 'stretch' && this.seconds >= STRETCH) {
      this.phase = 'tunnel';
      this.seconds = 0;
      this.finish();
    } else if (this.phase === 'tunnel' && this.leaving && this.seconds >= TUNNEL) {
      this.phase = 'drop';
      this.tunnelled = this.seconds;
      this.seconds = 0;
    } else if (this.phase === 'drop' && this.seconds >= DROP) {
      this.clear();
      return undefined;
    }
    return warpAt(this.phase, this.seconds, this.tunnelled);
  }

  private finish(): void {
    const done = this.done;
    this.done = undefined;
    done?.();
  }
}
