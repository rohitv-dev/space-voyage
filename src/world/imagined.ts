import { createFrame, type Position } from '../space/frames';
import { LIGHT_YEAR, MEGAPARSEC } from '../space/units';
import { add, scale, type Vec3 } from '../space/vec3';
import { FADE_OUT, GLOW, TINT } from './brightness';
import { RING_GALAXY } from './blueprints';
import { portraitAt } from './catalogue/portraits';
import type { Found } from './cells';
import { smooth } from '../space/smooth';
import { type GalaxyShape } from './galaxyShape';
import { ringCodeOf, ringIdOf, ringShape } from './imaginedRings';
import { mixSeed, seededRandom, shortCode } from './random';
import { spiralShape } from './spiral';
import { starFrame } from './solarSystem';
import type { Body, Place } from './types';

/** A short code that always names the same object. */
const code = ({ id }: Found) =>
  shortCode(id.from === 'cells' ? mixSeed(id.level, id.x, id.y, id.z, id.index) : 0);

/** What an imagined star or galaxy is called. */
export const imaginedName = (kind: 'star' | 'galaxy', found: Found): string => `${kind === 'star' ? 'Star' : 'Galaxy'} ${code(found)}`;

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

/** An imagined star's radius in metres, from its numbers in its cell. */
export const starRadius = (values: ArrayLike<number>): number => {
  const heat = values[4], own = values[5];
  return 7e8 * (0.6 + 1.6 * own + 2 * heat * heat);
};

/** Turns an imagined star into a place that can be visited. */
export function starPlace(at: Position, found: Found): Place {
  const [, , , luminosity, heat, own] = found.values;
  return {
    name: imaginedName('star', found), origin: 'imagined', position: starFrame(at), radius: starRadius(found.values), closest: 1.3,
    arrival: { distance: 6, elevation: 0.1 }, body: { kind: 'star', colour: starTint(heat), seed: Math.floor(own * 1e6), glow: { luminosity, reach: found.reach } },
  };
}

export type GalaxyKind = 'spiral' | 'round' | 'small';
/** Most galaxies of the web are discs. Its shader makes the same choice. */
export const galaxyKind = (own: number): GalaxyKind => portraitAt(own)?.kind ?? (own < 0.6 ? 'spiral' : own < 0.85 ? 'round' : 'small');

/** The axis of a galaxy, from the two numbers stored for it. */
export function galaxyAxis(height: number, turn: number): Vec3 {
  const flat = Math.sqrt(1 - height * height), a = turn * 2 * Math.PI;
  return [flat * Math.cos(a), height, flat * Math.sin(a)];
}

/** axis: the galaxy's, to which a spiral's arms are fixed. A few roll to be ring galaxies, whatever their kind. */
export function galaxyShape(own: number, axis: Vec3 = [0, 1, 0]): GalaxyShape {
  const random = seededRandom(mixSeed(Math.floor(own * 1e9)));
  const kind = galaxyKind(own);
  const seed = Math.floor(random() * 1000);
  const ring = own < 1 ? ringCodeOf(own) : undefined;
  if (ring !== undefined) return ringShape(ring, seed);
  if (kind === 'round') return { seed, arms: 0, pitch: 0.3, turn: 0, disc: 0.1, thickness: 0.1, bulge: 0.16 + 0.08 * random(), bar: 0 };
  const shape = {
    seed, arms: 2 + Math.floor(random() * 3), pitch: 0.2 + 0.25 * random(), turn: random() * 6.28, disc: 0.2 + 0.08 * random(),
    thickness: kind === 'small' ? 0.05 : 0.014, bulge: kind === 'small' ? 0.01 : 0.025 + 0.05 * random(), bar: random() < 0.4 ? 0.15 : 0,
  };
  return kind === 'spiral' ? { ...shape, ...spiralShape(own, axis) } : shape;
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
  const axis = galaxyAxis(height, turn);
  const ring = ringCodeOf(own);
  return {
    ...(ring !== undefined && { about: RING_GALAXY.variants[ringIdOf(ring)].about }),
    name: imaginedName('galaxy', found), origin: 'imagined', position: galaxyFrame(at, radius), radius: radius * MEGAPARSEC, closest: 0,
    axis, arrival: GALAXY_ARRIVAL, galaxy: galaxyShape(own, axis),
  };
}
