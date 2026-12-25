import { smooth } from '../../space/smooth';
import type { ClusterShape } from '../../world/cluster';

/** A glow narrower than this many pixels would twinkle as the view turns. */
const NARROWEST = 1.5;

/**
 * How the glow shows from so many light-years off its middle: the size of its ball in light-years, and its brightness
 * through the middle. pixelAngle: radians to a pixel. Widened when tiny, its light in all stays the same.
 */
export function glowOf({ halfLight, glow }: ClusterShape, distance: number, pixelAngle: number): { size: number; light: number } {
  const size = Math.max(halfLight, NARROWEST * pixelAngle * distance);
  const exposure = 1 + (glow.afar - 1) * smooth(...glow.from, distance);
  return { size, light: glow.light * exposure * (halfLight / size) ** 2 };
}

/** The brightness of the central glow through its middle, from so many light-years off. */
export const centreGlowOf = ({ centreGlow: { light, from, at } }: ClusterShape, distance: number): number =>
  light * (1 - smooth(...from, distance)) * smooth(...at, distance);
