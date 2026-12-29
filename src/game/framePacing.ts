/** Frames a second that the cap never goes below, on a screen that can show as many. */
const LEAST = 60;
// A screen measured this much under a multiple, as 119.9 Hz or a jittery 118, still counts as it.
const SHORT = 0.05;
const SAMPLES = 40; // gaps between screen refreshes that the period is taken from
const ENOUGH = 8; // gaps before anything is left out
const PAUSE = 100; // ms; longer gaps are hidden tabs

/**
 * Which of the screen's refreshes to draw: every one, every second one and so on, never a mix, leaving out as many as
 * still give 60 frames a second. 60, 120 and 240 Hz screens get 60; 75, 90 and 100 Hz ones keep every refresh, 144 Hz
 * gets 72 and 165 Hz 82.5. No gap meant here is long enough to look late to render/quality.ts.
 */
export class FramePacer {
  private readonly gaps: number[] = [];
  private seen = -Infinity;
  private drawn = -Infinity;

  /** Call it at every refresh, with its time in milliseconds. True when this one is to be drawn. */
  due(now: number, capped: boolean): boolean {
    const gap = now - this.seen;
    this.seen = now;
    if (gap > 0 && gap < PAUSE) {
      this.gaps.push(gap);
      if (this.gaps.length > SAMPLES) this.gaps.shift();
    }
    let every = 1, period = 0;
    if (capped && this.gaps.length >= ENOUGH) {
      // The mean of the gaps near the shorter ones. A drawn frame can hold the next refresh back, and such long gaps
      // must not pass for a slower screen, or the pacing would change to and fro.
      const short = [...this.gaps].sort((a, b) => a - b)[this.gaps.length >> 2];
      const near = this.gaps.filter((one) => one > short * 0.65 && one < short * 1.35);
      period = near.reduce((sum, one) => sum + one, 0) / near.length;
      every = Math.max(1, Math.floor(1000 / period / LEAST + SHORT));
    }
    // Half a refresh of leeway for times that jitter.
    if (every > 1 && now - this.drawn < (every - 0.5) * period) return false;
    this.drawn = now;
    return true;
  }
}
