import { starRadius } from '../../physics/stars';
import { add, type Vec3 } from '../../space/vec3';
import { heatOf, luminosityOf } from '../brightness';
import { milkyWayFrame, sunPosition } from '../handcrafted';
import { starTint } from '../imagined';
import { starFrame } from '../solarSystem';
import { STAR_SIZES } from '../starCells';
import type { CatalogueEntry, Place } from '../types';
import { CatalogueBlocks } from './blocks';
import { NameIndex, type Reading } from './names';
import type { StarCatalogue } from './read';
import { RealObjects } from './real';

const SOLAR_RADIUS = 6.957e8; // metres
/** Always in the list of destinations. */
const FEATURED = ['Sirius', 'Betelgeuse', 'Rigel', 'Polaris', 'Alcyone'];
/** A catalogue number, as typed: HD, HIP or the source's own. */
const NUMBER = /^(hd|hip|hyg) ?(\d+)$/;

const numbered = (stars: StarCatalogue): Reading => (query) => {
  const number = NUMBER.exec(query);
  if (!number) return { words: query };
  const list = { hd: stars.hd, hip: stars.hip, hyg: stars.id }[number[1] as 'hd' | 'hip' | 'hyg'];
  const value = Number(number[2]), row = value > 0 ? list.indexOf(value) : -1;
  return row < 0 ? [] : [{ index: row, score: 0 }];
};

/** The real stars. */
export class RealStars extends RealObjects {
  private readonly luminosity: Float32Array;

  constructor(readonly catalogue: StarCatalogue) {
    const { count, at, magnitude, colour, id, names } = catalogue;
    const luminosity = new Float32Array(count);
    for (let i = 0; i < count; i++) luminosity[i] = luminosityOf(magnitude[i]);
    const blocks = new CatalogueBlocks({
      count, at, origin: sunPosition.offset, brightness: luminosity, keys: id,
      kind: (i, into, start) => { into[start] = heatOf(colour[i]); },
    }, STAR_SIZES);
    const seen = (i: number) => luminosity[i] / (at[3 * i] ** 2 + at[3 * i + 1] ** 2 + at[3 * i + 2] ** 2);
    super(blocks, new NameIndex(count, (i) => names.get(id[i]), seen, numbered(catalogue)), FEATURED);
    this.luminosity = luminosity;
  }

  /** The best name of a star, then the rest. */
  private namesOf(i: number): string[] {
    const { id, hd, hip, names } = this.catalogue;
    const numbers = [hd[i] ? `HD ${hd[i]}` : '', hip[i] ? `HIP ${hip[i]}` : ''].filter(Boolean);
    return [...(names.get(id[i]) ?? []), ...numbers, `HYG ${id[i]}`];
  }

  protected entry(i: number): CatalogueEntry {
    const { at, magnitude, colour, id } = this.catalogue;
    const [name, ...aliases] = this.namesOf(i);
    const from: Vec3 = [at[3 * i], at[3 * i + 1], at[3 * i + 2]];
    return {
      name, aliases, origin: 'catalogue', position: { frame: milkyWayFrame, offset: add(sunPosition.offset, from) },
      radius: starRadius(magnitude[i], colour[i]) * SOLAR_RADIUS, closest: 1.3, catalogue: { kind: 'star', key: id[i] },
    };
  }

  place(key: number | string): Place {
    const i = this.blocks.indexOf(key), entry = this.entry(i), found = this.blocks.found(key)!;
    const guessed = this.catalogue.uncertain[i];
    return {
      ...entry, position: starFrame(entry.position), arrival: { distance: 6, elevation: 0.1 },
      about: guessed ? 'A real star. Its distance is uncertain, and its surface imagined.' : 'A real star. Its surface is imagined.',
      body: {
        kind: 'star', colour: starTint(heatOf(this.catalogue.colour[i])), seed: this.catalogue.id[i],
        glow: { luminosity: this.luminosity[i], reach: found.reach },
      },
    };
  }
}
