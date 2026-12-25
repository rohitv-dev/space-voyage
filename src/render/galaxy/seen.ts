/** How a galaxy shows from a place, shared by its volume and by the sky round a black hole in it. */
import type { Position } from '../../space/frames';
import { length, sub, type Vec3 } from '../../space/vec3';
import { GALAXY_SKY } from '../../world/brightness';
import { smooth } from '../../space/smooth';
import { looksOf, smoothShare, type GalaxyShape } from '../../world/galaxyShape';
import type { Place } from '../../world/types';
import { clearSky } from '../galaxySky';
import type { Visited } from '../Layer';
import type { shapeUniforms } from './shapeUniforms';

/** The share of a round galaxy's glow that is left well inside it, as eyes adapt to it. */
const INSIDE_ROUND = 0.12;
/** The same for a galaxy with a halo, whose disc is also seen edge on from inside: it has to be dimmer still. */
const INSIDE_HALO = 0.08;
/** And for a ring galaxy, whose ring is what there is to see from its empty middle. */
const INSIDE_WHEEL = 0.5;

/**
 * Sets the shape's uniforms for a galaxy seen from a place, and returns the rest of what traceGalaxy needs. eye: along the
 * galaxy's axes, in its radii. position: the same place in the world. givesWay: as Space.givesWay has it.
 */
export function seeGalaxy(
  shape: ReturnType<typeof shapeUniforms>, place: Place & { readonly galaxy: GalaxyShape }, eye: Vec3, visited: readonly Visited[],
  position: Position, givesWay: number,
): { eye: Vec3; brightness: number; givesWay: number } {
  const g = place.galaxy, radii = length(eye);
  // A shrunk pattern is traced as its full size, seen from as much further off.
  const shrunk = looksOf(g).size;
  // Eyes adapt to the crowded middle. Without this, the core would fill the whole sky with light.
  // And from inside a galaxy, its own stars outshine every other one, as in WebLayer.
  const clear = clearSky(GALAXY_SKY.shapes, visited, position, place);
  // A round galaxy has no dust to darken it: from inside, its glow is all around, and would drown its stars. So is
  // the smooth light of a galaxy with a halo.
  const all = g.arms ? smoothShare(g) : 1, left = g.wheel ? INSIDE_WHEEL : g.halo && g.arms ? INSIDE_HALO : INSIDE_ROUND;
  const round = 1 - all * (1 - left) * (1 - smooth(0.25, 1.6, radii));
  const brightness = 0.36 * (0.07 + 0.93 * smooth(0.02, 0.42, radii)) * round * clear * (g.glow ?? 1);
  shape.set(g);
  const { glow, bendZ, toward } = shape.inputs;
  // Well inside the companion, eyes adapt to it as to any galaxy.
  const { companion } = g;
  if (companion) {
    const within = length(sub(eye, companion.at));
    toward.value.w *= 0.07 + 0.93 * smooth(0.02, 0.42, (within * companion.ownSize) / companion.size);
  }
  // From inside a galaxy with a halo, the glow draws in towards the middle and is warmer, or it would be a flat grey.
  const within = g.halo ? 1 - smooth(0.3, 1.1, radii) : 0;
  glow.value.x *= 1 - 0.4 * within;
  glow.value.w *= 1 - 0.5 * within;
  bendZ.value.w *= 1 + 2 * within; // and its dust is lit from all round
  return { eye: [eye[0] / shrunk, eye[1] / shrunk, eye[2] / shrunk], brightness, givesWay: givesWay / shrunk ** 2 };
}
