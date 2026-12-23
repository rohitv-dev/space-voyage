import type { Position } from '../../space/frames';
import { MEGAPARSEC } from '../../space/units';
import { depthAt, type Survey } from '../../world/surveys';

/**
 * How the sky of imagined galaxies goes dark inside a known void, to be tuned by eye. Distant galaxies are drawn far
 * brighter than they are, and would otherwise hide that there is nothing here.
 */
export const VOID_SKY = {
  /** Share of their light that the walls of the void keep. */
  trace: 0.08,
  /** Distances, in radii of the void, between which what lies behind the walls fades to nothing. */
  behind: [1.2, 2],
  /** Seconds that going fully dark takes at least, however fast the camera moves. */
  seconds: 5.5,
} as const;

/** The darkness as it is shown: it follows the depth inside a void no faster than the eye should see. */
export class Hush {
  depth = 0;
  /** Radius of the void last entered, in megaparsecs. Never 0: the shader divides by it. */
  radius = 1;
  private begun = false;

  /** seconds: since the last frame, or negative after a jump, to follow at once, as it does the first time. */
  update(surveys: readonly Survey[], at: Position, seconds: number): void {
    const goal = depthAt(surveys, at);
    if (goal.radius) this.radius = goal.radius / MEGAPARSEC;
    const most = seconds < 0 || !this.begun ? 1 : seconds / VOID_SKY.seconds;
    this.begun = true;
    this.depth += Math.max(-most, Math.min(most, goal.depth - this.depth));
  }
}
