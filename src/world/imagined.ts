import { createFrame, type Position } from '../space/frames';
import { LIGHT_YEAR, MEGAPARSEC } from '../space/units';
import { add, scale, type Vec3 } from '../space/vec3';
import { FADE_OUT, GLOW, TINT } from './brightness';
import type { Found } from './cells';
import { smooth, type GalaxyShape } from './galaxyShape';
import { mixSeed, seededRandom } from './random';
import { starFrame } from './solarSystem';
import type { Body, Place } from './types';

/** A short code that always names the same object. */
const code = ({ id }: Found) =>
  (id.from === 'cells' ? mixSeed(id.level, id.x, id.y, id.z, id.index) : 0).toString(36).toUpperCase().slice(0, 5);

/** The colour of a star's light, seen from afar. heat: 0 orange, 1 blue. The same as in placeCellStar (render/cells/StarLayer.ts). */
export function starTint(heat: number): Vec3 {
  const mix = (a: Vec3, b: Vec3, t: number) => add(scale(a, 1 - t), scale(b, t));
  return mix(mix(TINT.orange, TINT.white, smooth(...TINT.toWhite, heat)), TINT.blue, smooth(...TINT.toBlue, heat));
}

/**
 * The light of a star seen as a point, so that its body and its sprite are one light. The same rule as in
 * placeCellStar (render/cells/StarLayer.ts). colour: its tint.
 */
export function starGlow(colour: Vec3, { luminosity, reach }: NonNullable<Body['glow']>, metres: number): Vec3 {
  const years = metres / LIGHT_YEAR;
  const light = Math.min(GLOW.scale * (luminosity / (years * years)) ** GLOW.power, GLOW.most);
  return scale(colour, light * (1 - smooth(...FADE_OUT, years / reach)));
}

/** Turns an imagined star into a place that can be visited. */
export function starPlace(at: Position, found: Found): Place {
  const [, , , luminosity, heat, own] = found.values;
  return {
    name: `Star ${code(found)}`, origin: 'imagined', position: starFrame(at), radius: 7e8 * (0.6 + 1.6 * own + 2 * heat * heat), closest: 1.3,
    arrival: { distance: 6, elevation: 0.1 }, body: { kind: 'star', colour: starTint(heat), seed: Math.floor(own * 1e6), glow: { luminosity, reach: found.reach } },
  };
}

export type GalaxyKind = 'spiral' | 'round' | 'small';
/** Most galaxies of the web are discs. Its shader makes the same choice. */
export const galaxyKind = (own: number): GalaxyKind => (own < 0.6 ? 'spiral' : own < 0.85 ? 'round' : 'small');

/** A random number in 0..1 for each whole step of a flat grid. The same as galaxyHash in render/cells/web.wgsl.ts. */
export function galaxyHash(x: number, y: number, own: number): number {
  let h = (Math.imul(Math.floor(x), 0x8da6b343) ^ Math.imul(Math.floor(y), 0xd8163841) ^ Math.imul(Math.floor(own * 256), 0xcb1ab31f)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) & 65535) / 65535;
}

/** The axis of a galaxy, from the two numbers stored for it. */
export function galaxyAxis(height: number, turn: number): Vec3 {
  const flat = Math.sqrt(1 - height * height), a = turn * 2 * Math.PI;
  return [flat * Math.cos(a), height, flat * Math.sin(a)];
}

export function galaxyShape(own: number): GalaxyShape {
  const random = seededRandom(mixSeed(Math.floor(own * 1e9)));
  const kind = galaxyKind(own);
  const seed = Math.floor(random() * 1000);
  if (kind === 'round') return { seed, arms: 0, pitch: 0.3, turn: 0, disc: 0.1, thickness: 0.1, bulge: 0.16 + 0.08 * random(), bar: 0 };
  return {
    seed, arms: 2 + Math.floor(random() * 3), pitch: 0.2 + 0.25 * random(), turn: random() * 6.28, disc: 0.2 + 0.08 * random(),
    thickness: kind === 'small' ? 0.05 : 0.014, bulge: kind === 'small' ? 0.01 : 0.025 + 0.05 * random(), bar: random() < 0.4 ? 0.15 : 0,
  };
}

/** A frame for a galaxy that becomes a destination. radius: in megaparsecs. */
export function galaxyFrame(at: Position, radius: number): Position {
  return { frame: createFrame('galaxy', LIGHT_YEAR, (radius * 20 * MEGAPARSEC) / LIGHT_YEAR, at), offset: [0, 0, 0] };
}

/** Where an automatic flight to a galaxy ends. */
export const GALAXY_ARRIVAL = { distance: 2.6, elevation: 0.6 } as const;

/** Turns an imagined galaxy into a place that can be visited. */
export function galaxyPlace(at: Position, found: Found): Place {
  const [, , , , radius, height, turn, own] = found.values;
  return {
    name: `Galaxy ${code(found)}`, origin: 'imagined', position: galaxyFrame(at, radius), radius: radius * MEGAPARSEC, closest: 0,
    axis: galaxyAxis(height, turn), arrival: GALAXY_ARRIVAL, galaxy: galaxyShape(own),
  };
}
