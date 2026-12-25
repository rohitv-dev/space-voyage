import { horizonRadiusMetres, INNERMOST_STABLE_ORBIT } from '../physics/orbits';
import { createFrame, displacement, type Position } from '../space/frames';
import { AU, KM, LIGHT_YEAR, MEGAPARSEC } from '../space/units';
import { cross, dot, length, scale } from '../space/vec3';
import { celestial, GALACTIC_POLE, TO_CENTRE } from './directions';
import { starDensity, type GalaxyShape } from './galaxyShape';
import { neutronStars } from './neutronStars';
import { quasar, quasarPlaces } from './quasar';
import { runawayPlaces } from './runaway';
import { smallHoles } from './smallHoles';
import { solarSystem } from './solarSystem';
import type { GalaxyAxes } from './starCells';
import type { Survey } from './surveys';
import { trappist } from './trappist';
import type { Place, Provider, Winded } from './types';
import { sunOffset, universe } from './universe';

export { sunInUniverse, universe } from './universe';

export const milkyWayFrame = createFrame('galaxy', LIGHT_YEAR, 1e6, { frame: universe, offset: [0, 0, 0] });
const centre = createFrame('system', AU, 1e6, { frame: milkyWayFrame, offset: [0, 0, 0] });
const nearHole = createFrame('local', KM, 1e12, { frame: centre, offset: [0, 0, 0] });

const SOLAR_MASSES = 4.3e6;

export const sagittariusA = {
  name: 'Sagittarius A*',
  aliases: ['Sgr A*', 'black hole', 'galactic centre', 'galactic center'],
  origin: 'handcrafted',
  position: { frame: nearHole, offset: [0, 0, 0] },
  radius: horizonRadiusMetres(SOLAR_MASSES),
  closest: 1.6,
  arrival: { distance: 27, elevation: 0.2 }, // the whole disc in view, from a little above it
  about: 'The black hole at the centre of the Milky Way. The stars around it are imagined.',
  blackHole: {
    solarMasses: SOLAR_MASSES,
    discInner: INNERMOST_STABLE_ORBIT,
    discOuter: 12.3,
    discThickness: 0.045,
    temperature: 0.26,
    brightness: 0.62,
    dopplerStrength: 2,
    timeScale: 80,
  },
} as const;

export const sunPosition: Position = { frame: milkyWayFrame, offset: sunOffset };
export const solar = solarSystem(sunPosition);
export const { sun, earth, moon, saturn, daphnis } = solar;
export const trappist1 = trappist(sunPosition);
export const { cygnusX1, hde226868, gaiaBH1, gaiaStar, places: smallHolePlaces } = smallHoles(sunPosition);
/** The neutron stars, the nearest first. */
const fromSun = (place: Place) => length(displacement(sunPosition, place.position));
export const neutronPlaces = [...neutronStars(sunPosition)].sort((a, b) => fromSun(a) - fromSun(b));
/** Those with the cloud of a young pulsar round them. */
export const winds = neutronPlaces.filter((place): place is typeof place & Winded => !!place.wind);
export const crab = winds.find((place) => place.name === 'Crab pulsar')!;

const GALAXY_RADIUS = 52000; // light-years
const shape: GalaxyShape = { seed: 3, arms: 4, pitch: 0.22, turn: 0.55, disc: 0.2, thickness: 0.012, bulge: 0.045, bar: 0.16 };
export const milkyWay: Place & { readonly galaxy: GalaxyShape } = {
  name: 'The Milky Way', aliases: ['our galaxy'], origin: 'handcrafted', position: { frame: milkyWayFrame, offset: [0, 0, 0] }, radius: GALAXY_RADIUS * LIGHT_YEAR,
  closest: 0, axis: GALACTIC_POLE, arrival: { distance: 2.4, elevation: 0.75 }, galaxy: shape, heart: sagittariusA,
  about: 'Our galaxy. Its size and arms follow measurements. The details are imagined.',
};

/** Directions along which the galaxy's shape is described, in light-years from its centre. */
export const milkyWayAxes: GalaxyAxes = { x: TO_CENTRE, y: GALACTIC_POLE, z: cross(TO_CENTRE, GALACTIC_POLE), radius: GALAXY_RADIUS };
export const crowdNearSun = (() => {
  const { x, y, z, radius } = milkyWayAxes, p = sunPosition.offset;
  return starDensity(shape, dot(p, x) / radius, dot(p, y) / radius, dot(p, z) / radius);
})();

// Kirshner, Oemler, Schechter and Shectman (1987, ApJ 314, 493): centred on 14h50m, +46 degrees, at 15,500 km/s, with
// a radius of 62 Mpc for a Hubble constant of 50, so 31/h Mpc. Both lengths are converted here to 70 km/s per Mpc.
const HUBBLE = 70;
const VOID_DISTANCE = 15500 / HUBBLE; // 221 Mpc, or 722 million light-years
const VOID_RADIUS = (62 * 50) / HUBBLE; // 44 Mpc, or 144 million light-years
export const boötesVoid: Place = {
  name: 'The Boötes Void', origin: 'catalogue', position: { frame: universe, offset: scale(celestial(222.5, 46), VOID_DISTANCE) },
  radius: VOID_RADIUS * MEGAPARSEC, closest: 0, arrival: { distance: 0.12, elevation: 0 }, empty: true,
  about: 'A real void, 290 million light-years across. A few dozen galaxies are known in it, and the brightest of them in our catalogue are shown.',
};

/** Where nothing imagined may be put. */
export const surveys: readonly Survey[] = [
  { name: boötesVoid.name, of: 'galaxies', centre: boötesVoid.position, radius: boötesVoid.radius, source: 'Kirshner et al. 1987', dark: true },
  { name: 'The Local Group', of: 'galaxies', centre: milkyWay.position, radius: 1.2 * MEGAPARSEC, source: 'Its real galaxies come from the catalogue' },
  { name: 'The nearest stars', of: 'stars', centre: sunPosition, radius: 4.2 * LIGHT_YEAR, source: 'No star lies closer than Proxima Centauri' },
  { name: trappist1.star.name, of: 'stars', centre: trappist1.star.position, radius: 0.5 * LIGHT_YEAR, source: 'It is placed by hand' },
  { name: 'The galactic centre', of: 'stars', centre: sagittariusA.position, radius: 40 * LIGHT_YEAR, source: 'It has stars of its own, see stars.ts' },
  { name: quasar.name, of: 'galaxies', centre: quasar.position, radius: 0.4 * MEGAPARSEC, source: 'Its galaxy is placed by hand' },
];

const places: readonly Place[] = [earth, ...solar.places.filter((p) => p !== earth), sagittariusA, milkyWay, boötesVoid, ...runawayPlaces, ...quasarPlaces, ...trappist1.places, ...neutronPlaces, ...smallHolePlaces];
export const handcrafted: Provider = { places: () => places };
