/**
 * The time that shaders animate by. While held it stands still, and it goes on from where it stood, so that nothing
 * that moves jumps afterwards.
 */
export class Still {
  held = false;
  private behind = 0;
  private shown = 0;

  /** now: the real time in seconds. Call it for every frame drawn, also while held. */
  seconds(now: number): number {
    if (this.held) this.behind = now - this.shown;
    else this.shown = now - this.behind;
    return this.shown;
  }
}
