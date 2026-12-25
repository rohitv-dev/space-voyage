/**
 * Ring galaxies placed by hand, each a Wheel (galaxyShape.ts).
 *
 * Hoag's Object. Measured (https://en.wikipedia.org/wiki/Hoag%27s_Object): its place in the sky, redshift 0.0424, 182
 * megaparsecs away now, a core about 17,000 light-years across, and a ring from about 75,000 to 121,000 light-years
 * across. Shape read off the Hubble picture of 2001 (https://esahubble.org/images/opo0221a/): nearly round and face on,
 * a thin brighter arc inside the ring and a fainter fringe outside. Disputed: how it formed (a collision, a bar that
 * broke up, or gas gathered slowly, Finkelman et al. 2011, arXiv:1108.3079). Imagined: its thickness, its small tilt,
 * the knots and every star.
 *
 * The Cartwheel Galaxy. Measured (https://en.wikipedia.org/wiki/Cartwheel_Galaxy): its place in the sky, redshift
 * 0.030187, about 150 megaparsecs away (the same page also gives 132), 188,000 light-years across. Read by eye off the
 * Hubble picture (https://www.astropix.org/image/esahubble/potw1036a, north 40.4 degrees anticlockwise from up): the tilt of about 43
 * degrees, an inner ring a quarter as wide as the outer and off its middle, the brighter lower right and spokes mostly
 * upward; spokes as in https://esawebb.org/images/weic2211a/. Disputed: which galaxy struck it, and how long ago (200
 * to 300 million years there; NASA has said 440). Which side of the tilt is nearer is chosen. Its two neighbours in the
 * pictures are not drawn. Imagined: its thickness, the knots and every star.
 */
import { createFrame } from '../space/frames';
import { LIGHT_YEAR } from '../space/units';
import { add, cross, dot, normalize, scale, sub, type Vec3 } from '../space/vec3';
import { celestial, sidesOf } from './directions';
import type { GalaxyShape } from './galaxyShape';
import type { Place } from './types';
import { sunInUniverse, universe } from './universe';

type RingGalaxy = Place & { readonly galaxy: GalaxyShape };

/** On the sky: the way there, and north and west across it. */
function sky(rightAscension: number, declination: number) {
  const sight = celestial(rightAscension, declination);
  const pole = celestial(0, 90), north = normalize(sub(pole, scale(sight, dot(pole, sight))));
  const east = celestial(rightAscension + 90, 0);
  return { sight, north, west: scale(east, -1) };
}

/** A way across the sky, tipped from the line back home by so many degrees towards it: the pole of a tilted disc. */
const tipped = (sight: Vec3, towards: Vec3, degrees: number): Vec3 => {
  const a = (degrees * Math.PI) / 180;
  return add(scale(sight, -Math.cos(a)), scale(towards, Math.sin(a)));
};

/** A galaxy so many megaparsecs away, of this radius in light-years. A flight ends on the side seen from home. */
function ringGalaxy(
  sight: Vec3, megaparsecs: number, radius: number, axis: Vec3, place: Pick<Place, 'name' | 'aliases' | 'about'>, galaxy: GalaxyShape,
): RingGalaxy {
  const frame = createFrame('ringGalaxy', LIGHT_YEAR, 4e5, { frame: universe, offset: add(sunInUniverse, scale(sight, megaparsecs)) });
  const way = scale(sight, -1);
  return {
    ...place, origin: 'handcrafted', position: { frame, offset: [0, 0, 0] }, radius: radius * LIGHT_YEAR, closest: 0, axis,
    arrival: { distance: 2.4, elevation: Math.asin(dot(way, axis)), way }, galaxy,
  };
}

const HOAG = sky((15 + 17 / 60 + 14.4 / 3600) * 15, 21 + 35 / 60 + 8 / 3600);
/** Light-years: the ring's outer edge, 60,500, lies at 0.93 of this. */
const HOAG_RADIUS = 65000;

// The ring is 37,500 to 60,500 light-years (0.58 to 0.93) from the middle. Its visible light is wider, as in the picture:
// half of it is there from about 0.6 to 0.9, and a faint fringe reaches 1.05. The thin arc is just inside, at 0.66.
const hoagShape: GalaxyShape = {
  seed: 41, arms: 0, pitch: 0.2, turn: 0.4, disc: 0.03, thickness: 0.012, bulge: 0.04, bar: 0, dust: 0, young: 0,
  halo: { size: 0.085, light: 0.05 }, flatness: 1.05,
  wheel: {
    hoops: [
      { radius: 0.81, inner: 0.26, outer: 0.26, light: 0.06, colour: [0.42, 0.6, 0.95], knots: 0.3, stars: 0.14 },
      { radius: 0.66, inner: 0.11, outer: 0.12, light: 0.135, colour: [0.6, 0.78, 0.98], knots: 0.34, stars: 0.08 },
    ],
    warmth: [1, 1.02, 0.55],
  },
};

export const hoag: RingGalaxy = ringGalaxy(HOAG.sight, 182, HOAG_RADIUS, tipped(HOAG.sight, HOAG.north, 10), {
  name: 'Hoag\'s Object', aliases: ['Hoag', 'PGC 54559', 'ring galaxy'],
  about: 'A ring of young stars round an old core, 590 million light-years away. How it formed is disputed. Stars are imagined.',
}, hoagShape);

const WHEEL = sky((0 + 37 / 60 + 41.14 / 3600) * 15, -(33 + 42 / 60 + 58.7 / 3600));
/**
 * Light-years: the outer ring's outer edge, half of 188,000, lies at 0.93 of this, from the ring's middle, which is off the
 * galaxy's, so one side reaches past it. No larger: free flight takes no place to be (game/Pace.ts).
 */
const CARTWHEEL_RADIUS = 100000;

/** A direction on the sky as the picture has it: so much to the right and up. */
const NORTH_TURNED = (40.4 * Math.PI) / 180, COS = Math.cos(NORTH_TURNED), SIN = Math.sin(NORTH_TURNED);
const inPicture = (right: number, up: number) => add(
  scale(WHEEL.west, right * COS + up * SIN), scale(WHEEL.north, up * COS - right * SIN));
// The long axis of its oval leans 15 degrees from upright, and the disc is tipped about it.
const TILT = 43, LEAN = (15 * Math.PI) / 180;
const wheelAxis = tipped(WHEEL.sight, inPicture(Math.cos(LEAN), -Math.sin(LEAN)), TILT);
const [wheelX] = sidesOf(wheelAxis), wheelZ = cross(wheelX, wheelAxis);

/** What is seen so far right and up in the picture, in galaxy radii, as a point of the disc along its x and z. */
function onDisc(right: number, up: number): [number, number] {
  const seen = inPicture(right, up), v = sub(seen, scale(WHEEL.sight, dot(seen, wheelAxis) / dot(WHEEL.sight, wheelAxis)));
  return [dot(v, wheelX), dot(v, wheelZ)];
}

const cartwheelShape: GalaxyShape = {
  seed: 53, arms: 0, pitch: 0.55, turn: 1.1, disc: 0.07, thickness: 0.013, bulge: 0.024, bar: 0, dust: 0, young: 0,
  halo: { size: 0.066, light: 0.06 }, flatness: 1.6, edge: [0.18, 0.33],
  wheel: {
    hoops: [
      {
        radius: 0.815, inner: 0.14, outer: 0.12, light: 0.1, colour: [0.36, 0.55, 1], knots: 0.55, stars: 0.14,
        at: onDisc(0.12, 0.11), uneven: onDisc(0.32, -0.32),
      },
      // The inner ring, yellow-white: older stars.
      { radius: 0.204, inner: 0.06, outer: 0.04, light: 0.42, colour: [1, 0.8, 0.58], knots: 0.03, stars: 0.2, fresh: 0.1, at: onDisc(0.028, 0.009) },
    ],
    spokes: { count: 11, light: 0.12, from: 0.22, curve: 0.6, stars: 0.012, uneven: onDisc(0, 0.6) },
    warmth: [1, 0.98, 0.86],
  },
};

export const cartwheel: RingGalaxy = ringGalaxy(WHEEL.sight, 150, CARTWHEEL_RADIUS, wheelAxis, {
  name: 'Cartwheel Galaxy', aliases: ['Cartwheel', 'ESO 350-40', 'PGC 2248', 'ring galaxy'],
  about: 'A ring of new stars spreading from a collision, 500 million light-years away. Its shape and tilt are judged by eye from a picture, and its depth and stars imagined.',
}, cartwheelShape);
