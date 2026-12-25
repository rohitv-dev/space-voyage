/**
 * Light bent by a ball with a surface, such as a neutron star, seen from outside it.
 *
 * Units as schwarzschild.ts: horizon radius = 1. Valid for a radius above 1.5, the photon sphere, outside which no light
 * circles: every ray that meets the ball does so on its way in. Every neutron star is above it.
 */
import { angleFromInfinity, impactFromView, pathFromImpact } from './schwarzschild';

/** Rounding may put a line of sight that just touches the edge a hair outside it. */
const ROUNDING = 1e-12;

/** How much wider the ball looks from far away than it is. */
export const ballWidening = (radius: number): number => 1 / Math.sqrt(1 - 1 / radius);

/** The angle, in radians from its middle, at which an observer hovering at `distance` sees the ball's edge. */
export const ballRim = (radius: number, distance: number): number =>
  Math.asin(Math.min(1, (radius * ballWidening(radius)) / (distance * ballWidening(distance))));

/**
 * The angle round the ball, from the point right under the observer, at which a line of sight with this impact parameter
 * meets the surface; undefined if it misses. It passes pi when the line wraps behind the ball and round.
 */
export function surfaceAngleByImpact(radius: number, impact: number, distance = Infinity): number | undefined {
  if (impact > radius * ballWidening(radius) * (1 + ROUNDING)) return undefined;
  const path = pathFromImpact(impact);
  // Straight in, or so nearly that the path's integral has no room left: the angle grows as the impact parameter.
  if (path.kind === 'capture' && path.epsilon === 1) return impact * (1 / radius - 1 / distance);
  return angleFromInfinity(path, 1 / radius) - angleFromInfinity(path, 1 / distance);
}

/** The same for an observer hovering at `distance` who looks at angle `seen`, in radians, from the middle of the ball. */
export function surfaceAngle(radius: number, distance: number, seen: number): number | undefined {
  // Looking away, the line of sight only ever leaves.
  if (Math.abs(seen) >= Math.PI / 2) return undefined;
  return surfaceAngleByImpact(radius, impactFromView(distance, Math.abs(seen)), distance);
}

/** The share of the surface that is seen from far away. All of it, for a ball within about 1.76. */
export function seenShare(radius: number): number {
  const edge = surfaceAngleByImpact(radius, radius * ballWidening(radius))!;
  return (1 - Math.cos(Math.min(edge, Math.PI))) / 2;
}
