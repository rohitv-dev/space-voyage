/** The frame everything is in, and where the Sun is in it. Apart, so that places far out need nothing else. */
import { createFrame, type Position } from '../space/frames';
import { AU, KM, LIGHT_YEAR, MEGAPARSEC } from '../space/units';
import { add, scale, type Vec3 } from '../space/vec3';
import { GALACTIC_POLE, TO_CENTRE } from './directions';

export const universe = createFrame('universe', MEGAPARSEC, Infinity);

/** A system's frame at a place, and the frame in kilometres at its middle. */
export function systemFrames(at: Position) {
  const system = createFrame('system', AU, 1e6, at);
  return { system, near: createFrame('local', KM, 1e12, { frame: system, offset: [0, 0, 0] }) };
}
/** The Sun's distance from the centre of the Milky Way, and height above the middle of its disc, in light-years. */
const SUN_DISTANCE = 26670, SUN_HEIGHT = 55;
/** From the middle of the Milky Way, which is also that of the universe's frame, in light-years. */
export const sunOffset: Vec3 = add(scale(TO_CENTRE, -SUN_DISTANCE), scale(GALACTIC_POLE, SUN_HEIGHT));
/** The same in the frame of the universe, in megaparsecs: the real galaxies are measured from there. */
export const sunInUniverse: Vec3 = scale(sunOffset, LIGHT_YEAR / MEGAPARSEC);
