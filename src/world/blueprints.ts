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

/**
 * An imagined nebula (imaginedNebulae.ts, which also says how one is drawn), in the manner of MyCn18, the Hourglass
 * (NASA/ESA Hubble), Mz 3 and Hubble 5 (NASA/ESA Hubble) and the spiral round LL Pegasi (ESA/Hubble). One cell of space rolls it. size:
 * light-years, small enough that it shows only from near. waist: the hourglass's, in sizes. flare: the slope of its
 * walls far out. rings: how close the rings on them stand. spread: the two lobes' shape, from round (0) to broad
 * butterfly wings (1). tilt, turn: which way its axis points, both 0..1.
 */
export const NEBULA: Blueprint<
  'size' | 'waist' | 'flare' | 'rings' | 'spread' | 'tilt' | 'turn', 'hourglass' | 'two-lobes' | 'spiral-shell'
> = {
  salt: 0x6e62,
  ranges: {
    size: [0.25, 0.5], waist: [0.06, 0.1], flare: [0.4, 0.55], rings: [9, 12], spread: [0, 1], tilt: [0, 1], turn: [0, 1],
  },
  links: {},
  variants: {
    'hourglass': {
      rarity: 'striking', sets: { size: [0.35, 0.5], waist: [0.06, 0.1], flare: [0.4, 0.55], rings: [9, 12], tilt: [0, 1], turn: [0, 1] },
      about: 'Imagined: an hourglass nebula, two ringed cups of glowing gas from a dying star.',
    },
    'two-lobes': {
      rarity: 'unusual', sets: { size: [0.3, 0.5], spread: [0, 1], tilt: [0, 1], turn: [0, 1] },
      about: 'Imagined: a nebula of two wide lobes of gas, thrown off by a dying star.',
    },
    'spiral-shell': {
      rarity: 'unusual', sets: { size: [0.25, 0.4], tilt: [0, 1], turn: [0, 1] },
      about: 'Imagined: a spiral of gas and dust, wound by an old star and its unseen companion.',
    },
  },
};

/**
 * An imagined young star's disc (imaginedDiscs.ts), in the manner of HL Tau and TW Hydrae (ESO/ALMA) and PDS 70 (ESO).
 * size: the disc's unit in au; it reaches about 1.2 of them. gap: where the outer ring begins, in units. rings: how many
 * to a unit. orbit, angle: where a planet forms, in units and turns. tilt, turn: which way its axis points, both 0..1.
 */
export const YOUNG_DISC: Blueprint<
  'size' | 'gap' | 'rings' | 'orbit' | 'angle' | 'tilt' | 'turn', 'ringed-disc' | 'wide-gap' | 'forming-planet'
> = {
  salt: 0x7964,
  ranges: {
    size: [50, 90], gap: [0.55, 0.65], rings: [4, 7], orbit: [0.28, 0.42], angle: [0, 1], tilt: [0, 1], turn: [0, 1],
  },
  links: {},
  variants: {
    'ringed-disc': {
      rarity: 'unusual', sets: { size: [50, 90], rings: [4, 7], tilt: [0, 1], turn: [0, 1] },
      about: 'Imagined: a young star in a disc of gas and dust, cut into rings by dark gaps.',
    },
    'wide-gap': {
      rarity: 'unusual', sets: { size: [50, 90], gap: [0.55, 0.65], tilt: [0, 1], turn: [0, 1] },
      about: 'Imagined: a young star with a small inner disc, a wide gap and a broad ring of dust.',
    },
    'forming-planet': {
      rarity: 'striking', sets: { size: [60, 90], gap: [0.55, 0.65], orbit: [0.28, 0.42], angle: [0, 1], tilt: [0, 1], turn: [0, 1] },
      about: 'Imagined: a young star with a ring of dust, and a planet still forming in the gap inside it.',
    },
  },
};

/**
 * An imagined close pair of stars (imaginedPairs.ts), in the manner of ESO's artist's impressions of a "vampire" pair
 * (eso1230) and of the touching pair VFTS 352 (eso1540), and of Hercules X-1. Lengths in the distance between the two.
 * donor: the radius of the imagined star, which is drawn out. tip: how far it reaches towards its partner, in its
 * radii. receiver: the radius of a small partner. ring: of the disc round it. partner: the radius of a large one, in the
 * donor's. period: seconds of play to go round. phase: where it starts, tilt and turn: the orbit's pole, all 0..1.
 */
export const PAIRED_STARS: Blueprint<
  'donor' | 'tip' | 'receiver' | 'ring' | 'partner' | 'period' | 'tilt' | 'turn' | 'phase', 'feeding-pair' | 'contact-pair' | 'disc-pair'
> = {
  salt: 0x7072,
  ranges: {
    donor: [0.34, 0.42], tip: [1.3, 1.45], receiver: [0.05, 0.09], ring: [0.22, 0.3], partner: [0.75, 0.95], period: [90, 180],
    tilt: [0, 1], turn: [0, 1], phase: [0, 1],
  },
  links: {},
  variants: {
    'feeding-pair': {
      rarity: 'unusual',
      sets: { donor: [0.34, 0.42], tip: [1.3, 1.45], receiver: [0.05, 0.09], period: [90, 180], tilt: [0, 1], turn: [0, 1], phase: [0, 1] },
      about: 'Imagined: a close pair of stars; one is drawn out, and its gas streams onto its small, hot partner.',
    },
    'contact-pair': {
      rarity: 'unusual', sets: { tip: [1.4, 1.45], partner: [0.75, 0.95], period: [90, 180], tilt: [0, 1], turn: [0, 1], phase: [0, 1] },
      about: 'Imagined: two stars so close that they are drawn out and touch.',
    },
    'disc-pair': {
      rarity: 'striking',
      sets: {
        donor: [0.34, 0.42], tip: [1.3, 1.45], receiver: [0.05, 0.07], ring: [0.22, 0.3], period: [90, 180], tilt: [0, 1], turn: [0, 1], phase: [0, 1],
      },
      about: 'Imagined: a drawn-out star that feeds a disc of hot gas round its small partner.',
    },
  },
};
