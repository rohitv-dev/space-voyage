import { displacement, type Position } from '../../space/frames';
import { LIGHT_YEAR } from '../../space/units';
import { length } from '../../space/vec3';
import { smooth } from '../../world/galaxyShape';
import type { Wind } from '../../world/wind';
import type { Place } from '../../world/types';

/** Pixels of its jet's length between which a pulsar's cloud fades in. From the Sun it is under one, and rests. */
const SHOWS = [2, 10] as const;

/** How far the cloud shows from here, 0..1. pixel: the angle one covers, in radians. */
export function windShare({ position, wind }: Place & { readonly wind: Wind }, at: Position, pixel: number): number {
  const apart = length(displacement(position, at)) / LIGHT_YEAR;
  return smooth(...SHOWS, wind.jet.length / Math.max(apart, 1e-9) / pixel);
}
