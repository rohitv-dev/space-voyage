import { displacement, type Position } from '../../space/frames';
import { smooth } from '../../space/smooth';
import { length } from '../../space/vec3';
import type { Nebulous } from '../../world/types';

/** Pixels of its size between which a nebula fades in. Smaller, and it rests. */
const SHOWS = [2, 10] as const;

/** How far the nebula shows from here, 0..1. pixel: the angle one covers, in radians. */
export function nebulaShare({ position, radius }: Nebulous, at: Position, pixel: number): number {
  return smooth(...SHOWS, radius / Math.max(length(displacement(position, at)), 1) / pixel);
}
