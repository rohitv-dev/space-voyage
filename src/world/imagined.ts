import { createFrame, type Position } from '../space/frames';
import { LIGHT_YEAR, MEGAPARSEC } from '../space/units';
import { add, scale, type Vec3 } from '../space/vec3';
import type { Found } from './cells';
import type { GalaxyShape } from './galaxyShape';
import { mixSeed, seededRandom } from './random';
import { starFrame } from './solarSystem';
import type { Place } from './types';

/** A short code that always names the same object. */
const code = ({ cell, index }: Found) => mixSeed(cell.level, cell.x, cell.y, cell.z, index).toString(36).toUpperCase().slice(0, 5);

/** The colour of a star's light. heat: 0 orange, 1 blue. */
export function starColour(heat: number): Vec3 {
  const stops: Vec3[] = [[1, 0.55, 0.3], [1, 0.8, 0.6], [1, 0.95, 0.9], [0.6, 0.78, 1]];
  const x = Math.min(2.999, Math.max(0, heat * 3)), i = Math.floor(x);
  return add(scale(stops[i], 1 - (x - i)), scale(stops[i + 1], x - i));
}

/** Turns an imagined star into a place that can be visited. */
export function starPlace(at: Position, found: Found): Place {
  const [, , , , heat, own] = found.values;
  return {
    name: `Star ${code(found)}`, origin: 'imagined', position: starFrame(at), radius: 7e8 * (0.6 + 1.6 * own + 2 * heat * heat), closest: 1.3,
    arrival: { distance: 6, elevation: 0.1 }, body: { kind: 'star', colour: starColour(heat), seed: Math.floor(own * 1e6) },
  };
}

export type GalaxyKind = 'spiral' | 'round' | 'small';
/** Most galaxies of the web are discs. Its shader makes the same choice. */
export const galaxyKind = (own: number): GalaxyKind => (own < 0.6 ? 'spiral' : own < 0.85 ? 'round' : 'small');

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

/** Turns an imagined galaxy into a place that can be visited. */
export function galaxyPlace(at: Position, found: Found): Place {
  const [, , , , radius, height, turn, own] = found.values;
  const frame = createFrame('galaxy', LIGHT_YEAR, (radius * 20 * MEGAPARSEC) / LIGHT_YEAR, at);
  return {
    name: `Galaxy ${code(found)}`, origin: 'imagined', position: { frame, offset: [0, 0, 0] }, radius: radius * MEGAPARSEC, closest: 0,
    axis: galaxyAxis(height, turn), arrival: { distance: 2.6, elevation: 0.6 }, galaxy: galaxyShape(own),
  };
}
