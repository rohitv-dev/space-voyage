/**
 * Blueprints: imagined things with a named set of values, rolled within safe ranges, so that unusual ones turn up now
 * and then. A usual roll is nothing, and leaves what the maker's own rules give untouched. The dice come from a seed of
 * their own, so that no other sequence moves. Only for imagined things, never real or handcrafted ones.
 */
import { WORLD_SEED } from './seed';
import { mixSeed, seededRandom } from './random';

export type Rarity = 'unusual' | 'striking';
/** The share of things that roll each. Chosen. */
export const CHANCE: Readonly<Record<Rarity, number>> = { striking: 1 / 500, unusual: 1 / 50 };

export type Range = readonly [number, number];

export interface Variant<Name extends string> {
  readonly rarity: Rarity;
  /** The values it sets, each within the blueprint's safe range. What it does not name stays as usual. */
  readonly sets: Readonly<Partial<Record<Name, Range>>>;
  /** What its label says, truthfully. */
  readonly about: string;
  /** The least size that one of these has: a smaller thing is made this large. */
  readonly least?: number;
}

export interface Blueprint<Name extends string, Id extends string = string> {
  readonly salt: number;
  /** Every value's safe range. Add at the end: the dice follow this order. */
  readonly ranges: Readonly<Record<Name, Range>>;
  /** Values that follow from the thing's size (such as its mass) rather than from dice, kept within their ranges. */
  readonly links: Readonly<Partial<Record<Name, (given: number) => number>>>;
  /** Named for the address option rare=, so no two blueprints may share one. Adding one changes which others roll. */
  readonly variants: Readonly<Record<Id, Variant<Name>>>;
}

export interface Rolled<Name extends string, Id extends string = string> {
  readonly id: Id;
  readonly about: string;
  /** Those that the variant sets, and the linked ones. */
  readonly values: Readonly<Record<Name, number>>;
}

const within = ([from, to]: Range, value: number) => Math.max(from, Math.min(to, value));

/** The variant that the dice of a thing give, and its dice for the values. parts: whole numbers that are its for good. */
export function pick<Name extends string, Id extends string>(
  { salt, ranges, variants }: Blueprint<Name, Id>, parts: readonly number[],
): { readonly id: Id; readonly dice: readonly number[] } | undefined {
  const random = seededRandom(mixSeed(WORLD_SEED, salt, ...parts));
  const names = Object.keys(ranges);
  // All dice at once.
  const [tier, which, ...dice] = Array.from({ length: 2 + names.length }, random);
  const rarity: Rarity | undefined = tier < CHANCE.striking ? 'striking' : tier < CHANCE.striking + CHANCE.unusual ? 'unusual' : undefined;
  if (!rarity) return undefined;
  const open = (Object.keys(variants) as Id[]).filter((id) => variants[id].rarity === rarity);
  if (!open.length) return undefined;
  return { id: open[Math.floor(which * open.length)], dice };
}

/** What a thing rolls: nothing for a usual one. key: what it is for good. given: what the links go by. */
export function roll<Name extends string, Id extends string>(
  blueprint: Blueprint<Name, Id>, key: string, given: number,
): Rolled<Name, Id> | undefined {
  const picked = pick(blueprint, [...key].map((letter) => letter.charCodeAt(0)));
  if (!picked) return undefined;
  const { ranges, links, variants } = blueprint, { id, dice } = picked, { sets, about } = variants[id];
  const names = Object.keys(ranges) as Name[], size = Math.max(given, variants[id].least ?? given);
  const values = {} as Record<Name, number>;
  names.forEach((name, i) => {
    const set = sets[name], link = links[name];
    if (link) values[name] = within(ranges[name], link(size));
    else if (set) values[name] = set[0] + (set[1] - set[0]) * dice[i];
  });
  return { id, about, values };
}

/** From a to b as the mass goes from one to the other, by its logarithm. */
const byMass = ([from, to]: Range, [a, b]: Range) => (solarMasses: number) => a + (b - a) * (Math.log(solarMasses / from) / Math.log(to / from));

/**
 * A galaxy's central hole. given: its mass in Suns. Lengths of the disc in horizon radii and of the jet in light-years.
 * A disc up to 30 is well within what the disc's shader draws (OJ 287's is 75), and looks wider on arrival (holePlace).
 * The jet stays within M87's length; a strong one is up to three times as strong, so that it shows from beside its disc.
 */
export const GALAXY_HOLE: Blueprint<
  'discOuter' | 'rate' | 'temperature' | 'turn' | 'jetLength' | 'jetStrength', 'broad-disc' | 'upright-disc' | 'strong-jet' | 'great-disc-jet'
> = {
  salt: 0x6268,
  ranges: {
    discOuter: [10, 30], rate: [0.6, 0.9], temperature: [0.25, 0.9], turn: [0, 1], jetLength: [2000, 13500], jetStrength: [0.02, 0.36],
  },
  // A lighter hole's disc is hotter, and so bluer.
  links: { temperature: byMass([1e6, 1e10], [0.9, 0.25]) },
  variants: {
    'broad-disc': {
      // So heavy that its gas is cooler, and amber.
      rarity: 'unusual', sets: { discOuter: [20, 30], rate: [0.6, 0.9] }, least: 1e9,
      about: 'Imagined: a giant black hole with an unusually wide disc of amber gas.',
    },
    'upright-disc': {
      rarity: 'unusual', sets: { discOuter: [10, 14], rate: [0.6, 0.9], turn: [0, 1] },
      about: 'Imagined: a giant black hole whose disc stands across the plane of its galaxy.',
    },
    'strong-jet': {
      rarity: 'unusual', sets: { discOuter: [10, 14], rate: [0.6, 0.9], jetLength: [10000, 13500], jetStrength: [0.24, 0.32] },
      about: 'Imagined: a giant black hole with an unusually strong jet.',
    },
    'great-disc-jet': {
      rarity: 'striking', sets: { discOuter: [22, 30], rate: [0.7, 0.9], jetLength: [11000, 13500], jetStrength: [0.28, 0.36] },
      about: 'Imagined: a giant black hole with a wide disc of gas and a strong jet.',
    },
  },
};

/** A lone small hole, lit by a little gas so that it can be seen. given: its mass in Suns. */
export const LONE_HOLE: Blueprint<'discOuter' | 'brightness' | 'temperature' | 'tilt' | 'turn', 'lit-lone'> = {
  salt: 0x6c62,
  ranges: { discOuter: [8, 14], brightness: [0.6, 0.75], temperature: [0.75, 0.95], tilt: [0, 1], turn: [0, 1] },
  links: { temperature: byMass([5, 20], [0.95, 0.75]) },
  variants: {
    'lit-lone': {
      rarity: 'unusual', sets: { discOuter: [8, 14], brightness: [0.6, 0.75], tilt: [0, 1], turn: [0, 1] },
      about: 'with a small disc of hot gas',
    },
  },
};

/**
 * An imagined galaxy that is a ring galaxy (imaginedRings.ts, which also says what the values are). Rolled by the bits of
 * the galaxy's own number, which the shader of the far pictures can do too: two variants of each rarity, unusual first.
 * radius: of the outer ring, in galaxy radii. sides: the factor on how far its soft sides reach. off: how far its middle
 * is from the galaxy's. way, leanWay: turns 0..1, the way there and the way it is brighter. lean: by how much. inner: the
 * inner ring's radius as a share of the outer's. spokes: how many.
 */
export const RING_GALAXY: Blueprint<
  'radius' | 'sides' | 'off' | 'way' | 'lean' | 'leanWay' | 'inner' | 'spokes', 'one-ring' | 'offset-ring' | 'twin-rings' | 'spoked-rings'
> = {
  salt: 0x7267,
  ranges: {
    radius: [0.7, 0.82], sides: [0.85, 1.1], off: [0, 0.25], way: [0, 1], lean: [0, 0.75], leanWay: [0, 1], inner: [0.22, 0.3],
    spokes: [8, 13],
  },
  links: {},
  variants: {
    'one-ring': {
      rarity: 'unusual', sets: { off: [0, 0], lean: [0, 0] },
      about: 'Imagined: a ring galaxy, a ring of young stars round an old core.',
    },
    'offset-ring': {
      rarity: 'unusual', sets: { radius: [0.7, 0.73], off: [0.2, 0.25], lean: [0.55, 0.75] },
      about: 'Imagined: a ring galaxy, a knotty blue ring off the middle of a yellow core.',
    },
    'twin-rings': {
      rarity: 'striking', sets: { off: [0.04, 0.12], lean: [0.15, 0.35] },
      about: 'Imagined: a ring galaxy with two rings, one inside the other.',
    },
    'spoked-rings': {
      rarity: 'striking', sets: { off: [0.06, 0.13], lean: [0.2, 0.4] },
      about: 'Imagined: a ring galaxy with two rings and spokes between them.',
    },
  },
};
