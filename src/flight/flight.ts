import type { View } from '../render/view';
import { displacement, move, rebase, type Position } from '../space/frames';
import { add, cross, length, normalize, scale, type Vec3 } from '../space/vec3';
import type { Place } from '../world/types';

/** What the player asks for this frame. Movement is -1..1 per axis, turning is in radians. */
export interface FlightInput {
  readonly move: Vec3; // right, up, forward
  readonly turn: Vec3; // yaw right, pitch up, roll clockwise
  readonly boost: boolean;
}

export interface Flight {
  readonly position: Position;
  readonly velocity: Vec3; // metres per second
  /** Smoothed throttle. Speed is this times the distance, so braking always keeps up with the approach. */
  readonly drive: Vec3;
  readonly right: Vec3;
  readonly up: Vec3;
  readonly forward: Vec3;
  readonly fov: number;
}

export const SPEED = 0.45; // share of the remaining distance covered per second
const BOOST = 3;
const RESPONSE = 0.35; // seconds for the throttle to follow the keys

/** near is the place the view is measured from. */
export function startFlight(view: View, near: Place): Flight {
  const { position, right, up, forward, fov } = view;
  const metres = scale(position, near.radius);
  return { position: rebase(move(near.position, metres)), velocity: [0, 0, 0], drive: [0, 0, 0], right, up, forward, fov };
}

/** The camera as seen from a place, in that place's radii. */
export function flightView(flight: Flight, near: Place): View {
  const { right, up, forward, fov } = flight;
  return { position: scale(displacement(near.position, flight.position), 1 / near.radius), right, up, forward, fov };
}

export const spin = (a: Vec3, b: Vec3, angle: number): [Vec3, Vec3] => [
  add(scale(a, Math.cos(angle)), scale(b, Math.sin(angle))),
  add(scale(b, Math.cos(angle)), scale(a, -Math.sin(angle))),
];

/** One step of free flight. near is the closest place: it sets the pace, so the camera slows down as it arrives. */
export function stepFlight(flight: Flight, input: FlightInput, seconds: number, near: Place): Flight {
  let { right, up, forward } = flight;
  [forward, right] = spin(forward, right, input.turn[0]);
  [forward, up] = spin(forward, up, input.turn[1]);
  [up, right] = spin(up, right, input.turn[2]);
  // Remove the tiny errors that build up over many turns.
  forward = normalize(forward);
  right = normalize(cross(forward, up));
  up = cross(right, forward);

  const { radius, closest } = near;
  const here = scale(displacement(near.position, flight.position), 1 / radius);
  const distance = length(here);
  const wanted = add(add(scale(right, input.move[0]), scale(up, input.move[1])), scale(forward, input.move[2]));
  const target = scale(wanted, (input.boost ? BOOST : 1) / Math.max(1, length(wanted)));
  const blend = 1 - Math.exp(-seconds / RESPONSE);
  const drive = add(scale(flight.drive, 1 - blend), scale(target, blend));
  const velocity = scale(drive, SPEED * Math.max(distance - closest, 0.15) * radius);

  let position = move(flight.position, scale(velocity, seconds));
  const next = scale(displacement(near.position, position), 1 / radius);
  // Slide around the limit rather than stopping dead.
  if (length(next) < closest) position = move(near.position, scale(next, (radius * closest) / length(next)));
  return { ...flight, position: rebase(position), velocity, drive, right, up, forward };
}
