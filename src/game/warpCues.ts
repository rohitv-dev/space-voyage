/**
 * What is heard of a warp, and when: its moments, read each frame from the clocks that the picture runs on, so that
 * both share them. Each is told once.
 */
import { DROP, IMPACT, NEAR_AFTER, type WarpPhase } from '../flight/warpJump';

/** What the sound is told. */
export interface WarpCues {
  /** A warp begins: by tunnel, or a flight within a system. */
  enter(near: boolean): void;
  /** The view has stretched away into the tunnel. A flight within a system has no such moment. */
  tunnel(): void;
  /** The goal will stop dead in so many seconds. */
  arrive(seconds: number): void;
  /** Broken off before its end: all of it is to stop. */
  end(): void;
}

/** The clock of a warp by tunnel, as WarpCover gives it. */
export interface TunnelClock { readonly phase: WarpPhase; readonly seconds: number }
/** That of a flight within a system, the same object as long as it is the same flight. */
export interface NearClock { readonly seconds: number; readonly path: { readonly lasts: number } }

/** A frame's most, by which a warp that ran its course may be seen short of its end. */
const FRAME = 0.06;

export class WarpCueing {
  private near?: NearClock;
  private tunnel?: TunnelClock;
  private tunnelled = false;
  private arriving = false;

  /** Call each frame, after the clocks have moved. cues: none while there is no sound yet. */
  step(tunnel: TunnelClock | undefined, near: NearClock | undefined, cues?: WarpCues): void {
    const same = near ? near === this.near : !this.near && !!tunnel && !!this.tunnel && !(tunnel.phase === 'stretch' && this.tunnel.phase !== 'stretch');
    if (!same) {
      if (this.cutShort()) cues?.end();
      this.tunnelled = this.arriving = false;
      if (near || tunnel) cues?.enter(!!near);
    }
    this.near = near;
    this.tunnel = near ? undefined : tunnel;
    if (near) {
      const left = near.path.lasts - near.seconds;
      if (!this.arriving && left <= IMPACT) {
        this.arriving = true;
        cues?.arrive(Math.max(0, left));
      }
    } else if (tunnel) {
      if (tunnel.phase === 'tunnel' && !this.tunnelled) {
        this.tunnelled = true;
        cues?.tunnel();
      } else if (tunnel.phase === 'drop' && !this.arriving) {
        this.arriving = true;
        cues?.arrive(Math.max(0, IMPACT - tunnel.seconds));
      }
    }
  }

  /** Whether the warp last seen stopped before it was over. */
  private cutShort(): boolean {
    if (this.near) return this.near.seconds < this.near.path.lasts + NEAR_AFTER;
    return !!this.tunnel && !(this.tunnel.phase === 'drop' && this.tunnel.seconds >= DROP - FRAME);
  }
}
