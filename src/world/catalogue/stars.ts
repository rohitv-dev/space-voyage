import { starRadius } from '../../physics/stars';
import { SOLAR_RADIUS } from '../../space/units';
import { add, type Vec3 } from '../../space/vec3';
import { heatOf, luminosityOf } from '../brightness';
import { handcrafted, milkyWayFrame, sunPosition } from '../handcrafted';
import { starTint } from '../imagined';
import { starFrame } from '../solarSystem';
import { STAR_SIZES } from '../starCells';
import { hotStar } from '../starLook';
import type { CatalogueEntry, Place } from '../types';
import { CatalogueBlocks } from './blocks';
import { NameIndex, type Reading } from './names';
import type { StarCatalogue } from './read';
import { RealObjects } from './real';
import { decodeSpectrum } from './spectral';

/** Always in the list of destinations. */
const FEATURED = ['Sirius', 'Betelgeuse', 'Rigel', 'Polaris', 'Alcyone'];
/** Without the stars placed by hand instead (Place.hip, Place.hd), as the list stands by now. */
function withoutByHand(all: StarCatalogue): StarCatalogue {
  const BY_HAND = new Set(handcrafted.places().flatMap(({ hip }) => hip ?? []));
  const BY_HAND_HD = new Set(handcrafted.places().flatMap(({ hd }) => hd ?? []));
  const keep: number[] = [];
  for (let i = 0; i < all.count; i++) if (!BY_HAND.has(all.hip[i]) && !BY_HAND_HD.has(all.hd[i])) keep.push(i);
  const pick = <T extends Float32Array | Uint32Array | Uint8Array>(from: T, each = 1): T => {
    const into = new (from.constructor as new (length: number) => T)(keep.length * each);
    keep.forEach((i, n) => into.set(from.subarray(each * i, each * (i + 1)), each * n));
    return into;
  };
  return {
    count: keep.length, at: pick(all.at, 3), magnitude: pick(all.magnitude), colour: pick(all.colour), id: pick(all.id),
    hip: pick(all.hip), hd: pick(all.hd), uncertain: pick(all.uncertain), spectrum: pick(all.spectrum), names: all.names,
  };
}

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
  readonly catalogue: StarCatalogue;

  constructor(all: StarCatalogue) {
    const catalogue = withoutByHand(all);
    const { count, at, magnitude, colour, id, names } = catalogue;
    const luminosity = new Float32Array(count);
    for (let i = 0; i < count; i++) luminosity[i] = luminosityOf(magnitude[i]);
    const blocks = new CatalogueBlocks({
      count, at, origin: sunPosition.offset, brightness: luminosity, keys: id,
      kind: (i, into, start) => { into[start] = heatOf(colour[i]); },
    }, STAR_SIZES);
    const seen = (i: number) => luminosity[i] / (at[3 * i] ** 2 + at[3 * i + 1] ** 2 + at[3 * i + 2] ** 2);
    super(blocks, new NameIndex(count, (i) => names.get(id[i]), seen, numbered(catalogue)), FEATURED);
    this.catalogue = catalogue;
    this.luminosity = luminosity;
  }

  /**
   * Whether any is within so many light-years of a spot, measured from the Milky Way's centre. From the whole catalogue,
   * not only what shows. It looks at every star, so not for every frame.
   */
  anyWithin([x, y, z]: Vec3, distance: number): boolean {
    const { at, count } = this.catalogue, [sx, sy, sz] = sunPosition.offset;
    for (let i = 0; i < count; i++) {
      if ((sx + at[3 * i] - x) ** 2 + (sy + at[3 * i + 1] - y) ** 2 + (sz + at[3 * i + 2] - z) ** 2 < distance ** 2) return true;
    }
    return false;
  }

  /** The best name of a star, then the rest. */
  private namesOf(i: number): string[] {
    const { id, hd, hip, names } = this.catalogue;
    const numbers = [hd[i] ? `HD ${hd[i]}` : '', hip[i] ? `HIP ${hip[i]}` : ''].filter(Boolean);
    return [...(names.get(id[i]) ?? []), ...numbers, `HYG ${id[i]}`];
  }

  /** Its look and radius, if it is one drawn in detail. */
  private detailed(i: number): ReturnType<typeof hotStar> {
    const { magnitude, colour, id, uncertain, spectrum } = this.catalogue;
    return hotStar({ magnitude: magnitude[i], colour: colour[i], spectrum: decodeSpectrum(spectrum[i]), seed: id[i], uncertain: !!uncertain[i] });
  }

  protected entry(i: number): CatalogueEntry {
    const { at, magnitude, colour, id } = this.catalogue;
    const [name, ...aliases] = this.namesOf(i);
    const from: Vec3 = [at[3 * i], at[3 * i + 1], at[3 * i + 2]];
    return {
      name, aliases, origin: 'catalogue', position: { frame: milkyWayFrame, offset: add(sunPosition.offset, from) },
      radius: (this.detailed(i)?.radius ?? starRadius(magnitude[i], colour[i])) * SOLAR_RADIUS, closest: 1.3, catalogue: { kind: 'star', key: id[i] },
    };
  }

  place(key: number | string): Place {
    const i = this.blocks.indexOf(key), entry = this.entry(i), found = this.blocks.found(key)!;
    const guessed = this.catalogue.uncertain[i], look = this.detailed(i)?.look;
    return {
      ...entry, position: starFrame(entry.position), arrival: { distance: 6, elevation: 0.1 },
      about: guessed ? 'A real star. Its distance is uncertain, and its surface imagined.' : 'A real star. Its surface is imagined.',
      body: {
        kind: 'star', colour: starTint(heatOf(this.catalogue.colour[i])), seed: this.catalogue.id[i],
        glow: { luminosity: this.luminosity[i], reach: found.reach }, look,
      },
    };
  }
}
