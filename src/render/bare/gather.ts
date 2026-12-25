/** The stars around a bare hole or neutron star, as StarField takes them (HomeStars). */
import type { Vec3 } from '../../space/vec3';
import { GLOW } from '../../world/brightness';
import { STRIDE, type ObjectStream } from '../../world/cells';
import type { Visited } from '../Layer';

/** A gathered star that is also drawn exactly, as far as its visit has taken over. */
export interface Taken {
  readonly visit: Visited;
  /** Which of the gathered it is. */
  readonly index: number;
  readonly luminosity: number;
}

/**
 * Writes every star of the streams into data: light-years from at, luminosity, heat and how far it is seen. at: from
 * the centre that the streams are measured from. exact: the visited stars.
 */
export function gatherStars(streams: readonly ObjectStream[], [x, y, z]: Vec3, exact: readonly Visited[], data: Float32Array) {
  let count = 0;
  const taken: Taken[] = [];
  for (const stream of streams) {
    const visits = new Map(exact.map((visit) => [stream.objectAt(visit.found.id), visit]));
    stream.find([x, y, z], false, (dx, dy, dz, _distance, values, start) => {
      const visit = visits.get(start / STRIDE);
      if (visit) taken.push({ visit, index: count, luminosity: values[start + 3] });
      // By index, as a cluster has tens of thousands, gathered in one frame.
      const into = 8 * count++;
      data[into] = dx; data[into + 1] = dy; data[into + 2] = dz;
      data[into + 3] = values[start + 3]; data[into + 4] = values[start + 4]; data[into + 5] = stream.reachAt(start);
      return Infinity; // none is the one looked for
    });
  }
  return { count, taken };
}

/** Dims what is drawn exactly elsewhere, by its share, and reports each number that changed. */
export function fadeTaken(data: Float32Array, taken: readonly Taken[], changed: (index: number) => void): void {
  for (const { visit, index, luminosity } of taken) {
    // A point's light goes by the luminosity to this power, so just the share that the exact one has is taken away.
    const left = Math.fround(luminosity * (1 - visit.share) ** (1 / GLOW.power)), at = 8 * index + 3;
    if (data[at] === left) continue;
    data[at] = left;
    changed(at);
  }
}
