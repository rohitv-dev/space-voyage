import { dot, sub, type Vec3 } from '../space/vec3';
import type { Aim } from './view';

/** A ball, in the coordinates of a volume's eye, outside which its rays see nothing. */
export interface Ball {
  readonly at: Vec3;
  readonly radius: number;
}

/** Pixels of the picture, from x0, y0 up to but not x1, y1. */
export type Rect = readonly [x0: number, y0: number, x1: number, y1: number];

/** Pixels kept round a ball's picture, for what is drawn a few pixels wide and for reads of neighbours. */
export const MARGIN = 32;
/** The size of a compute group. A rectangle is made of whole ones, so that nothing outside it is written. */
const GROUP = 8;
/** Frames for which a rectangle is still worked on: what was seen there fades out of the past, and leaves it empty. */
export const KEPT_FRAMES = 90;

/**
 * The tangents between which a ball shows, along one of the screen's axes, or nothing if it is all behind. side, ahead:
 * its middle along that axis and along the view.
 */
function span(side: number, ahead: number, radius: number): [number, number] | undefined {
  const apart = Math.hypot(side, ahead);
  if (apart <= radius) return [-Infinity, Infinity];
  const middle = Math.atan2(side, ahead), half = Math.asin(radius / apart), quarter = Math.PI / 2;
  const low = Math.max(middle - half, -quarter), high = Math.min(middle + half, quarter);
  if (low >= high) return undefined;
  return [low > -quarter ? Math.tan(low) : -Infinity, high < quarter ? Math.tan(high) : Infinity];
}

const union = (a: Rect | undefined, b: Rect | undefined): Rect | undefined => (
  a && b ? [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] : a ?? b
);

/** The whole picture, in whole groups. */
export const wholeRect = (width: number, height: number): Rect => [0, 0, Math.ceil(width / GROUP) * GROUP, Math.ceil(height / GROUP) * GROUP];

/**
 * The part of the picture that balls can show in, with the margin, or nothing. view: as cameraRay has it, along the
 * balls' axes. scale: the tangents of half the field of view.
 */
export function screenRect(balls: readonly Ball[], eye: Vec3, view: Pick<Aim, 'right' | 'up' | 'forward'>, scale: readonly [number, number], width: number, height: number): Rect | undefined {
  let all: Rect | undefined;
  const [, , most, deepest] = wholeRect(width, height);
  for (const { at, radius } of balls) {
    const way = sub(at, eye), ahead = dot(way, view.forward);
    const across = span(dot(way, view.right), ahead, radius), along = span(dot(way, view.up), ahead, radius);
    if (!across || !along) continue;
    const pixel = (tangent: number, half: number, size: number) => (tangent / half + 1) * 0.5 * size;
    const x0 = pixel(across[0], scale[0], width) - MARGIN, x1 = pixel(across[1], scale[0], width) + MARGIN;
    const y0 = pixel(-along[1], scale[1], height) - MARGIN, y1 = pixel(-along[0], scale[1], height) + MARGIN;
    if (x1 <= 0 || y1 <= 0 || x0 >= width || y0 >= height) continue;
    const down = (v: number) => Math.floor(Math.max(v, 0) / GROUP) * GROUP;
    const up = (v: number, end: number) => Math.min(Math.ceil(Math.min(v, end) / GROUP) * GROUP, end);
    all = union(all, [down(x0), down(y0), up(x1, most), up(y1, deepest)]);
  }
  return all;
}

/** The rectangle to work on: this frame's, joined with those of at least KEPT_FRAMES before. */
export class KeptRect {
  private recent?: Rect;
  private earlier?: Rect;
  private age = 0;

  /** After a reset, nothing of before is left. */
  clear(): void {
    this.recent = this.earlier = undefined;
    this.age = 0;
  }

  add(rect: Rect | undefined): Rect | undefined {
    if (this.age++ === KEPT_FRAMES) {
      this.earlier = this.recent;
      this.recent = undefined;
      this.age = 1;
    }
    this.recent = union(this.recent, rect);
    return union(this.earlier, this.recent);
  }
}
