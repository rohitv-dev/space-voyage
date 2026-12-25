/**
 * The arms of a spiral without a portrait, the same from afar to close by. The shader copy is in
 * render/galaxy/spiral.wgsl.ts. own: the galaxy's number, of which only the whole 256ths count.
 */
import { cross, dot, type Vec3 } from '../space/vec3';
import { sidesOf } from './directions';

// A copy of galaxyHash in render/galaxy/spiral.wgsl.ts: change both together.
/** A random number in 0..1 for each whole step of a flat grid. */
export function galaxyHash(x: number, y: number, own: number): number {
  let h = (Math.imul(Math.floor(x), 0x8da6b343) ^ Math.imul(Math.floor(y), 0xd8163841) ^ Math.imul(Math.floor(own * 256), 0xcb1ab31f)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) & 65535) / 65535;
}

/** The same, joined up smoothly. */
function galaxyNoise(x: number, y: number, own: number): number {
  const fx = x - Math.floor(x), fy = y - Math.floor(y), tx = fx * fx * (3 - 2 * fx), ty = fy * fy * (3 - 2 * fy);
  const row = (j: number) => galaxyHash(x, y + j, own) * (1 - tx) + galaxyHash(x + 1, y + j, own) * tx;
  return row(0) * (1 - ty) + row(1) * ty;
}

const count = (own: number) => 2 + Math.floor(galaxyHash(1, 5, own) * 2.999);
/** 1 / tan(pitch). */
const opening = (own: number) => 1.7 + 1.2 * galaxyHash(2, 9, own);

/**
 * Where (x, z), in the volume's own axes and in radii, lies against the arms. turn: as spiralShape gives it. phase: whole
 * turns at each arm, falling outwards. clumps: the uneven strength the volume and the far picture give them.
 */
export function spiralAt(own: number, turn: number, x: number, z: number): { phase: number; clumps: number } {
  const r = Math.hypot(x, z), c = Math.cos(turn), s = Math.sin(turn);
  const wound = Math.log(Math.max(r, 0.03) * 10) * opening(own), wc = Math.cos(wound), ws = Math.sin(wound);
  const u = x * c + z * s, v = x * s - z * c, a = u * wc + v * ws, b = v * wc - u * ws; // the far picture's plane, unwound
  const angle = Math.atan2(b, a) + (galaxyNoise(a * 3.5 + 40, b * 3.5 + 40, own) - 0.5) * 1.9;
  return { phase: count(own) * angle, clumps: 0.2 + 1.6 * galaxyNoise((u * 0.4 + a * 0.6) * 4 + 90, (v * 0.4 + b * 0.6) * 4 + 90, own) };
}

/** 0 between the arms, 1 along their middle, wander included. As spiralAt. */
export const spiralArm = (own: number, turn: number, x: number, z: number): number =>
  (0.5 + 0.5 * Math.cos(spiralAt(own, turn, x, z).phase)) ** 2;

/**
 * The part of a volume's shape that makes its arms those of its far picture (render/cells/web.wgsl.ts). The volume's
 * x and z mirror the picture's plane, so the pitch is negative.
 */
export function spiralShape(own: number, axis: Vec3): { spiral: number; arms: number; pitch: number; turn: number } {
  const x = sidesOf(axis)[0], round = Math.atan2(axis[2], axis[0]);
  const zero: Vec3 = [-Math.sin(round), 0, Math.cos(round)]; // as in placeCellGalaxy
  return { spiral: own, arms: count(own), pitch: -Math.atan(1 / opening(own)), turn: Math.atan2(dot(zero, cross(x, axis)), dot(zero, x)) };
}
