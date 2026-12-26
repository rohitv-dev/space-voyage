/**
 * The black hole or neutron star that bends the view just now, for whatever is drawn over its bent sky and lies far
 * behind it: the glares, a jet, and the points of stars.
 */
import { Vector3, Vector4 } from 'three/webgpu';
import { uniform } from 'three/tsl';
import { angleFromInfinity, closestApproach, impactFromView, pathFromImpact } from '../physics/schwarzschild';
import { smooth } from '../space/smooth';
import { displacement, type Position } from '../space/frames';
import { cross, dot, length, normalize, scale, type Vec3 } from '../space/vec3';
import type { Place } from '../world/types';

/** The impact of the ray that just escapes a hole, in horizon radii. */
const CRITICAL = 2.59807621;

export interface FrontLens {
  readonly hole: Place;
  /** Metres of its horizon radius. */
  readonly horizon: number;
  /** The camera from its middle, in horizon radii, along the world's axes. */
  readonly eye: Vec3;
  /** How far its bent sky has taken over, 0..1. */
  readonly presence: number;
  /** A neutron star's radius in horizon radii, 0 for a hole, and how much of it is drawn as a ball. */
  readonly ball: number;
  readonly resolved: number;
}

/** The first of these that is not the source itself: a hole never bends its own glare. */
export function lensFor(source: Place, ...lenses: readonly (FrontLens | undefined)[]): FrontLens | undefined {
  return lenses.find((lens) => lens && length(displacement(lens.hole.position, source.position)) > 10 * lens.horizon);
}

/** The disc of the sky that shows nothing from behind: the way to its middle, and the cosine of its radius. */
export function shadowOf({ eye, ball }: FrontLens): { readonly toward: Vec3; readonly cosine: number } {
  const distance = length(eye);
  const edge = ball ? ball / Math.sqrt(1 - 1 / ball) : CRITICAL;
  const radius = Math.asin(Math.min(1, (edge * Math.sqrt(Math.max(0, 1 - 1 / distance))) / distance));
  // Within the photon sphere it is more than half the sky.
  return { toward: scale(eye, -1 / distance), cosine: Math.cos(!ball && distance < 1.5 ? Math.PI - radius : radius) };
}

/** Whether something at a point is hidden in the shadow, being well beyond the hole. */
export function inShadow(lens: FrontLens, from: Position, at: Position): boolean {
  const way = displacement(from, at), far = length(way);
  if (far <= 1.5 * length(lens.eye) * lens.horizon) return false;
  const { toward, cosine } = shadowOf(lens);
  return (way[0] * toward[0] + way[1] * toward[1] + way[2] * toward[2]) / far > cosine;
}

/** skyAngle (sky.wgsl.ts) on the CPU: where on the sky a ray seen `seen` from the hole ends up, -Infinity if it falls in. */
function skyAngle(seen: number, distance: number): number {
  // Held off straight out, a ray that has no path of its own.
  const b = impactFromView(distance, seen < Math.PI / 2 ? seen : Math.max(Math.PI - seen, 1e-5));
  const weak = seen - 0.5 * (1 + Math.cos(seen)) * (2 / b + 2.9452431 / b ** 2 + 5.3333333 / b ** 3);
  if (b > 30) return weak;
  const path = pathFromImpact(b), inbound = seen < Math.PI / 2;
  if (path.kind === 'capture' && inbound) return -Infinity;
  // Few steps, as for the light table: this is solved for every frame.
  const here = angleFromInfinity(path, 1 / distance, 64);
  const end = path.kind === 'scatter' && inbound ? 2 * angleFromInfinity(path, closestApproach(path.epsilon), 64) - here : here;
  const far = smooth(15, 30, b);
  return (Math.PI - end) * (1 - far) + weak * far;
}

/**
 * Where a point near the hole is seen, both from the hole in its horizon radii, the camera at `eye`: moved out from the
 * line through camera and hole, as light bent to first order would have it. Meant for points that pass a few radii off
 * or more; the other, far fainter image is left out. A point in front of the hole hardly moves.
 * light: the share of its light to draw. A point that passes right behind the hole would leap from one side of the ring
 * to the other, so it fades out as it comes well within the ring's radius of the line.
 */
export function bentPoint(eye: Vec3, at: Vec3): { readonly at: Vec3; readonly light: number } {
  const distance = length(eye), axis = scale(eye, -1 / distance), beyond = dot(at, axis);
  const side: Vec3 = [at[0] - beyond * axis[0], at[1] - beyond * axis[1], at[2] - beyond * axis[2]];
  const off = length(side), along = distance + beyond;
  if (along <= 0) return { at, light: 1 };
  // Straight behind the hole, any side will do.
  const way = off > 1e-9 * distance ? scale(side, 1 / off)
    : normalize(cross(axis, Math.abs(axis[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]));
  // The shift at the point's distance of the ray that is seen `seen` off the line there: its bending, summed up to it.
  const shift = (seen: number): number => {
    const b = Math.max((seen * distance) / Math.hypot(seen, along), 2.6);
    return Math.max(0, Math.hypot(beyond, b) / b - (b * b - beyond * distance) / (b * Math.hypot(distance, b)));
  };
  /** How far off the line a point that is `offset` off it is seen. */
  const image = (offset: number): number => {
    let low = offset, high = offset + 3 + Math.sqrt((2 * Math.max(beyond, 0) * along) / distance);
    for (let i = 0; i < 40; i++) {
      const middle = (low + high) / 2;
      if (middle - shift(middle) < offset) low = middle;
      else high = middle;
    }
    return (low + high) / 2;
  };
  const seen = image(off);
  // In from nothing over the first few radii behind, where the ring is still within the ball's outline.
  const behind = smooth(0, 6, beyond);
  const light = behind > 0 ? 1 - behind * (1 - smooth(0.05, 0.5, off / image(0))) : 1;
  return { at: [beyond * axis[0] + seen * way[0], beyond * axis[1] + seen * way[1], beyond * axis[2] + seen * way[2]], light };
}

/** An image of a distant point: the way it is seen, and how bright it is there for the camera's spikes, 1 unlensed. */
export interface Image {
  readonly toward: Vec3;
  readonly gain: number;
}

/**
 * The two images of a distant point, `toward` it from the camera: on its own side of the hole, and on the other. Their
 * gain fades out as they near a ring, and behind a neutron star's ball, over `soft` radians either side of its edge.
 */
export function imagesOf({ eye, ball, resolved }: FrontLens, toward: Vec3, soft: number): readonly [Image, Image] {
  const distance = length(eye), hole = scale(eye, -1 / distance), along = dot(toward, hole);
  const side: Vec3 = [toward[0] - along * hole[0], toward[1] - along * hole[1], toward[2] - along * hole[2]];
  const sine = length(side), truth = Math.atan2(sine, along);
  const across = scale(side, 1 / Math.max(sine, 1e-12));
  // Straight away from the hole the brightness is nought over nought.
  const beta = Math.min(truth, Math.PI - 1e-3);
  const rim = ball ? Math.asin(Math.min(1, (ball / Math.sqrt(1 - 1 / ball)) * Math.sqrt(1 - 1 / distance) / distance)) : 0;
  const image = (sign: 1 | -1): Image => {
    // By its logarithm, as in lensEntry (sky.wgsl.ts): from far off, the other image is very near the middle.
    let low = -25, high = Math.log(Math.PI);
    for (let i = 0; i < 30; i++) {
      const middle = (low + high) / 2;
      if (skyAngle(Math.exp(middle), distance) < sign * beta) low = middle;
      else high = middle;
    }
    const seen = Math.exp((low + high) / 2), step = 1e-5 * seen;
    const radial = Math.abs(skyAngle(seen + step, distance) - skyAngle(seen - step, distance)) / (2 * step);
    const brighter = Math.sin(seen) / Math.max(Math.sin(beta) * radial, 1e-9);
    // Twice at most: the spikes of a point drawn into an arc would outshine all else.
    // No slope to be had at the shadow's very edge: dark, as anything else here would spoil the whole glare.
    let gain = Number.isFinite(radial) ? Math.min(brighter, 2) * smooth(0.1, 0.45, truth / seen) : 0;
    // The other one is drawn into a ring a second time, on the shadow's edge, with the point straight away from the hole.
    if (sign < 0) gain *= smooth(0.05, 0.4, Math.PI - truth);
    if (ball) gain *= 1 - resolved * (1 - smooth(rim - soft, rim + soft, seen));
    const x = Math.cos(seen), y = sign * Math.sin(seen);
    return { toward: [x * hole[0] + y * across[0], x * hole[1] + y * across[1], x * hole[2] + y * across[2]], gain };
  };
  return [image(1), image(-1)];
}

/**
 * What a glare's shader is told of the lens: eye, front as presence, ball and resolved, and the images of its source,
 * each the way to it and its gain. toward: the way to the source. soft: the width of its point, in radians.
 */
export function lensUniforms() {
  const eye = uniform(new Vector3(0, 0, 1)), front = uniform(new Vector3());
  const near = uniform(new Vector4()), far = uniform(new Vector4());
  const set = (lens: FrontLens | undefined, toward: Vec3, soft: number): void => {
    if (lens) {
      eye.value.set(...lens.eye);
      const images = imagesOf(lens, toward, soft);
      [near, far].forEach((to, i) => to.value.set(...images[i].toward, images[i].gain));
    }
    front.value.set(lens?.presence ?? 0, lens?.ball ?? 0, lens?.resolved ?? 0);
  };
  return { eye, front, near, far, set };
}
