import { starRadius } from '../../physics/stars';
import { add, type Vec3 } from '../../space/vec3';
import { plain, type Searchable } from '../../ui/search';
import { heatOf, luminosityOf } from '../brightness';
import { milkyWayFrame, sunPosition } from '../handcrafted';
import { starTint } from '../imagined';
import { starFrame } from '../solarSystem';
import { STAR_SIZES } from '../starCells';
import type { CatalogueEntry, Place } from '../types';
import { CatalogueBlocks } from './blocks';
import { NameIndex } from './names';
import type { StarCatalogue } from './read';

const SOLAR_RADIUS = 6.957e8; // metres
/** Always in the list of destinations. */
const FEATURED = ['Sirius', 'Betelgeuse', 'Rigel', 'Polaris', 'Alcyone'];

/** The real stars: in blocks to draw and search, with their names, and as places once chosen. */
export class RealStars implements Searchable {
  readonly blocks: CatalogueBlocks;
  private readonly names: NameIndex;
  readonly featured: readonly CatalogueEntry[];
  private readonly luminosity: Float32Array;

  constructor(readonly catalogue: StarCatalogue) {
    const { count, at, magnitude, colour, id } = catalogue;
    const luminosity = this.luminosity = new Float32Array(count);
    for (let i = 0; i < count; i++) luminosity[i] = luminosityOf(magnitude[i]);
    this.blocks = new CatalogueBlocks({
      count, at, origin: sunPosition.offset, brightness: luminosity, keys: id,
      kind: (i, into, start) => { into[start] = heatOf(colour[i]); },
    }, STAR_SIZES);
    this.names = new NameIndex(catalogue, (i) => luminosity[i] / (at[3 * i] ** 2 + at[3 * i + 1] ** 2 + at[3 * i + 2] ** 2));
    this.featured = FEATURED.map((name) => this.byName(name)).filter((one) => !!one);
  }

  /** The best name of a star, then the rest. */
  private namesOf(i: number): string[] {
    const { id, hd, hip, names } = this.catalogue;
    const numbers = [hd[i] ? `HD ${hd[i]}` : '', hip[i] ? `HIP ${hip[i]}` : ''].filter(Boolean);
    return [...(names.get(id[i]) ?? []), ...numbers, `HYG ${id[i]}`];
  }

  private entry(i: number): CatalogueEntry {
    const { at, magnitude, colour, id } = this.catalogue;
    const [name, ...aliases] = this.namesOf(i);
    const from: Vec3 = [at[3 * i], at[3 * i + 1], at[3 * i + 2]];
    return {
      name, aliases, origin: 'catalogue', position: { frame: milkyWayFrame, offset: add(sunPosition.offset, from) },
      radius: starRadius(magnitude[i], colour[i]) * SOLAR_RADIUS, closest: 1.3, catalogue: { kind: 'star', key: id[i] },
    };
  }

  /** A star as a place to visit, with frames of its own. */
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

  /** The star of just this name or number, if any. */
  byName(name: string): CatalogueEntry | undefined {
    const [best] = this.names.find(plain(name), 1);
    return best?.score === 0 ? this.entry(best.index) : undefined;
  }

  find(query: string, most: number) {
    return this.names.find(query, most).map(({ index, score }) => ({ entry: this.entry(index), score }));
  }
}
