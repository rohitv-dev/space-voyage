/**
 * Clouds of gas and dust that are seen from outside and flown into. Data only: one shader (render/nebula) draws every
 * form. A form is a branch of its own there and a few numbers here.
 */
import { displacement, type Position } from '../space/frames';
import { LIGHT_YEAR } from '../space/units';
import { cross, dot, normalize, scale, sub, type Vec3 } from '../space/vec3';
import { sidesOf } from './directions';
import type { Tint } from './wind';
import type { Body } from './types';

/** In the order of their numbers in nebula.wgsl.ts: add at the end. */
export const NEBULA_FORMS = ['lobes', 'bicone', 'shells', 'cocoon', 'dustdisc', 'stream', 'towers', 'threads', 'blister', 'wings'] as const;
type Four = readonly [number, number, number, number];

export interface NebulaShape {
  readonly form: (typeof NEBULA_FORMS)[number];
  /** Light-years: the unit of every length below, and the place's radius. */
  readonly size: number;
  /** All of it lies within this many sizes of the middle. */
  readonly bound: number;
  /** What the form makes of them is told where each nebula is set out. */
  readonly numbers: readonly [Four, Four, Four, Four];
  /** Linear light. */
  readonly tints: readonly [Tint, Tint, Tint, Tint, Tint];
  /**
   * Glows worked out along the whole ray, not hidden by the dust: a soft one round the middle in the last tint (radius,
   * light through the middle), and the white shine of what is in the middle (core, shine; 0 for none).
   */
  readonly halo: { readonly radius: number; readonly light: number; readonly core: number; readonly shine: number };
  readonly seed: number;
  /** The radius of a star at x = 1 that the gas lies round, in sizes: what is in front of it is seen (form 'stream'). */
  readonly solid?: number;
  /** As a point from far off: its colour and, as a star's, its brightness and reach (Body.glow). */
  readonly far: NonNullable<Body['glow']> & { readonly colour: Tint };
}

/** A shape set in space. axes: y is its axis of symmetry. */
export interface Nebula extends NebulaShape {
  readonly axes: readonly [Vec3, Vec3, Vec3];
  /** It goes round its axis with this, its x axis always towards it: gas that follows a planet. */
  readonly turnsTo?: Position;
}

/** Its axes now. at: the nebula's middle. */
export function nebulaAxes({ axes, turnsTo }: Nebula, at: Position): readonly [Vec3, Vec3, Vec3] {
  if (!turnsTo) return axes;
  const y = axes[1], way = displacement(at, turnsTo), x = normalize(sub(way, scale(y, dot(way, y))));
  return [x, y, cross(x, y)];
}

export function setNebula(shape: NebulaShape, axis: Vec3): Nebula {
  const x = sidesOf(axis)[0];
  return { ...shape, axes: [x, axis, cross(x, axis)] };
}

/** Its radius as a place, in metres. */
export const nebulaRadius = ({ size }: NebulaShape): number => size * LIGHT_YEAR;
