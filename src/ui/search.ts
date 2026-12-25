import type { Destination } from '../world/types';
import { matchNames, plain, type Searchable } from '../world/matching';

type Named = { readonly name: string; readonly aliases?: readonly string[] };
const namesOf = (places: readonly Named[]) => places.map((place) => [place.name, ...(place.aliases ?? [])].map(plain));

/** The places that a typed name may mean, best first, at most `most`. With nothing typed, all of them. */
export function searchPlaces<T extends Named>(query: string, places: readonly T[], most = 30): T[] {
  const wanted = plain(query);
  if (!wanted) return [...places];
  return matchNames(wanted, namesOf(places), most).map(({ index }) => places[index]);
}

const keyOf = ({ catalogue }: Destination) => catalogue && `${catalogue.kind}:${catalogue.key}`;

/** The list as it stands before anything is typed: the places, and the featured objects not among them. */
export function listed(places: readonly Destination[], catalogue?: Searchable): Destination[] {
  const there = new Set(places.map(keyOf));
  return [...places, ...(catalogue?.featured.filter((one) => !there.has(keyOf(one))) ?? [])];
}

/**
 * As searchPlaces, over the listed places and the whole catalogue. Of equally good matches the listed come first. None
 * is given twice.
 */
export function searchAll(query: string, places: readonly Destination[], catalogue?: Searchable, most = 30): Destination[] {
  const wanted = plain(query);
  if (!wanted) return listed(places, catalogue);
  const short = listed(places, catalogue);
  const all = matchNames(wanted, namesOf(short), most).map(({ index, score }) => ({ entry: short[index], score }));
  // One that is listed is given as it is listed, even where the catalogue matched it better.
  const known = new Map(short.map((one) => [keyOf(one), one]));
  known.delete(undefined);
  all.push(...(catalogue?.find(wanted, most) ?? []).map(({ entry, score }) => ({ entry: known.get(keyOf(entry)) ?? entry, score })));
  all.sort((a, b) => a.score - b.score); // stable, so the listed stay first
  const given = new Set<string>();
  return all.map(({ entry }) => entry).filter((entry) => {
    const key = keyOf(entry);
    if (!key) return true;
    const first = !given.has(key);
    given.add(key);
    return first;
  }).slice(0, most);
}
