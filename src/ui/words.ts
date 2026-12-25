import { isDark } from '../game/lookedAt';
import { KM, LIGHT_YEAR } from '../space/units';
import { isPlace, type Destination, type Place } from '../world/types';
import type { NearestGalaxy } from '../world/whereabouts';

const LIGHT_SPEED = 299792458; // metres per second
const STILL = 500; // metres per second
const SCALES: readonly [number, string][] = [[1e12, ' trillion'], [1e9, ' billion'], [1e6, ' million']];

/** Two or three digits that matter: 1.2, 85, 26,700, 4.0 billion. */
function numberText(value: number): string {
  // Round first, so that 999,999 becomes 1.0 million.
  const rounded = Number(value.toPrecision(3));
  const [size, word] = SCALES.find(([size]) => rounded >= size) ?? [1, ''];
  const digits = rounded / size;
  return (digits < 9.95 ? digits.toFixed(1) : Math.round(digits).toLocaleString('en')) + word;
}

export function distanceText(metres: number): string {
  return metres < 0.1 * LIGHT_YEAR ? `${numberText(metres / KM)} km` : `${numberText(metres / LIGHT_YEAR)} light-years`;
}

/** For the label: how many times faster than really time runs beside a moving place. */
export function timeText(times: number): string {
  const rounded = times < 10 ? Math.round(times) : Number(times.toPrecision(2));
  return rounded <= 1 ? 'Time runs at its real speed.' : `Time runs ${rounded.toLocaleString('en')} times faster.`;
}

/** For the label inside an empty region, where the place named is not what is nearest. */
export const nearestText = ({ metres, imagined }: NearestGalaxy): string =>
  `nearest galaxy ${distanceText(metres)}${imagined ? ', imagined' : ''}`;

/** Empty when almost still. */
export function speedText(metresPerSecond: number): string {
  if (metresPerSecond < STILL) return '';
  if (metresPerSecond < LIGHT_SPEED) return `${numberText(metresPerSecond / KM)} km/s`;
  const times = numberText(metresPerSecond / LIGHT_SPEED).replace(/\.0$/, '');
  return times === '1' ? 'light speed' : `${times} times light speed`;
}

const ORIGINS = { catalogue: 'Real', handcrafted: 'Real place, drawn by us', imagined: 'Imagined' } as const;
export const originText = (place: Place): string => ORIGINS[place.origin];

/** The same in one word, for the list. */
export const originMark = (place: Destination): string => (place.origin === 'imagined' ? 'Imagined' : 'Real');

/** A name in the middle of a sentence. */
export const nameInside = (place: Destination): string =>
  (isPlace(place) && isDark(place) ? 'something unseen' : place.name.replace(/^The /, 'the '));
