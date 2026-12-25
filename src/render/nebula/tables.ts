/**
 * The tables the nebula shader reads, as pictures of numbers: too large to be its own arrays, which may take only 8 KB.
 */
import { DataTexture, FloatType, RGBAFormat } from 'three/webgpu';
import { THREADS, type Thread } from '../../world/perseus';

/** Where and how thick. */
type End = readonly [number, number, number, number];

/** The pillars of form 'towers', each a run of pieces of two ends. Read off Hubble's picture; depths imagined. */
export const PILLAR_PIECES: readonly (readonly End[])[] = [
  // The left one and its side shoots.
  [
    [-0.075, 0.61, -0.28, 0.037], [-0.144, 0.631, -0.3, 0.057], [-0.144, 0.631, -0.3, 0.057], [-0.206, 0.525, -0.36, 0.054],
    [-0.206, 0.525, -0.36, 0.054], [-0.237, 0.35, -0.43, 0.05], [-0.237, 0.35, -0.43, 0.05], [-0.244, 0.2, -0.5, 0.065],
    [-0.244, 0.2, -0.5, 0.065], [-0.231, 0.05, -0.56, 0.081], [-0.231, 0.05, -0.56, 0.081], [-0.275, -0.1, -0.58, 0.125],
    [-0.275, -0.1, -0.58, 0.125], [-0.237, -0.3, -0.55, 0.169], [-0.144, 0.163, -0.45, 0.028], [-0.175, 0.075, -0.52, 0.056],
    [-0.338, 0.0, -0.52, 0.069], [-0.3, -0.225, -0.55, 0.102],
  ],
  // The middle one.
  [
    [0.181, 0.427, 0.08, 0.031], [0.16, 0.35, 0.14, 0.057], [0.16, 0.35, 0.14, 0.057], [0.115, 0.2, 0.2, 0.057],
    [0.115, 0.2, 0.2, 0.057], [0.087, 0.05, 0.26, 0.067], [0.087, 0.05, 0.26, 0.067], [0.044, -0.125, 0.3, 0.085],
    [0.044, -0.125, 0.3, 0.085], [0.025, -0.3, 0.3, 0.146],
  ],
  // The right one and the bridge to it.
  [
    [0.323, 0.185, 0.52, 0.043], [0.302, 0.087, 0.56, 0.033], [0.302, 0.087, 0.56, 0.033], [0.338, -0.037, 0.58, 0.044],
    [0.338, -0.037, 0.58, 0.044], [0.356, -0.069, 0.58, 0.028], [0.338, -0.037, 0.58, 0.024], [0.263, -0.1, 0.6, 0.028],
    [0.263, -0.1, 0.6, 0.028], [0.194, -0.175, 0.6, 0.054], [0.194, -0.175, 0.6, 0.054], [0.15, -0.3, 0.55, 0.113],
    [0.15, -0.3, 0.55, 0.113], [0.1, -0.4, 0.45, 0.158], [0.152, 0.065, 0.3, 0.012], [0.225, 0.06, 0.45, 0.014],
    [0.225, 0.06, 0.45, 0.014], [0.307, 0.087, 0.55, 0.019],
  ],
  // Their feet.
  [
    [-0.315, -0.394, 0.12, 0.027], [-0.263, -0.487, 0.1, 0.062], [-0.263, -0.487, 0.1, 0.062], [-0.175, -0.563, 0.0, 0.124],
    [-0.125, -0.588, -0.2, 0.169], [0.025, -0.588, 0.05, 0.191], [0.025, -0.588, 0.05, 0.191], [0.2, -0.6, 0.3, 0.146],
    [0.2, -0.6, 0.3, 0.146], [0.313, -0.487, 0.34, 0.045], [-0.237, -0.35, -0.52, 0.158], [-0.188, -0.575, -0.28, 0.169],
    [0.025, -0.3, 0.28, 0.135], [0.025, -0.575, 0.05, 0.18], [-0.075, -0.675, -0.05, 0.225], [-0.075, -0.875, 0.0, 0.27],
  ],
];

/** The rows of the third table. pillarEnds: in x, the end after a pillar's last. */
export const BALLS = { threads: 0, pillars: 1, pillarEnds: 2 } as const;

/** A ball that holds all of these: their middle, and how far the furthest reaches from it. */
function ballOf(points: readonly (readonly number[])[], reach: (point: readonly number[]) => number): number[] {
  const middle = [0, 1, 2].map((i) => points.reduce((sum, point) => sum + point[i], 0) / points.length);
  return [...middle, Math.max(...points.map((point) => Math.hypot(point[0] - middle[0], point[1] - middle[1], point[2] - middle[2]) + reach(point)))];
}

function table(rows: readonly (readonly (readonly number[])[])[]): DataTexture {
  const width = Math.max(...rows.map((row) => row.length)), data = new Float32Array(width * rows.length * 4);
  rows.forEach((row, y) => row.forEach((value, x) => data.set(value, (y * width + x) * 4)));
  const texture = new DataTexture(data, width, rows.length, RGBAFormat, FloatType);
  texture.needsUpdate = true;
  return texture;
}

/** ends: the pillars' ends in one row. knots: a row for each thread. balls: round each thread and each pillar (BALLS). */
export function nebulaTables() {
  let end = 0;
  return {
    ends: table([PILLAR_PIECES.flat()]),
    knots: table(THREADS),
    balls: table([
      THREADS.map((thread: Thread) => ballOf(thread, () => 0)),
      PILLAR_PIECES.map((pillar) => ballOf(pillar, (point) => point[3])),
      PILLAR_PIECES.map((pillar) => [(end += pillar.length), 0, 0, 0]),
    ]),
  };
}
