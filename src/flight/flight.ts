import { from, type Pose, type View } from '../render/view';
import { displacement, move, rebase, type Position } from '../space/frames';
import { add, cross, length, normalize, scale, type Vec3 } from '../space/vec3';
import { room } from '../world/nearest';
import type { Place } from '../world/types';

/** What the player asks for this frame. Movement is -1..1 per axis, turning is in radians. */
export interface FlightInput {
  readonly move: Vec3; // right, up, forward
  readonly turn: Vec3; // yaw right, pitch up, roll clockwise
  readonly boost: boolean;
  /** How much of the usual speed the player wants, 1 if left out. Never more than boost gives. */
  readonly pace?: number;
}

export interface Flight extends Pose {
  readonly velocity: Vec3; // metres per second
  /** Smoothed throttle. Speed is this times the room around the camera, so braking always keeps up with the approach. */
  readonly drive: Vec3;
  /** How fast an automatic flight is turning, in radians per second. */
  readonly turning?: number;
  /** How far aside of its straight way an automatic flight is, going round something, in metres. */
  readonly detour?: Vec3;
  /** How fast that is changing, in metres per second: velocity is that of the straight way alone. */
  readonly swerve?: Vec3;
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
export function flightView({ position, right, up, forward, fov }: Pose, near: Place): View {
  return { position: from(near, position), right, up, forward, fov };
}

export const spin = (a: Vec3, b: Vec3, angle: number): [Vec3, Vec3] => [
  add(scale(a, Math.cos(angle)), scale(b, Math.sin(angle))),
  add(scale(b, Math.cos(angle)), scale(a, -Math.sin(angle))),
];

/** Which way the camera is turned. */
export type Axes = Pick<Pose, 'right' | 'up' | 'forward'>;

/** Turns a view by the player's yaw right, pitch up and roll clockwise, in radians. */
export function turnView({ right, up, forward }: Axes, [yaw, pitch, roll]: Vec3): Axes {
  [forward, right] = spin(forward, right, yaw);
  [forward, up] = spin(forward, up, pitch);
  [up, right] = spin(up, right, roll);
  // Remove the tiny errors that build up over many turns.
  forward = normalize(forward);
  right = normalize(cross(forward, up));
  return { right, up: cross(right, forward), forward };
}

/** Keeps a position outside a place's limit, sliding around it rather than stopping dead. */
export function holdOutside(position: Position, { position: centre, radius, closest }: Place): Position {
  const offset = displacement(centre, position), distance = length(offset), limit = radius * closest;
  return distance < limit ? move(centre, scale(offset, limit / Math.max(distance, 1))) : position;
}

/**
 * One step of free flight. near is the place that leaves the least room: it sets the pace, so the camera slows down as
 * it arrives. room: metres, when something else should set the pace.
 */
export function stepFlight(flight: Flight, input: FlightInput, seconds: number, near: Place, space = room(near, flight.position)): Flight {
  const { right, up, forward } = turnView(flight, input.turn);
  const wanted = add(add(scale(right, input.move[0]), scale(up, input.move[1])), scale(forward, input.move[2]));
  const target = scale(wanted, Math.min(BOOST, (input.boost ? BOOST : 1) * (input.pace ?? 1)) / Math.max(1, length(wanted)));
  const blend = 1 - Math.exp(-seconds / RESPONSE);
  const drive = add(scale(flight.drive, 1 - blend), scale(target, blend));
  const velocity = scale(drive, SPEED * space);
  const position = holdOutside(move(flight.position, scale(velocity, seconds)), near);
  return { ...flight, position: rebase(position), velocity, drive, right, up, forward };
}
