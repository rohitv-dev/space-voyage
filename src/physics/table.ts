/**
 * CPU twin of the GPU light-bending table, used by tests and to check the GPU's result.
 * Left half of each row: escaping paths. Right half: captured paths.
 *   phi:   angle from infinity to u. Row coordinate y: scatter 1 - sqrt(1 - u/apsis), capture u.
 *   end:   final angle of the path (same for the whole column).
 *   u:     u at angle y * end.
 */
import {
  angleFromInfinity, closestApproach, finalAngle, pathFromTable, tableFromPath,
  type Path, type PathKind,
} from './schwarzschild';

export const TABLE_WIDTH = 512;
export const TABLE_HEIGHT = 512;
/** Smallest w stored. At exactly 0 the path degenerates. */
export const TABLE_MIN_W = 1e-5;
const HALF = TABLE_WIDTH / 2;

export interface LightTable { readonly phi: Float32Array; readonly end: Float32Array; readonly u: Float32Array }

export function columnPath(x: number): Path {
  const kind: PathKind = x < HALF ? 'scatter' : 'capture';
  return pathFromTable(kind, Math.max(TABLE_MIN_W, (x % HALF) / (HALF - 1)));
}

/** u after travelling phi from infinity, by direct integration of the path equation. */
export function radiusAtAngle(path: Path, phi: number, steps = 512): number {
  const e = Math.sqrt((4 / 27) * (path.kind === 'scatter' ? 1 - path.epsilon : 1 / (1 - path.epsilon)));
  // Escaping paths start at closest approach, where they are symmetric and stable to integrate.
  let u = path.kind === 'scatter' ? closestApproach(path.epsilon) : 0;
  let v = path.kind === 'scatter' ? 0 : e;
  const h = (path.kind === 'scatter' ? finalAngle(path) - phi : phi) / steps;
  const force = (x: number) => 1.5 * x * x - x;
  for (let i = 0; i < steps; i++) {
    const a1 = force(u), b1 = v;
    const a2 = force(u + 0.5 * h * b1), b2 = v + 0.5 * h * a1;
    const a3 = force(u + 0.5 * h * b2), b3 = v + 0.5 * h * a2;
    const a4 = force(u + h * b3), b4 = v + h * a3;
    u += (h / 6) * (b1 + 2 * b2 + 2 * b3 + b4);
    v += (h / 6) * (a1 + 2 * a2 + 2 * a3 + a4);
  }
  return u;
}

export function buildTable(steps = 64): LightTable {
  const size = TABLE_WIDTH * TABLE_HEIGHT;
  const table: LightTable = { phi: new Float32Array(size), end: new Float32Array(size), u: new Float32Array(size) };
  for (let x = 0; x < TABLE_WIDTH; x++) {
    const path = columnPath(x);
    const end = finalAngle(path);
    const top = path.kind === 'scatter' ? closestApproach(path.epsilon) : 1;
    for (let y = 0; y < TABLE_HEIGHT; y++) {
      const t = y / (TABLE_HEIGHT - 1);
      const i = y * TABLE_WIDTH + x;
      const u = path.kind === 'scatter' ? top * (1 - (1 - t) ** 2) : t;
      table.phi[i] = angleFromInfinity(path, u, steps);
      table.end[i] = end;
      table.u[i] = radiusAtAngle(path, t * end, steps);
    }
  }
  return table;
}

function sample(values: Float32Array, path: Path, t: number): number {
  const x = tableFromPath(path) * (HALF - 1) + (path.kind === 'scatter' ? 0 : HALF);
  const y = Math.min(Math.max(t, 0), 1) * (TABLE_HEIGHT - 1);
  const edge = path.kind === 'scatter' ? HALF - 1 : TABLE_WIDTH - 1;
  const x0 = Math.min(Math.floor(x), edge - 1), y0 = Math.min(Math.floor(y), TABLE_HEIGHT - 2);
  const at = (i: number, j: number) => values[(y0 + j) * TABLE_WIDTH + x0 + i];
  const fx = x - x0, fy = y - y0;
  return (at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy;
}

export function lookupAngle(table: LightTable, path: Path, u: number): number {
  const t = path.kind === 'scatter' ? 1 - Math.sqrt(Math.max(0, 1 - u / closestApproach(path.epsilon))) : u;
  return sample(table.phi, path, t);
}
export const lookupEnd = (table: LightTable, path: Path): number => sample(table.end, path, 0);
export const lookupRadius = (table: LightTable, path: Path, phi: number): number =>
  sample(table.u, path, phi / lookupEnd(table, path));
