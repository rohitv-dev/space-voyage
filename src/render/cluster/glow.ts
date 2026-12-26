import { smooth } from '../../space/smooth';
import type { ClusterShape } from '../../world/cluster';

/** A glow narrower than this many pixels would twinkle as the view turns. */
const NARROWEST = 1.5;

/** How far the eye closes among a cluster's stars, so that the galaxy behind them does not glare. */
const SHADED = 0.6;

/** 1 far from the middle, 0 among its stars. */
const outside = (halfLight: number, distance: number): number => smooth(halfLight, 5 * halfLight, distance);

/** The share of the adapted exposure that is left at so many light-years off the middle. */
export const shadeOf = ({ halfLight }: ClusterShape, distance: number): number => SHADED + (1 - SHADED) * outside(halfLight, distance);

/** The share of its light the glow keeps among the stars, where it would veil the whole sky: they are the light there. */
const AMONG = 0.2;

/**
 * How the glow shows from so many light-years off its middle: the size of its ball in light-years, and its brightness
 * through the middle. pixelAngle: radians to a pixel. Widened when tiny, its light in all stays the same.
 */
export function glowOf({ halfLight, glow }: ClusterShape, distance: number, pixelAngle: number): { size: number; light: number } {
  const size = Math.max(halfLight, NARROWEST * pixelAngle * distance);
  const exposure = 1 + (glow.afar - 1) * smooth(...glow.from, distance);
  const veil = AMONG + (1 - AMONG) * outside(halfLight, distance);
  return { size, light: glow.light * exposure * veil * (halfLight / size) ** 2 };
}

/** The brightness of the central glow through its middle, from so many light-years off. */
export const centreGlowOf = ({ centreGlow: { light, from, at } }: ClusterShape, distance: number): number =>
  light * (1 - smooth(...from, distance)) * smooth(...at, distance);
