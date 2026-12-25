import type { View } from '../render/view';
import { displacement } from '../space/frames';
import { add, cross, dot, normalize, scale, sub, type Vec3 } from '../space/vec3';
import { ECLIPTIC_POLE } from '../world/solarSystem';
import { celestial } from '../world/directions';
import { boötesVoid, crab, cygnusX1, gaiaBH1, daphnis, saturn, earth, milkyWay, moon, neutronPlaces, sagittariusA, solar, sun, sunInUniverse, trappist1, universe } from '../world/handcrafted';
import { LIGHT_YEAR, MEGAPARSEC } from '../space/units';
import { leftGalaxy, rbh1, runawayTrail, trailLine, trailShape } from '../world/runaway';
import type { Place } from '../world/types';
import { quasar } from '../world/quasar';
import { wayTo } from '../world/clock';

/** A fixed view of a place. Distance is in its radii, angles in degrees. */
export interface Shot {
  readonly distance: number;
  readonly elevation: number;
  /** Turn right and up from looking straight at the place. */
  readonly yaw: number;
  readonly pitch: number;
  readonly fov: number; // vertical
  /** Sagittarius A* if missing. */
  readonly place?: Place;
  /** Walks round the place. For planets, 0 is above noon. */
  readonly round?: number;
  /** Look at this place instead, level with it. yaw and pitch still turn away from there. */
  readonly look?: Place;
  /**
   * Or look this way, with celestial north up, from that side of the place: it is then behind, and so are its planets
   * if the distance is beyond them. Elevation and round do nothing then.
   */
  readonly toward?: Vec3;
  /**
   * Or stand over the place this way from its middle, and look `ahead`, level with the ground below. Elevation and
   * round do nothing then.
   */
  readonly over?: { readonly up: Vec3; readonly ahead: Vec3 };
  /** Where the clock of the planets starts, unless the address says. */
  readonly clock?: number;
}

/** A patch of the sky seen from beside the Sun. */
const sky = (rightAscension: number, declination: number, fov: number): Shot =>
  ({ place: sun, distance: 12000, elevation: 0, toward: celestial(rightAscension, declination), yaw: 0, pitch: 0, fov });

const planet = (wanted: string) => solar.places.find(({ name }) => name === wanted)!;
const neutron = (wanted: string) => neutronPlaces.find(({ name }) => name === wanted)!;

/** Around M87, at the middle of the Virgo cluster: 16.5 million parsecs from the Sun. Only to look at. */
const virgoCluster: Place = {
  name: 'The Virgo cluster', origin: 'catalogue', position: { frame: universe, offset: add(sunInUniverse, scale(celestial(187.706, 12.391), 16.5)) },
  radius: MEGAPARSEC, closest: 0, arrival: { distance: 15, elevation: 0 },
};

/** Degrees round the pole of a place towards another, and `more` on. */
function roundTo(place: Place, other: Place, more = 0): number {
  const [, out, side] = basis(place);
  const way = displacement(place.position, other.position);
  return (Math.atan2(dot(way, side), dot(way, out)) * 180) / Math.PI + more;
}
/** So many light-years from the hole, in its radii. */
const holeRadii = (lightYears: number) => (lightYears * LIGHT_YEAR) / rbh1.radius;

/** A spot inside the trail, so many light-years behind the hole and to one side of its middle line. */
function inTrail(lightYears: number, aside: number) {
  const out = trailLine(trailShape.table, lightYears)[0] + aside, [, y] = trailShape.axes;
  const [, from, side] = basis(rbh1);
  return {
    place: rbh1, distance: holeRadii(Math.hypot(lightYears, out)), elevation: (-Math.atan2(lightYears, Math.abs(out)) * 180) / Math.PI,
    round: (Math.atan2(dot(y, side), dot(y, from)) * 180) / Math.PI + (out < 0 ? 180 : 0),
  };
}

/** So many light-years from the quasar, in its radii. */
const quasarRadii = (lightYears: number) => (lightYears * LIGHT_YEAR) / quasar.radius;
/** The height of the sun above the quasar's disc, in degrees: the side it is seen from at home. */
function seenFrom(): number {
  const way = displacement(quasar.position, sun.position);
  return (Math.asin(dot(way, quasar.axis) / Math.hypot(...way)) * 180) / Math.PI;
}
/** A spot beside the jet: so many light-years along it, and to one side. */
const besideJet = (along: number, aside: number) => ({
  place: quasar, distance: quasarRadii(Math.hypot(along, aside)), elevation: (Math.atan2(along, aside) * 180) / Math.PI,
  round: roundTo(quasar, sun, 75),
});

/** A world of TRAPPIST-1, the way to its star from it, and the pole of its orbit. */
function trappistWorld(letter: string): { place: Place; star: Vec3; pole: Vec3 } {
  const place = trappist1.places.find(({ name }) => name === `TRAPPIST-1 ${letter}`)!;
  return { place, star: normalize(displacement(place.position, trappist1.star.position)), pole: place.axis! };
}

/** Beside a world of TRAPPIST-1, so many degrees round from its star, so that about two thirds of it are lit. */
function byWorld(letter: string, round: number): Shot {
  const { place, star, pole } = trappistWorld(letter), side = normalize(cross(pole, star)), a = (round * Math.PI) / 180;
  const way = normalize(add(mix(star, Math.cos(a), side, Math.sin(a)), scale(pole, 0.2)));
  const [up, out, across] = basis(place), degrees = 180 / Math.PI;
  return {
    place, distance: 3.2, elevation: Math.asin(dot(way, up)) * degrees, round: Math.atan2(dot(way, across), dot(way, out)) * degrees,
    yaw: 0, pitch: 0, fov: 46,
  };
}

/**
 * Low over e, with its star a little above the edge to one side, and its neighbours b, c and d beside it, as they all
 * stand at time 0.
 */
function overE(): Shot {
  const { place, star, pole } = trappistWorld('e');
  const flat = normalize(sub(pole, scale(star, dot(pole, star)))), along = cross(flat, star);
  // Leaning the ground a little, so that the line of the orbits crosses the picture at a slant.
  const side = mix(flat, Math.cos(0.1), along, Math.sin(0.1));
  // The star stands 13 degrees above the edge of the ground.
  const distance = 1.06, edge = Math.asin(1 / distance), a = Math.PI - edge - (13.5 * Math.PI) / 180;
  const up = mix(star, Math.cos(a), side, Math.sin(a));
  // Level, turned from the star towards d, the furthest of the three. Then down, to leave the edge a third up.
  const level = (way: Vec3) => normalize(sub(way, scale(up, dot(way, up))));
  const d = normalize(displacement(place.position, trappistWorld('d').place.position));
  const turned = normalize(mix(level(star), 0.5, level(d), 0.5)), down = edge - Math.PI / 2 + (3.8 * Math.PI) / 180;
  return { place, distance, elevation: 0, yaw: 0, pitch: 0, fov: 23, over: { up, ahead: mix(turned, Math.cos(down), up, Math.sin(down)) } };
}

/** About when a flight to Jupiter from the start of the game gets there. Its great storm is then on the day side. */
const STORM_SEEN = 22.6;
const jupiter = planet('Jupiter'), { latitude, longitude } = jupiter.body!.storm!;

/** The whole planet with the storm near the middle, seen from between it and the equator. */
function faceStorm(): Shot {
  const [up, out, across] = basis(jupiter), way = wayTo(jupiter, 0.3 * latitude, longitude, STORM_SEEN), degrees = 180 / Math.PI;
  return {
    place: jupiter, clock: STORM_SEEN, distance: 3.6, elevation: Math.asin(dot(way, up)) * degrees,
    round: Math.atan2(dot(way, across), dot(way, out)) * degrees, yaw: 0, pitch: 0, fov: 46,
  };
}

/** Close over the clouds south of the storm, looking north at it, a little to the west to take in what it stirs up. */
function overStorm(): Shot {
  const distance = 1.35, up = wayTo(jupiter, latitude - 15, longitude - 5, STORM_SEEN);
  const aim = wayTo(jupiter, latitude, longitude - 5, STORM_SEEN);
  return { place: jupiter, clock: STORM_SEEN, distance, elevation: 0, yaw: 0, pitch: 0, fov: 50, over: { up, ahead: normalize(sub(aim, scale(up, distance))) } };
}

/** Directions to measure a place from: its pole, the way to walk out from it, and the way round. */
export function basis(place?: Place): [Vec3, Vec3, Vec3] {
  if (!place?.axis) return [[0, 1, 0], [0, 0, 1], [1, 0, 0]];
  const pole = place.body ? ECLIPTIC_POLE : place.axis;
  const { frame } = place.position;
  // Planets are measured from the side facing the Sun. Their frames sit in the Sun's. Galaxies from their own axis.
  const out = place.body?.sun ? normalize(sub(scale(pole, dot(frame.origin, pole)), frame.origin)) : normalize(cross(pole, [1, 0, 0]));
  return [pole, out, cross(pole, out)];
}

const mix = (a: Vec3, s: number, b: Vec3, t: number): Vec3 => add(scale(a, s), scale(b, t));

// Saturn's rings and Daphnis. Spots are in km from Daphnis: out from Saturn, onwards round its orbit, and to the sunlit side.
const gapAxes = (() => {
  const out = normalize(displacement(saturn.position, daphnis.position));
  return { out, onward: cross(saturn.axis!, out), up: daphnis.axis!, moon: displacement(saturn.position, daphnis.position) };
})();
function inRings(out: number, onward: number, up: number): Vec3 {
  const { out: x, onward: z, up: y, moon } = gapAxes;
  return add(moon, scale(add(add(scale(x, out), scale(z, onward)), scale(y, up)), 1000));
}
/** A shot from one point at another, both in metres from Saturn, measured from the place given. */
function aimed(place: Place, eye: Vec3, target: Vec3, fov: number): Shot {
  const [pole, out, side] = basis(place), at = displacement(place.position, saturn.position);
  const way = add(at, eye), distance = Math.hypot(...way), n = scale(way, 1 / distance);
  const elevation = Math.asin(dot(n, pole)), round = Math.atan2(dot(n, side), dot(n, out));
  const right = add(scale(side, Math.cos(round)), scale(out, -Math.sin(round)));
  const inward = scale(n, -1), upward = cross(right, inward), aim = normalize(sub(target, eye));
  const degrees = (angle: number) => (angle * 180) / Math.PI;
  return {
    place, distance: distance / place.radius, elevation: degrees(elevation), round: degrees(round) || 1e-9,
    yaw: degrees(Math.atan2(dot(aim, right), dot(aim, inward))), pitch: degrees(Math.asin(dot(aim, upward))), fov,
  };
}
/** A small hole from the side where a flight ends, so many of its radii off, looking at it. */
function besideSmall(place: Place, distance: number): Shot {
  const [pole, out, side] = basis(place), way = place.arrival.way!, degrees = 180 / Math.PI;
  return {
    place, distance, elevation: Math.asin(dot(way, pole)) * degrees,
    round: Math.atan2(dot(way, side), dot(way, out)) * degrees || 1e-9, yaw: 0, pitch: 0, fov: 50,
  };
}
/** Above the rings on the sunlit side, so far from Saturn's middle in its radii, and round from the Sun. */
function overSaturn(radii: number, height: number, turn: number): Vec3 {
  const pole = daphnis.axis!, sunward = normalize(displacement(saturn.position, sun.position));
  const level = normalize(sub(sunward, scale(pole, dot(sunward, pole))));
  const a = (turn * Math.PI) / 180, h = (height * Math.PI) / 180;
  const flat = add(scale(level, Math.cos(a)), scale(cross(pole, level), Math.sin(a)));
  return scale(add(scale(flat, Math.cos(h)), scale(pole, Math.sin(h))), radii * saturn.radius);
}

/** On the side of the Sun from a pulsar with a cloud, at so much of the distance where a flight to it ends. */
function fromHome(place: Place, share: number) {
  const [pole, out, side] = basis(place), way = place.arrival.way!, degrees = 180 / Math.PI;
  return {
    place, distance: share * place.arrival.distance, elevation: Math.asin(dot(way, pole)) * degrees,
    round: Math.atan2(dot(way, side), dot(way, out)) * degrees,
  };
}

export const shots = {
  /** One light-year out. */
  speck: { distance: 7.449e5, elevation: 16, yaw: 0, pitch: 0, fov: 50 },
  'first-shape': { distance: 330, elevation: 16, yaw: 0, pitch: 0, fov: 50 },
  'edge-on': { distance: 34, elevation: 7, yaw: 0, pitch: 0, fov: 36 },
  tilted: { distance: 34, elevation: 32, yaw: 0, pitch: 0, fov: 36 },
  'lensed-stars': { distance: 18, elevation: 9, yaw: 0, pitch: 4, fov: 50 },
  skimming: { distance: 2.2, elevation: 50, yaw: 0, pitch: 68, fov: 68 },
  /** At right angles to the hole, where a tear once appeared. */
  'side-on': { distance: 5, elevation: 35, yaw: 0, pitch: -90, fov: 50 },
  'inside-disc': { distance: 7, elevation: 2.3, yaw: 32, pitch: 0, fov: 68 },

  /** As a flight to them ends. */
  'neutron-star': { place: neutron('RX J1856.5-3754'), distance: 8, elevation: 11, yaw: 0, pitch: 0, fov: 50 },
  pulsar: { place: neutron('PSR J0437-4715'), distance: 8, elevation: 11, yaw: 0, pitch: 0, fov: 50 },
  /** The magnetar, then from further off, where all its field lines fit. */
  magnetar: { place: neutron('XTE J1810-197'), distance: 8, elevation: 11, yaw: 0, pitch: 0, fov: 50 },
  'magnetar-wide': { place: neutron('XTE J1810-197'), distance: 17, elevation: 25, round: 90, yaw: 0, pitch: 0, fov: 50 },
  /** The Crab's rings as a flight ends, then from inside its cloud (the dearest), and its star. */
  crab: { ...fromHome(crab, 1), yaw: 0, pitch: 0, fov: 50 },
  'crab-inside': { ...fromHome(crab, 0.3), yaw: 0, pitch: 0, fov: 50 },
  'crab-star': { place: crab, distance: 8, elevation: 11, yaw: 0, pitch: 0, fov: 50 },
  /** The same of Vela. */
  vela: { ...fromHome(neutron('Vela pulsar'), 1), yaw: 0, pitch: 0, fov: 50 },
  'vela-inside': { ...fromHome(neutron('Vela pulsar'), 0.3), yaw: 0, pitch: 0, fov: 50 },
  'vela-star': { place: neutron('Vela pulsar'), distance: 8, elevation: 11, yaw: 0, pitch: 0, fov: 50 },
  /** Where the game starts: 20,000 km above Earth. */
  earth: { place: earth, distance: 4.14, elevation: 12, round: 62, yaw: -9, pitch: 3, fov: 50 },
  moon: { place: moon, distance: 4, elevation: 8, round: 60, yaw: 0, pitch: 0, fov: 50 },
  mercury: { place: planet('Mercury'), distance: 1.5, elevation: 8, round: 80, yaw: 0, pitch: 0, fov: 50 },
  /** Low over the ground, looking ahead across it: with the disc, the views that ask the most of the card. */
  'moon-low': { place: moon, distance: 1.12, elevation: 8, round: 75, yaw: 0, pitch: 38, fov: 50 },
  'mercury-low': { place: planet('Mercury'), distance: 1.12, elevation: 8, round: 75, yaw: 0, pitch: 38, fov: 50 },
  mars: { place: planet('Mars'), distance: 2, elevation: 8, round: 60, yaw: 0, pitch: 0, fov: 50 },
  saturn: { place: planet('Saturn'), distance: 6, elevation: 14, round: 50, yaw: 0, pitch: 0, fov: 50 },
  sun: { place: sun, distance: 700, elevation: 10, yaw: 12, pitch: 0, fov: 50 },
  /** The night sky towards the centre of the galaxy, from beyond Neptune. */
  'milky-way-inside': { place: sun, distance: 12000, elevation: 30, look: milkyWay, yaw: 0, pitch: 0, fov: 80 },
  /** The same sky in the other direction, where the galaxy is thin. */
  'milky-way-outwards': { place: sun, distance: 12000, elevation: 30, look: milkyWay, yaw: 130, pitch: 10, fov: 80 },
  orion: sky(84, 0, 50),
  'orion-wide': sky(80, 5, 80),
  'big-dipper': sky(185, 56, 50),
  'southern-cross': sky(190, -60, 50),
  'andromeda-from-earth': sky(10.68, 41.27, 20),
  /** The two Magellanic Clouds. */
  magellanic: sky(60, -70, 50),
  virgo: { place: virgoCluster, distance: 15, elevation: 0, yaw: 0, pitch: 0, fov: 50 },
  'milky-way': { place: milkyWay, distance: 2.4, elevation: 43, yaw: 0, pitch: 0, fov: 50 },
  'milky-way-side': { place: milkyWay, distance: 2.4, elevation: 4, round: 40, yaw: 0, pitch: 0, fov: 50 },
  void: { place: boötesVoid, distance: 0.12, elevation: 0, yaw: 0, pitch: 0, fov: 50 },
  /** The whole trail, as a faint scratch. */
  'runaway-afar': { place: runawayTrail, distance: 1.7, elevation: 25, round: roundTo(runawayTrail, sun), yaw: 0, pitch: 0, fov: 50 },
  /** In the river of its stars, looking along it to the galaxy. */
  'runaway-along': { ...inTrail(8000, 0), look: leftGalaxy, yaw: 0, pitch: 0, fov: 60 },
  /** The tip and the shock ahead of it. */
  'runaway-tip': { place: rbh1, distance: holeRadii(26000), elevation: 12, round: roundTo(rbh1, sun), yaw: 0, pitch: -14, fov: 60 },
  /** Straight on, the trail behind the bare hole is a ring about its shadow. */
  'runaway-hole': { place: rbh1, distance: 16, elevation: 90, yaw: 0, pitch: 0, fov: 50 },
  /** A little aside, two arcs. */
  'runaway-hole-side': { place: rbh1, distance: 16, elevation: 86, yaw: 0, pitch: 0, fov: 50 },
  /** As from home, nearer: the blinding point, its galaxy and the jet to one side. */
  'quasar-afar': { place: quasar, distance: quasarRadii(520000), elevation: seenFrom(), round: roundTo(quasar, sun), yaw: 0, pitch: 0, fov: 50 },
  /** Beside the jet's outer knots, looking back along it to the quasar. */
  'quasar-jet': { ...besideJet(235000, 75000), yaw: -8, pitch: 13, fov: 60 },
  /** Close beside the brightest knot, looking back along the jet to the core. */
  'quasar-along': { ...besideJet(148000, 9000), yaw: 0, pitch: 18, fov: 64 },
  'quasar-galaxy': { place: quasar, distance: quasarRadii(150000), elevation: 16, round: roundTo(quasar, sun, 60), yaw: 0, pitch: 0, fov: 60 },
  'quasar-disc': { place: quasar, distance: 36, elevation: 14, yaw: 0, pitch: 0, fov: 56 },
  trappist: overE(),
  'trappist-b': byWorld('b', 62),
  'trappist-e': byWorld('e', 44),
  'trappist-f': byWorld('f', 46),
  jupiter: faceStorm(),
  'red-spot': overStorm(),
  /** The whole of Saturn and its rings. */
  'saturn-rings': aimed(saturn, overSaturn(6.2, 30, 45), [0, 0, 0], 50),
  /** Skimming the B ring, with Saturn huge. */
  'rings-low': aimed(daphnis, inRings(-30500, -9000, 2200), inRings(-52000, 16000, 0), 62),
  /** Daphnis and its waves from above, after Cassini's picture. */
  daphnis: aimed(daphnis, inRings(125, -10, 105), inRings(-2, 8, 0), 44),
  /** In the gap, where a flight to Daphnis ends. */
  'daphnis-gap': aimed(daphnis, inRings(70, -8, 26), inRings(12.9, 10.5, 21.8), 50),
  /** Cygnus X-1 as a flight ends, with its blue star in sight; from where its sky takes over; and from further off. */
  'cygnus-x1': besideSmall(cygnusX1, 30),
  'cygnus-x1-takes-over': besideSmall(cygnusX1, 18000),
  'cygnus-x1-afar': besideSmall(cygnusX1, 80000),
  /** Gaia BH1, with its star bent round it. */
  'gaia-bh1': besideSmall(gaiaBH1, 16),
} satisfies Record<string, Shot>;

export type ShotName = keyof typeof shots;

const radians = (degrees: number) => (degrees * Math.PI) / 180;
/** For the black hole, the disc lies in the xz plane. */
export function viewFromShot(shot: Shot): View {
  const e = radians(shot.elevation), y = radians(shot.yaw), p = radians(shot.pitch), r = radians(shot.round ?? 0);
  const [pole, out, side] = basis(shot.place);
  const around = shot.round ? mix(out, Math.cos(r), side, Math.sin(r)) : out;
  const stand = shot.over?.up ?? shot.toward;
  const position = stand ? scale(stand, shot.distance) : mix(pole, Math.sin(e) * shot.distance, around, Math.cos(e) * shot.distance);
  let inward = mix(pole, -Math.sin(e), around, -Math.cos(e));
  let right0 = shot.round ? mix(side, Math.cos(r), out, -Math.sin(r)) : side;
  if (shot.look) {
    const eye = add(displacement(shot.look.position, placeOf(shot).position), scale(position, placeOf(shot).radius));
    inward = scale(normalize(eye), -1);
    right0 = normalize(cross(inward, shot.look.axis ?? pole));
  }
  if (shot.toward) {
    inward = shot.toward;
    right0 = normalize(cross(inward, celestial(0, 90)));
  }
  if (shot.over) {
    inward = shot.over.ahead;
    right0 = normalize(cross(inward, shot.over.up));
  }
  const up0 = cross(right0, inward);
  const level = mix(inward, Math.cos(y), right0, Math.sin(y));
  const right = mix(right0, Math.cos(y), inward, -Math.sin(y));
  const forward = mix(level, Math.cos(p), up0, Math.sin(p));
  return { position, right, forward, up: cross(right, forward), fov: shot.fov };
}

export const placeOf = (shot: Shot): Place => shot.place ?? sagittariusA;
