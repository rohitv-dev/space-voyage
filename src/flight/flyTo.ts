import { horizonRadiusMetres } from '../physics/orbits';
import { move, rebase } from '../space/frames';
import { add, cross, dot, length, normalize, scale, type Vec3 } from '../space/vec3';
import { flightView, SPEED, type Flight, type Hole } from './flight';

/** Where the flight ends: far enough to see the whole disc, a little above it. */
const DISTANCE = 27;
const ELEVATION = 0.2; // radians
const FASTEST = 1.15; // the distance shrinks by this power of e each second
const EASE = 0.9; // seconds to pick up speed

/** Turns a towards b by a share of the angle between them. Both are unit vectors. */
function turnTowards(a: Vec3, b: Vec3, share: number): Vec3 {
  const cosine = Math.min(1, Math.max(-1, dot(a, b)));
  const angle = Math.acos(cosine);
  if (angle < 1e-9) return b;
  let side = add(b, scale(a, -cosine));
  // Looking exactly away: any way round will do.
  if (length(side) < 1e-6) side = cross(a, Math.abs(a[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]);
  return add(scale(a, Math.cos(angle * share)), scale(normalize(side), Math.sin(angle * share)));
}

/**
 * One step of the automatic flight to a hole. It turns to face the hole, levels out with the disc, speeds up,
 * then eases to a stop. arrived turns true once it has settled.
 */
export function stepFlyTo(flight: Flight, seconds: number, hole: Hole): { flight: Flight; arrived: boolean } {
  const { position } = flightView(flight, hole);
  const distance = length(position);
  const outward = scale(position, 1 / distance);

  // Distance shrinks exponentially, and more gently near the end.
  const left = Math.log(distance / DISTANCE);
  const facing = dot(flight.forward, outward) < -0.9 ? 1 : 0.15; // look first, then go
  const wanted = Math.max(-FASTEST, Math.min(FASTEST, left * 0.8)) * facing;
  const before = -dot(flight.drive, outward) * SPEED;
  const rate = Math.abs(wanted) < Math.abs(before) ? wanted : before + (wanted - before) * (1 - Math.exp(-seconds / EASE));
  const next = distance * Math.exp(-rate * seconds);

  // Drift to a little above the disc, on whichever side the camera is.
  const elevation = Math.asin(Math.max(-1, Math.min(1, outward[1])));
  const goal = elevation < 0 ? -ELEVATION : ELEVATION;
  const raised = elevation + (goal - elevation) * (1 - Math.exp(-0.45 * seconds));
  const level = Math.hypot(outward[0], outward[2]);
  const flat: Vec3 = level > 1e-6 ? [outward[0] / level, 0, outward[2] / level] : [0, 0, 1];
  const direction = add(scale(flat, Math.cos(raised)), [0, Math.sin(raised), 0]);

  const share = 1 - Math.exp(-1.8 * seconds);
  const forward = normalize(turnTowards(flight.forward, scale(direction, -1), share));
  const upright = add([0, 1, 0], scale(forward, -forward[1]));
  const leaning = normalize(add(flight.up, scale(forward, -dot(flight.up, forward))));
  const up = normalize(turnTowards(leaning, normalize(upright), share));
  const right = normalize(cross(forward, up));

  const drive = scale(direction, -rate / SPEED);
  const metres = scale(direction, next * horizonRadiusMetres(hole.blackHole.solarMasses));
  return {
    flight: {
      ...flight, position: rebase(move(hole.position, metres)), velocity: scale(direction, -rate * distance), drive,
      forward, right, up: cross(right, forward),
    },
    arrived: Math.abs(left) < 0.01 && dot(forward, direction) < -0.99999 && Math.abs(goal - elevation) < 0.005,
  };
}
