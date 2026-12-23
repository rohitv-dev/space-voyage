/**
 * Light paths around a non-rotating black hole.
 *
 * Units: horizon radius = 1, speed of light = 1. u = 1/r. b is the impact parameter.
 * Every path lies in a plane and obeys (du/dphi)^2 = 1/b^2 - u^2 + u^3.
 * phi is measured along the path from infinity.
 *
 * This is the exact reference. render/blackhole/tables.wgsl.ts evaluates the same integrals on
 * the GPU. Method after E. Bruneton, "Real-time High-Quality Rendering of Non-Rotating Black Holes" (2020).
 */

/** Paths with a smaller impact parameter fall in. */
export const CRITICAL_IMPACT = (3 * Math.sqrt(3)) / 2;
const CRITICAL_E2 = 4 / 27;

/** How close to critical the tables resolve. Table coordinate w runs from 0 (far from critical) to 1. */
export const TABLE_LOG_RANGE = 12.5;

export type PathKind = 'scatter' | 'capture';

/** A path, described so that nearly critical ones lose no precision. */
export interface Path {
  readonly kind: PathKind;
  /** Distance from critical: 0 at critical, 1 for an infinitely distant (or perfectly radial) ray. */
  readonly epsilon: number;
}

export function pathFromImpact(b: number): Path {
  const ratio = (b / CRITICAL_IMPACT) ** 2;
  return ratio > 1 ? { kind: 'scatter', epsilon: 1 - 1 / ratio } : { kind: 'capture', epsilon: 1 - ratio };
}

export function pathFromTable(kind: PathKind, w: number): Path {
  return { kind, epsilon: Math.exp(-TABLE_LOG_RANGE * w * w) };
}

export function tableFromPath(path: Path): number {
  return Math.min(1, Math.sqrt(-Math.log(path.epsilon) / TABLE_LOG_RANGE));
}

/** u at closest approach, for a path that escapes. */
export function closestApproach(epsilon: number): number {
  const beta = (2 / 3) * Math.asin(Math.sqrt(epsilon));
  return 2 / 3 - ((2 / 3) * Math.sin(beta / 2) ** 2 + Math.sin(beta) / Math.sqrt(3));
}

/**
 * sqrt(1 - u / apsis) for someone at u looking at angle delta from "straight out", on an escaping path.
 * Computed from the view angle, it stays exact when looking side-on, where u and apsis nearly cancel.
 */
export function distanceFromApsis(u: number, delta: number, apsis: number): number {
  const q = apsis * (1 - apsis) + (1 - apsis) * u - u * u;
  return Math.sqrt((u * u * (1 - u)) / (Math.tan(delta) ** 2 * q * apsis));
}

function integrate(f: (t: number) => number, from: number, to: number, steps: number): number {
  const h = (to - from) / steps;
  let sum = f(from) + f(to);
  for (let i = 1; i < steps; i++) sum += f(from + i * h) * (i % 2 ? 4 : 2);
  return (sum * h) / 3;
}

/** Angle travelled from infinity (inbound) until the path reaches u. */
export function angleFromInfinity(path: Path, u: number, steps = 512): number {
  if (path.kind === 'scatter') {
    const apsis = closestApproach(path.epsilon);
    const a = 2 - 3 * apsis;
    const c = 3 * apsis - 1;
    const k = Math.sqrt(a / Math.max(c, 0.1));
    const s = Math.sqrt(Math.max(0, 1 - u / apsis));
    return integrate((t) => {
      const x = k * Math.sinh(t);
      return (2 * k * Math.cosh(t)) / Math.sqrt(a + c * x * x - apsis * x ** 4);
    }, Math.asinh(s / k), Math.asinh(1 / k), steps);
  }
  const excess = CRITICAL_E2 * (path.epsilon / (1 - path.epsilon));
  const k = Math.sqrt(excess);
  return integrate((t) => {
    const x = k * Math.sinh(t);
    return (k * Math.cosh(t)) / Math.sqrt(excess + x * x * (x + 1));
  }, Math.asinh(-2 / 3 / k), Math.asinh((u - 2 / 3) / k), steps);
}

/** Angle at which a path ends: at closest approach if it escapes, at the horizon if it falls in. */
export function finalAngle(path: Path): number {
  return angleFromInfinity(path, path.kind === 'scatter' ? closestApproach(path.epsilon) : 1);
}

/** Total bending of a ray that comes from infinity and escapes. */
export function deflection(b: number): number {
  const path = pathFromImpact(b);
  if (path.kind === 'capture') return Infinity;
  return 2 * finalAngle(path) - Math.PI;
}

/** Impact parameter of a ray leaving a still observer at radius r, at angle delta from "straight out". */
export function impactFromView(r: number, delta: number): number {
  return (r * Math.sin(delta)) / Math.sqrt(1 - 1 / r);
}
