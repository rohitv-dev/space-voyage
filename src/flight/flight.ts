import { horizonRadiusMetres } from '../physics/orbits';
import type { View } from '../render/view';
import { displacement, move, rebase, type Position } from '../space/frames';
import { add, cross, length, normalize, scale, type Vec3 } from '../space/vec3';
import type { BlackHole, Place } from '../world/types';

/** What the player asks for this frame. Movement is -1..1 per axis, turning is in radians. */
export interface FlightInput {
  readonly move: Vec3; // right, up, forward
  readonly turn: Vec3; // yaw right, pitch up, roll clockwise
  readonly boost: boolean;
}

export interface Flight {
  readonly position: Position;
  readonly velocity: Vec3; // horizon radii per second
  /** Smoothed throttle. Speed is this times the distance, so braking always keeps up with the approach. */
  readonly drive: Vec3;
  readonly right: Vec3;
  readonly up: Vec3;
  readonly forward: Vec3;
  readonly fov: number;
}

export type Hole = Place & { readonly blackHole: BlackHole };

/** The camera is gently held outside this distance, in horizon radii. */
export const CLOSEST = 1.6;
export const SPEED = 0.45; // share of the remaining distance covered per second
const BOOST = 3;
const RESPONSE = 0.35; // seconds for the throttle to follow the keys

export function startFlight(view: View, hole: Hole): Flight {
  const { position, right, up, forward, fov } = view;
  const metres = scale(position, horizonRadiusMetres(hole.blackHole.solarMasses));
  return { position: rebase(move(hole.position, metres)), velocity: [0, 0, 0], drive: [0, 0, 0], right, up, forward, fov };
}

export function flightView(flight: Flight, hole: Hole): View {
  const { right, up, forward, fov } = flight;
  const radius = horizonRadiusMetres(hole.blackHole.solarMasses);
  return { position: scale(displacement(hole.position, flight.position), 1 / radius), right, up, forward, fov };
}

export const spin = (a: Vec3, b: Vec3, angle: number): [Vec3, Vec3] => [
  add(scale(a, Math.cos(angle)), scale(b, Math.sin(angle))),
  add(scale(b, Math.cos(angle)), scale(a, -Math.sin(angle))),
];

export function stepFlight(flight: Flight, input: FlightInput, seconds: number, hole: Hole): Flight {
  let { right, up, forward } = flight;
  [forward, right] = spin(forward, right, input.turn[0]);
  [forward, up] = spin(forward, up, input.turn[1]);
  [up, right] = spin(up, right, input.turn[2]);
  // Remove the tiny errors that build up over many turns.
  forward = normalize(forward);
  right = normalize(cross(forward, up));
  up = cross(right, forward);

  const radius = horizonRadiusMetres(hole.blackHole.solarMasses);
  const here = scale(displacement(hole.position, flight.position), 1 / radius);
  const distance = length(here);
  const wanted = add(add(scale(right, input.move[0]), scale(up, input.move[1])), scale(forward, input.move[2]));
  const target = scale(wanted, (input.boost ? BOOST : 1) / Math.max(1, length(wanted)));
  const blend = 1 - Math.exp(-seconds / RESPONSE);
  const drive = add(scale(flight.drive, 1 - blend), scale(target, blend));
  const velocity = scale(drive, SPEED * Math.max(distance - CLOSEST, 0.15));

  let position = move(flight.position, scale(velocity, seconds * radius));
  const next = scale(displacement(hole.position, position), 1 / radius);
  // Slide around the limit rather than stopping dead.
  if (length(next) < CLOSEST) position = move(hole.position, scale(next, (radius * CLOSEST) / length(next)));
  return { ...flight, position: rebase(position), velocity, drive, right, up, forward };
}
