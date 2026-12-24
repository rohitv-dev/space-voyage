/**
 * The planet maker: from a seed and a few facts, a world, by rules. And the planets of an imagined star, the same every
 * time. Everything it makes up is labelled imagined.
 */
import type { Position } from '../space/frames';
import { AU } from '../space/units';
import { add, cross, normalize, scale, type Vec3 } from '../space/vec3';
import { sidesOf } from './directions';
import { fasterText, orbitTo, type Orbiting } from './orbiting';
import { mixSeed, seededRandom } from './random';
import type { Body, Place, Surface } from './types';

export const SOLAR_RADIUS = 6.957e8; // metres
export const EARTH_RADIUS = 6.371e6;
/** Earths to a Sun. */
const SUN_MASS = 332946;
const DAY = 86400;

export interface StarFacts {
  /** In Suns. */
  readonly mass: number;
  readonly radius: number;
  readonly luminosity: number;
  readonly temperature: number; // kelvin
}

export interface WorldFacts {
  /** In Earths. */
  readonly radius: number;
  readonly mass: number;
  /** Light from its star, where Earth gets 1. */
  readonly light: number;
  readonly au: number;
  /** Known to have no thick air. */
  readonly airless?: boolean;
}

export type WorldKind = 'molten' | 'bare' | 'desert' | 'ocean' | 'ice' | 'ice giant' | 'gas giant';

export interface Moon {
  /** In Earths. */
  readonly radius: number;
  /** From the middle of its planet, in the planet's radii. */
  readonly distance: number;
  readonly angle: number;
  readonly seed: number;
}

/** A world. The renderer does not show all of it: see bodyOf. */
export interface World {
  readonly kind: WorldKind;
  /** Of its ground, or as seen if it is an ocean or a giant. */
  readonly colour: Vec3;
  /** The colour of its star's light. */
  readonly starlight: Vec3;
  /** What a rocky world's ground is like. None for oceans and giants. */
  readonly surface?: Surface;
  /** 0 smooth .. 1 broken ground. */
  readonly roughness: number;
  /** 0..1 of it under cloud, and under ice. */
  readonly clouds: number;
  readonly ice: number;
  /** From inner to outer edge, in radii. */
  readonly rings?: readonly [number, number];
  readonly moons: readonly Moon[];
  readonly night: 'dark' | 'frozen' | 'glowing';
  /** The same face always to its star. */
  readonly locked: boolean;
  readonly seed: number;
}

/** From this size on, in Earths, a world holds on to deep gas. */
export const GASEOUS = 2;
/** Light above which rock melts, and below which water lies frozen, where Earth gets 1. */
export const MOLTEN = 25, FROZEN = 0.4;
/** A star cooler than this lights nothing green and blue. */
const SUNLIKE = 4500;

/** Planets this close to their star have long stopped turning on their own. au. */
export const lockedWithin = (starMass: number): number => 0.45 * Math.cbrt(starMass);

/** The colour of the starlight on a world: white from a Sun, deep orange from the coolest dwarf. */
function starlight(temperature: number): Vec3 {
  const t = Math.min(1, Math.max(0, (temperature - 2500) / 3200));
  return [1, 0.66 + 0.34 * t, 0.46 + 0.54 * t];
}

const COLOURS: Record<Exclude<WorldKind, 'ocean'>, readonly Vec3[]> = {
  molten: [[0.13, 0.11, 0.11], [0.17, 0.13, 0.11]],
  bare: [[0.3, 0.28, 0.27], [0.22, 0.22, 0.23], [0.38, 0.33, 0.28]],
  desert: [[0.62, 0.34, 0.18], [0.66, 0.5, 0.3], [0.5, 0.36, 0.28]],
  ice: [[0.72, 0.78, 0.84], [0.66, 0.66, 0.7], [0.78, 0.74, 0.7]],
  'ice giant': [[0.55, 0.78, 0.82], [0.3, 0.46, 0.85], [0.66, 0.74, 0.7]],
  'gas giant': [[0.78, 0.64, 0.5], [0.82, 0.72, 0.52], [0.7, 0.55, 0.45]],
};

function kindOf({ radius, mass, light, airless }: WorldFacts, star: StarFacts, roll: number): WorldKind {
  if (radius >= GASEOUS) return mass >= 40 ? 'gas giant' : 'ice giant';
  if (light > MOLTEN) return 'molten';
  if (light <= FROZEN) return 'ice';
  // Too hot or too small to hold air.
  if (airless || light > 1.5 || mass < 0.3) return 'bare';
  return star.temperature >= SUNLIKE && light <= 1.2 && roll < 0.6 ? 'ocean' : 'desert';
}

/** The ground of a rocky world, from its kind. */
function surfaceOf(
  seed: number, kind: WorldKind, { light, mass, airless }: WorldFacts, locked: boolean, ground: Vec3, starlight: Vec3,
  ice: number, roughness: number,
): Surface | undefined {
  if (kind === 'ocean' || kind === 'ice giant' || kind === 'gas giant') return undefined;
  // Its own dice, so that the world's other numbers stay as they are.
  const random = seededRandom(mixSeed(seed, 0x7375));
  const plain: Surface = {
    ground, starlight, roughness, heat: 0, ice: 0, sea: 0, dunes: 0, haze: 0, craters: 0, pale: 0, cracks: 0,
  };
  switch (kind) {
    case 'molten': return { ...plain, heat: 0.65 + 0.25 * random() };
    // Frost gathers where the star never shines.
    case 'bare': return { ...plain, heat: Math.min(0.4, Math.max(0, light - 3) / 10), ice: locked ? 0.15 : 0, craters: 1, pale: 0.7 * random() };
    case 'desert': return { ...plain, dunes: 1, haze: 0.3 + 0.3 * random(), craters: 0.3, pale: 0.3 * random(), ice: locked ? 0.25 : ice };
    case 'ice': return {
      ...plain, ice: 1, cracks: 0.6 + 0.4 * random(), haze: airless || mass < 0.6 ? 0 : 0.2,
      sea: locked && light > 0.2 ? 0.06 + 0.06 * random() : 0,
    };
  }
}

/** Moons that stay: within half the space the planet's pull rules, and none by planets that face their star. */
function moonsOf({ radius, mass, au }: WorldFacts, star: StarFacts, locked: boolean, inner: number, random: () => number): Moon[] {
  const hill = (au * AU * Math.cbrt(mass / (3 * SUN_MASS * star.mass))) / (radius * EARTH_RADIUS);
  const most = Math.min(30, 0.45 * hill);
  const wanted = locked ? 0 : Math.floor(random() * (radius >= GASEOUS ? 3 : 1.5));
  const moons: Moon[] = [];
  let distance = Math.max(4, 1.5 * inner);
  for (let i = 0; i < wanted; i++) {
    distance *= 1 + 0.6 * random();
    if (distance > most) break;
    const size = radius * (radius >= GASEOUS ? 0.02 + 0.06 * random() : 0.1 + 0.18 * random());
    moons.push({ radius: size, distance, angle: 2 * Math.PI * random(), seed: Math.floor(random() * 1e6) });
    distance *= 1.4;
  }
  return moons;
}

export function makeWorld(seed: number, facts: WorldFacts, star: StarFacts): World {
  const random = seededRandom(mixSeed(seed, 0x776f));
  const kind = kindOf(facts, star, random());
  const locked = facts.au < lockedWithin(star.mass);
  const giant = facts.radius >= GASEOUS;
  const air = kind === 'ocean' || kind === 'desert';
  const palette = kind === 'ocean' ? undefined : COLOURS[kind];
  const pick = random(), tint = starlight(star.temperature);
  // An ocean's colour is that of its water alone. A giant is painted with its star's light already.
  const own: Vec3 = palette ? palette[Math.floor(pick * palette.length)] : [0.04 + 0.03 * pick, 0.12, 0.3];
  const colour: Vec3 = giant ? [own[0] * tint[0], own[1] * tint[1], own[2] * tint[2]] : own;
  const clouds = giant ? 1 : kind === 'ocean' ? 0.4 + 0.4 * random() : air ? 0.2 * random() : 0;
  const ice = kind === 'ice' ? 0.8 + 0.2 * random() : kind === 'ocean' ? 0.1 + (1.2 - facts.light) * 0.3
    : kind === 'desert' && facts.light < 0.9 ? 0.3 * random() : 0;
  // Rings of ice melt close to a star.
  const rings: [number, number] | undefined = giant && facts.light < 0.2 && random() < 0.4
    ? [1.2 + 0.3 * random(), 1.9 + 0.5 * random()] : undefined;
  const roughness = giant ? 0 : kind === 'bare' ? 0.7 + 0.3 * random() : 0.2 + 0.5 * random();
  const night = kind === 'molten' ? 'glowing' : locked && !air && !giant ? 'frozen' : 'dark';
  return {
    kind, colour, starlight: tint, roughness, clouds, ice, rings, locked, night,
    surface: surfaceOf(seed, kind, facts, locked, colour, tint, ice, roughness),
    moons: moonsOf(facts, star, locked, rings?.[1] ?? 1, random), seed: Math.floor(random() * 1e5),
  };
}

/** How bright and what colour the whole disc is, roughly: for the soft point of a world too small to resolve. */
function seen({ ground, starlight, ice, dunes }: Surface): Vec3 {
  const frozen: Vec3 = [0.68, 0.7, 0.72];
  return [0, 1, 2].map((i) => (ground[i] * (1 - 0.6 * ice) + frozen[i] * 0.6 * ice) * starlight[i] * (1 + 0.1 * dunes)) as unknown as Vec3;
}

const worldBody = (surface: Surface, seed: number, sun: Position): Body =>
  ({ kind: 'world', colour: seen(surface), surface, seed, sun });

/** What can be drawn of a world. sun: where its star is. */
export function bodyOf({ kind, colour, surface, rings, locked, seed }: World, sun: Position): Body {
  const look = surface ? worldBody(surface, seed, sun)
    : { kind: kind === 'ocean' ? 'earth' as const : 'gas' as const, colour, seed, rings, sun };
  return { ...look, locked: locked || undefined };
}

export interface Planet {
  readonly name: string;
  readonly aliases?: readonly string[];
  readonly facts: WorldFacts;
  /** Seconds of one orbit, really. */
  readonly period: number;
  readonly phase: number;
  readonly world: World;
}

const DESCRIBED: Record<WorldKind, string> = {
  molten: 'molten rock', bare: 'a bare rock', desert: 'a cold desert', ocean: 'an ocean world', ice: 'a world of ice',
  'ice giant': 'an ice giant', 'gas giant': 'a gas giant',
};
export const describe = ({ kind, locked }: World): string => `${DESCRIBED[kind]}${locked ? ', one face always to its star' : ''}`;

/** The places of a star's planets and their moons. star: its position, in a frame at the middle of a system's frame. */
export function planetPlaces(
  star: Position, planets: readonly Planet[], pole: Vec3, faster: number, origin: Place['origin'], about: (planet: Planet) => string,
): Place[] {
  const system = star.frame.parent!;
  const [x] = sidesOf(pole);
  const places: Place[] = [];
  for (const planet of planets) {
    const { name, aliases, facts, period, phase, world } = planet;
    const random = seededRandom(mixSeed(world.seed, 0x7069));
    // Nearly, not quite, in one plane.
    const lean = (by: number): Vec3 => normalize(add(pole, scale([random() - 0.5, random() - 0.5, random() - 0.5], by)));
    const up = lean(0.01), across = normalize(cross(cross(up, x), up));
    const circle = { radius: (facts.au * AU) / system.unit, rate: (2 * Math.PI * faster) / period, phase, x: across, z: cross(across, up) };
    const make = (
      title: string, radius: number, body: Body, axis: Vec3, words: string, aside?: Vec3, other?: readonly string[],
    ): Place => {
      const orbit: Orbiting = { ...circle, at: [0, 0, 0], aside };
      orbitTo(orbit, 0);
      return {
        name: title, aliases: other, origin, position: { frame: system, offset: orbit.at }, orbit, radius, closest: 1.03, axis,
        arrival: { distance: body.rings ? 5.5 : 3.6, elevation: 0.25 }, about: words + fasterText(faster), body,
      };
    };
    const radius = facts.radius * EARTH_RADIUS;
    places.push(make(name, radius, bodyOf(world, star), world.locked ? up : lean(0.8), about(planet), undefined, aliases));
    world.moons.forEach((moon, i) => {
      const off = (moon.distance * radius) / system.unit;
      const aside = add(scale(circle.x, off * Math.cos(moon.angle)), scale(circle.z, off * Math.sin(moon.angle)));
      const grey = worldBody({
        ground: [0.34, 0.33, 0.32], starlight: world.starlight, roughness: 0.8, craters: 1, pale: 0.25,
        heat: 0, ice: 0, sea: 0, dunes: 0, haze: 0, cracks: 0,
      }, moon.seed, star);
      places.push(make(`${name} ${['I', 'II'][i]}`, moon.radius * EARTH_RADIUS, grey, up, 'An imagined moon.', aside));
    });
  }
  return places;
}

/** Seconds that the innermost orbit of an imagined system takes on screen, about. */
const INNERMOST = 180;
/** No orbit closer than this many radii of the star, so that the star's own surroundings stay its own. */
export const CLEAR = 14;

export interface System { readonly star: StarFacts; readonly planets: readonly Planet[] }

/** The planets of an imagined star. name: the star's. radius: in metres. heat: 0 orange .. 1 blue. */
export function imagineSystem(seed: number, name: string, radius: number, heat: number): System {
  const random = seededRandom(mixSeed(seed, 0x706c));
  const suns = radius / SOLAR_RADIUS, temperature = 3500 + 6500 * heat ** 1.4;
  const star: StarFacts = {
    radius: suns, temperature, luminosity: suns * suns * (temperature / 5772) ** 4, mass: Math.min(8, Math.max(0.2, suns ** 1.1)),
  };
  const count = Math.floor(random() * 9);
  const planets: Planet[] = [];
  let au = Math.max((CLEAR * radius) / AU, Math.sqrt(star.luminosity) * (0.06 + 0.3 * random()));
  for (let i = 0; i < count; i++) {
    const light = star.luminosity / (au * au);
    // Heavy worlds form far out in the cold. A few small ones everywhere keep some gas.
    const size = random(), roll = random();
    const earths = light < 0.3 && size < 0.55 ? (size < 0.3 ? 7 + 5 * random() : 3 + 3 * random())
      : size > 0.9 ? GASEOUS + random() : 0.4 + 1.3 * random();
    const mass = earths >= 7 ? 50 + 500 * roll : earths >= GASEOUS ? earths ** 2 * (0.7 + 0.8 * roll) : earths ** 3.5 * (0.85 + 0.3 * roll);
    const facts: WorldFacts = { radius: earths, mass, light, au };
    planets.push({
      name: `${name} ${'bcdefghi'[i]}`, facts, phase: 2 * Math.PI * random(),
      period: 365.25 * DAY * Math.sqrt(au ** 3 / star.mass), world: makeWorld(mixSeed(seed, i), facts, star),
    });
    au *= 1.45 + 0.7 * random();
  }
  return { star, planets };
}

/** The planets of an imagined star as places. at: the star's position. radius: in metres. */
export function imaginedPlanets(seed: number, name: string, at: Position, radius: number, heat: number): Place[] {
  const { planets } = imagineSystem(seed, name, radius, heat);
  if (!planets.length) return [];
  const random = seededRandom(mixSeed(seed, 0x706f));
  const height = 2 * random() - 1, around = 2 * Math.PI * random(), flat = Math.sqrt(1 - height * height);
  const pole: Vec3 = [flat * Math.cos(around), height, flat * Math.sin(around)];
  // Two digits are enough to say.
  const times = Math.max(1, Number((planets[0].period / INNERMOST).toPrecision(2)));
  return planetPlaces(at, planets, pole, times, 'imagined', ({ world }) => `Imagined: ${describe(world)}.`);
}
