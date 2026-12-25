/** The pace of free flight that the player has chosen. */
const STEPS: readonly (readonly [number, string])[] = [[0.1, 'Slowest'], [0.2, 'Very slow'], [0.45, 'Slow'], [1, 'Normal'], [1.7, 'Fast'], [3, 'Fastest']];
const NOTCH = 100; // pixels of the wheel to a step
const PIXELS = [1, 34, NOTCH]; // by deltaMode: pixels, lines, pages

export class Speed {
  private at = 3;
  private turned = 0;

  get pace(): number { return STEPS[this.at][0]; }
  get name(): string { return STEPS[this.at][1]; }
  get slowest(): boolean { return this.at === 0; }
  get fastest(): boolean { return this.at === STEPS.length - 1; }

  step(by: number): void { this.at = Math.min(STEPS.length - 1, Math.max(0, this.at + by)); }

  /** The wheel turned. Up is faster, and one event makes one step at most. */
  wheel(deltaY: number, deltaMode: number): void {
    if (deltaY * this.turned < 0) this.turned = 0; // turned back
    this.turned += deltaY * PIXELS[deltaMode];
    if (Math.abs(this.turned) < NOTCH) return;
    this.step(-Math.sign(this.turned));
    this.turned %= NOTCH;
  }
}
