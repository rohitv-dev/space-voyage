/**
 * The field of a neutron star as lines to draw: a true dipole, r = L sin²θ, θ measured from the magnetic axis.
 * Physics and data only. In the star's own frame: its magnetic axis is y, and lengths are in its radii. The star turns
 * them (render/field). Every neutron star gets the same lines: which of them to show is chosen, not measured.
 */
import { displacement, type Position } from '../space/frames';
import { length, type Vec3 } from '../space/vec3';
import type { Place } from './types';

/** The closed loops: how far out each set reaches at its equator, how many, how bright, and where the first stands. */
export const LOOPS = [
  { reach: 1.7, count: 5, light: 1, from: 0.4 },
  { reach: 2.7, count: 6, light: 0.8, from: 0 },
  { reach: 4.1, count: 5, light: 0.55, from: 0.9 },
] as const;
/** The open lines from each pole: their L, how many besides the one along the axis, and where they have faded out. */
export const OPEN = { reach: 30, count: 6, to: 9, fade: 3, light: 0.7 } as const;
/** Points along every line: many, as bending draws a stretch behind the star out into a long arc. */
export const POINTS = 180;

/** In star radii from the middle, a star is offered its field, and the lines fade out, over these. */
export const SHOWN_WITHIN = 150, GONE_BEYOND = 300;

export interface FieldLine {
  readonly points: readonly Vec3[];
  /** Brightness at each point, 0..1. */
  readonly light: readonly number[];
}

const at = (r: number, theta: number, longitude: number): Vec3 =>
  [r * Math.sin(theta) * Math.cos(longitude), r * Math.cos(theta), r * Math.sin(theta) * Math.sin(longitude)];

export function fieldLines(): readonly FieldLine[] {
  const lines: FieldLine[] = [];
  const share = (i: number) => i / (POINTS - 1);
  for (const { reach, count, light, from } of LOOPS) {
    const start = Math.asin(Math.sqrt(1 / reach)); // where it leaves the surface
    for (let n = 0; n < count; n++) {
      const longitude = from + (2 * Math.PI * n) / count;
      lines.push({
        points: Array.from({ length: POINTS }, (_, i) => {
          const theta = start + (Math.PI - 2 * start) * share(i);
          return at(reach * Math.sin(theta) ** 2, theta, longitude);
        }),
        light: Array.from({ length: POINTS }, () => light),
      });
    }
  }
  const faded = (r: number) => {
    const t = Math.min(1, Math.max(0, (r - OPEN.fade) / (OPEN.to - OPEN.fade)));
    return OPEN.light * (1 - t * t * (3 - 2 * t));
  };
  const start = Math.asin(Math.sqrt(1 / OPEN.reach)), end = Math.asin(Math.sqrt(OPEN.to / OPEN.reach));
  for (const pole of [1, -1]) {
    // n = count is the line along the axis itself.
    for (let n = 0; n <= OPEN.count; n++) {
      const axial = n === OPEN.count, longitude = 0.2 + (2 * Math.PI * n) / OPEN.count;
      const points = Array.from({ length: POINTS }, (_, i): Vec3 => {
        if (axial) return [0, pole * (1 + (OPEN.to - 1) * share(i)), 0];
        const theta = start + (end - start) * share(i);
        const [x, y, z] = at(OPEN.reach * Math.sin(theta) ** 2, theta, longitude);
        return [x, pole * y, z];
      });
      lines.push({ points, light: points.map((point) => faded(length(point))) });
    }
  }
  return lines;
}

/** The nearest neutron star near enough to be offered its field, and how many of its radii off it is. */
export function neutronBeside(places: readonly Place[], from: Position): { place: Place; distance: number } | undefined {
  let best: { place: Place; distance: number } | undefined;
  for (const place of places) {
    if (!place.neutronStar) continue;
    const distance = length(displacement(place.position, from)) / place.radius;
    if (distance < (best?.distance ?? GONE_BEYOND)) best = { place, distance };
  }
  return best;
}
