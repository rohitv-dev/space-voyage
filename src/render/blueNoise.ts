import { DataTexture, FloatType, RedFormat } from 'three/webgpu';
import { seededRandom } from '../world/random';

/** Width and height of the tile, which repeats seamlessly. */
export const BLUE_SIZE = 64;
const COUNT = BLUE_SIZE * BLUE_SIZE;
/** Width of the Gaussian that says how crowded a spot is, in pixels, and how far it is followed. */
const SIGMA = 1.7, REACH = 9;

/**
 * Values in 0..1, each used once, such that pixels close together differ a lot. Unlike a formula such as interleaved
 * gradient noise, the error they leave has no direction, so it does not show as lines. Built by void-and-cluster.
 */
export function blueNoise(seed = 1): Float32Array<ArrayBuffer> {
  const random = seededRandom(seed);
  const span = 2 * REACH + 1;
  const kernel = Float64Array.from({ length: span * span }, (_, i) => {
    const x = (i % span) - REACH, y = Math.floor(i / span) - REACH;
    return Math.exp(-(x * x + y * y) / (2 * SIGMA * SIGMA));
  });
  const taken = new Uint8Array(COUNT), crowd = new Float64Array(COUNT);

  /** Takes or frees a spot, and tells its surroundings, across the edges too. */
  const set = (at: number, on: 0 | 1) => {
    taken[at] = on;
    const sign = on ? 1 : -1, column = at % BLUE_SIZE, row = (at - column) / BLUE_SIZE;
    for (let y = 0, k = 0; y < span; y++) {
      const start = ((row + y - REACH + BLUE_SIZE) % BLUE_SIZE) * BLUE_SIZE;
      for (let x = 0; x < span; x++, k++) crowd[start + ((column + x - REACH + BLUE_SIZE) % BLUE_SIZE)] += sign * kernel[k];
    }
  };
  /** The most crowded of the taken spots (on = 1), or the emptiest of the free ones (on = 0). */
  const find = (on: 0 | 1) => {
    const sign = on ? 1 : -1;
    let best = -1, most = -Infinity;
    for (let i = 0; i < COUNT; i++) if (taken[i] === on && sign * crowd[i] > most) { most = sign * crowd[i]; best = i; }
    return best;
  };

  // A tenth of the spots at random, then moved from crowds into gaps until they are spread evenly.
  const first = Math.floor(COUNT / 10);
  for (let placed = 0; placed < first;) {
    const at = Math.floor(random() * COUNT);
    if (!taken[at]) { set(at, 1); placed++; }
  }
  for (let moves = 0; moves < COUNT; moves++) {
    const from = find(1);
    set(from, 0);
    const to = find(0);
    set(to, 1);
    if (to === from) break;
  }

  const ranks = new Float32Array(COUNT), evenTaken = taken.slice(), evenCrowd = crowd.slice();
  const give = (at: number, rank: number) => { ranks[at] = (rank + 0.5) / COUNT; };
  // The first ranks: take the spots away again, the most crowded one first.
  for (let rank = first - 1; rank >= 0; rank--) {
    const at = find(1);
    set(at, 0);
    give(at, rank);
  }
  // All later ranks fill the emptiest gap. Past half, this is also the tightest cluster of free spots.
  taken.set(evenTaken);
  crowd.set(evenCrowd);
  for (let rank = first; rank < COUNT; rank++) {
    const at = find(0);
    set(at, 1);
    give(at, rank);
  }
  return ranks;
}

let tile: DataTexture | undefined;

/**
 * The tile as a texture, to be read with textureLoad. Full floats, as half floats would merge neighbouring ranks. Built
 * once, as that takes a while, and shared by all who ask.
 */
export function blueNoiseTexture(): DataTexture {
  if (!tile) {
    tile = new DataTexture(blueNoise(), BLUE_SIZE, BLUE_SIZE, RedFormat, FloatType);
    tile.needsUpdate = true;
  }
  return tile;
}
