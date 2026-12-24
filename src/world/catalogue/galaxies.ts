import { MEGAPARSEC } from '../../space/units';
import { add, type Vec3 } from '../../space/vec3';
import { galaxyLuminosityOf } from '../brightness';
import { GALAXY_SIZES } from '../galaxyCells';
import { smooth, type GalaxyShape } from '../galaxyShape';
import { sunInUniverse, universe } from '../handcrafted';
import { GALAXY_ARRIVAL, galaxyFrame, galaxyHash, type GalaxyKind } from '../imagined';
import { mixSeed, seededRandom } from '../random';
import type { CatalogueEntry, Place } from '../types';
import { CatalogueBlocks } from './blocks';
import { NameIndex, type Reading } from './names';
import type { GalaxyCatalogue } from './read';
import { RealObjects } from './real';

/** Always in the list of destinations. */
const FEATURED = ['Andromeda Galaxy', 'Triangulum Galaxy', 'Large Magellanic Cloud', 'Whirlpool Galaxy', 'Sombrero Galaxy', 'M87'];
/** Visited galaxies hand over from their sprites without shifting, so their blocks are smaller than the stars'. */
const TIGHT = 8;

/** Messier, NGC and IC numbers, however they are spaced or padded, as the names have them. */
const numbered: Reading = (query) => {
  const messier = /^(?:m|messier) ?0*(\d+)$/.exec(query), other = /^(ngc|ic) ?0*(\d+)$/.exec(query);
  if (messier) return { words: `m${messier[1]}`, exactly: true };
  return other ? { words: `${other[1]} ${other[2]}`, exactly: true } : { words: query };
};

/** The kind of a galaxy by its Hubble stage. */
export const kindOfStage = (stage: number): GalaxyKind => (stage <= -1 ? 'round' : stage < 8 ? 'spiral' : 'small');

/** The shader knows the own number in 256 steps. These give each kind, see galaxyKind. */
const STEPS: Readonly<Record<GalaxyKind, readonly [number, number]>> = { spiral: [0, 154], round: [154, 218], small: [218, 256] };

/** Whether the colour that galaxyTint (render/cells/web.wgsl.ts) gives an own number suits a stage. */
export function tintSuits(own: number, stage: number): boolean {
  const pick = galaxyHash(3, 7, own);
  const orange = own < 0.85 && pick < 0.22, blue = own >= 0.85 || (pick > 0.86 && own < 0.6);
  if (stage <= 2) return !blue;
  return stage < 5 || !orange;
}

/** A number made from a key, which lasts as the key does. */
const numberOf = (key: string) => mixSeed(...[...key].map((letter) => letter.charCodeAt(0)));

/** The own number of a real galaxy, which picks its kind and colour in the shader. */
export function ownOf(key: string, stage: number): number {
  const [from, to] = STEPS[kindOfStage(stage)];
  const fitting: number[] = [];
  for (let step = from; step < to; step++) if (tintSuits((step + 0.5) / 256, stage)) fitting.push((step + 0.5) / 256);
  return fitting[numberOf(key) % fitting.length];
}

/** Irregular galaxies: the least pitch and disc length, and how much more by the key; the length of a bar, if any. */
const IRREGULAR = { pitch: [0.7, 0.2], disc: [0.26, 0.04], bar: 0.18 } as const;

/**
 * The shape of a real galaxy's volume, from what is known of it. A spiral's arms are as many as its sprite shows. An
 * irregular one, as the Large Magellanic Cloud, has a single arm wound wide open, and its bar if it has one.
 */
export function realShape(key: string, stage: number, bar: number): GalaxyShape {
  const own = ownOf(key, stage), kind = kindOfStage(stage), random = seededRandom(mixSeed(numberOf(key), 1));
  const seed = Math.floor(random() * 1000);
  if (kind === 'round') return { seed, arms: 0, pitch: 0.3, turn: 0, disc: 0.1, thickness: 0.1, bulge: 0.16 + 0.08 * random(), bar: 0 };
  if (kind === 'small') {
    return {
      seed, arms: 1, pitch: IRREGULAR.pitch[0] + IRREGULAR.pitch[1] * random(), turn: random() * 6.28,
      disc: IRREGULAR.disc[0] + IRREGULAR.disc[1] * random(), thickness: 0.05, bulge: 0.01, bar: bar ? IRREGULAR.bar : 0,
    };
  }
  const late = Math.min(1, Math.max(0, stage / 7)); // 0 early spirals, 1 late ones
  return {
    seed, arms: 2 + Math.floor(galaxyHash(1, 5, own) * 2.999), pitch: 0.2 + 0.22 * late + 0.03 * random(), turn: random() * 6.28,
    disc: 0.2 + 0.08 * random(), thickness: 0.014, bulge: 0.075 - 0.05 * smooth(0, 1, late), bar: [0, 0.1, 0.18][bar],
  };
}

function aboutOf(stage: number, uncertain: number, measured: number): string {
  const kind = kindOfStage(stage);
  const what = kind === 'spiral' ? 'A real spiral galaxy. Its arms and stars are imagined.'
    : kind === 'small' ? 'A real irregular galaxy. Its shape and stars are imagined.'
      : `A real ${stage <= -4 ? 'elliptical' : 'lenticular'} galaxy. Its stars are imagined.`;
  if (uncertain) return `${what} Its distance is uncertain.`;
  return measured ? what : `${what} Its distance is estimated from its redshift.`;
}

/** The real galaxies, in megaparsecs. */
export class RealGalaxies extends RealObjects {
  constructor(readonly catalogue: GalaxyCatalogue) {
    const { count, at, magnitude, radius, axis, stage, keys, names } = catalogue;
    const luminosity = new Float32Array(count);
    for (let i = 0; i < count; i++) luminosity[i] = galaxyLuminosityOf(magnitude[i]);
    const blocks = new CatalogueBlocks({
      count, at, origin: sunInUniverse, brightness: luminosity, keys,
      // As the imagined ones: radius, then height and turn of the axis (see galaxyAxis), and the own number.
      kind: (i, into, start) => {
        const turn = Math.atan2(axis[3 * i + 2], axis[3 * i]) / (2 * Math.PI);
        into.set([radius[i], Math.max(-1, Math.min(1, axis[3 * i + 1])), turn < 0 ? turn + 1 : turn, ownOf(keys[i], stage[i])], start);
      },
    }, GALAXY_SIZES, TIGHT);
    const seen = (i: number) => luminosity[i] / (at[3 * i] ** 2 + at[3 * i + 1] ** 2 + at[3 * i + 2] ** 2);
    super(blocks, new NameIndex(count, (i) => names[i], seen, numbered), FEATURED);
  }

  protected entry(i: number): CatalogueEntry {
    const { at, radius, keys, names } = this.catalogue;
    const [name = keys[i], ...aliases] = names[i];
    const from: Vec3 = [at[3 * i], at[3 * i + 1], at[3 * i + 2]];
    return {
      name, aliases, origin: 'catalogue', position: { frame: universe, offset: add(sunInUniverse, from) },
      radius: radius[i] * MEGAPARSEC, closest: 0, catalogue: { kind: 'galaxy', key: keys[i] },
    };
  }

  place(key: number | string): Place {
    const i = this.blocks.indexOf(key), entry = this.entry(i), { axis, radius, stage, bar, keys, uncertain, measured } = this.catalogue;
    return {
      ...entry, position: galaxyFrame(entry.position, radius[i]), arrival: GALAXY_ARRIVAL,
      axis: [axis[3 * i], axis[3 * i + 1], axis[3 * i + 2]], about: aboutOf(stage[i], uncertain[i], measured[i]),
      galaxy: realShape(keys[i], stage[i], bar[i]),
    };
  }
}
