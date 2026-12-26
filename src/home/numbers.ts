/** The clock, the travel line and the Sun's faintness, as numbers and words. Nothing here knows of the page. */
import { onScreen, type Aim } from '../render/view';
import { DEGREE, LIGHT_YEAR, PARSEC } from '../space/units';
import { distanceText } from '../ui/words';
import { dot, type Vec3 } from '../space/vec3';

/** Metres a second. */
export const LIGHT = 299792458;
const YEAR = LIGHT_YEAR / LIGHT; // seconds, a Julian year

/** Unit and its length in seconds. */
const UNITS = [
  ['second', 1], ['minute', 60], ['hour', 3600], ['day', 86400], ['year', YEAR],
  ['thousand years', 1e3 * YEAR], ['million years', 1e6 * YEAR], ['billion years', 1e9 * YEAR],
] as const;

/** A time in the largest unit that it fills, with one decimal under ten. */
export function duration(seconds: number): string {
  for (let i = 0; ; i++) {
    const [unit, length] = UNITS[i], value = seconds / length;
    const rounded = value < 9.95 ? Math.round(value * 10) / 10 : Math.round(value);
    const next = UNITS[i + 1];
    // By the rounded number, so that 59.99 seconds is a minute and not "60 seconds".
    if (next && rounded * length >= next[1] * (1 - 1e-9)) continue;
    const number = rounded.toLocaleString('en-US');
    if (i > 4) return `${number} ${unit}`; // "1 thousand years"
    return `${number} ${unit}${rounded === 1 ? '' : 's'}`;
  }
}

/** Seconds of light under which the ship is at home. */
const HOME = 0.1;

export const clockText = (metres: number): string =>
  (metres / LIGHT < HOME ? 'You are home' : `Light from here reaches home in ${duration(metres / LIGHT)}`);

/**
 * The most that light speed can be multiplied by, as a power of ten. At 10^15 the ship passes 32 million light-years a
 * second: the next galaxies in under a second, 3C 273 in about a minute. A tenth of that would take a quarter of an
 * hour to it, and ten times that would cross everything there is to see in no time.
 */
export const TOP_EXPONENT = 15;

/** Multiples of light speed in words: 10,000, 1 million, 1,000 trillion. Three digits that matter, two under 10. */
export function multipleText(times: number): string {
  const rounded = Number(times.toPrecision(times < 10 ? 2 : 3));
  const [size, word] = ([[1e12, ' trillion'], [1e9, ' billion'], [1e6, ' million']] as const).find(([size]) => rounded >= size) ?? [1, ''];
  return (rounded / size).toLocaleString('en-US') + word;
}

/** A thing that moves by less than a degree in this many seconds of light speed does not seem to move. */
const STILL_AFTER = 5;

/**
 * What to say at light speed when nothing near will seem to move, or nothing. metres: to the nearest thing. speed: of
 * the ship, in metres a second. Above light speed the distance is told as a distance, not as light's time over it.
 */
export function travelText(metres: number, noun: string, speed = LIGHT): string {
  const seconds = (metres * Math.sin(DEGREE)) / speed;
  if (!(seconds > STILL_AFTER) || !Number.isFinite(seconds)) return '';
  const away = speed > LIGHT * 1.001 ? distanceText(metres) : duration(metres / LIGHT);
  return `Nothing here will seem to move for about ${duration(seconds)}. The nearest ${noun} is ${away} away.`;
}

/** The faintest the eye sees, as an apparent magnitude. */
export const NAKED_EYE = 6.2;
export const SUN_MAGNITUDE = 4.83;
export const MILKY_WAY_MAGNITUDE = -20.9;

export const apparentMagnitude = (absolute: number, metres: number): number => absolute + 5 * Math.log10(metres / (10 * PARSEC));

export const tooFaint = (absolute: number, metres: number): boolean => apparentMagnitude(absolute, metres) > NAKED_EYE;

/** How strongly the marker shows: dimmer with distance, never gone. */
export const markOpacity = (metres: number): number => Math.max(0.35, Math.min(0.85, 0.85 - 0.06 * Math.log10(metres / LIGHT_YEAR)));

export const SUN_FAINT = 'The Sun is now too faint to see with your eyes';
export const GALAXY_FAINT = 'The whole Milky Way is now too faint to see with your eyes';

/** What has been said of the Sun and the galaxy fading, each once a visit. */
export class Faintness {
  private sunSaid = false;
  private galaxySaid = false;

  /** canSay: the line can be read now; otherwise it waits. sun, galaxy: metres to each. */
  frame(sun: number, galaxy: number, canSay: boolean): { hollow: boolean; galaxy: boolean; say?: string } {
    const hollow = tooFaint(SUN_MAGNITUDE, sun), gone = tooFaint(MILKY_WAY_MAGNITUDE, galaxy);
    let say: string | undefined;
    if (canSay && gone && !this.galaxySaid) {
      // A jump past both says only this one.
      this.sunSaid = this.galaxySaid = true;
      say = GALAXY_FAINT;
    } else if (canSay && hollow && !this.sunSaid) {
      this.sunSaid = true;
      say = SUN_FAINT;
    }
    return { hollow, galaxy: gone, say };
  }
}

/** Metres within which the Sun on screen needs no marker: in its own system it is plain to see. */
export const IN_SYSTEM = 200 * 1.495978707e11;

/**
 * Where on the window the marker stands: over what it marks, or else at the edge towards it, also from behind.
 * way: from the camera. inset: pixels the edge marker keeps from the window's edge.
 */
export function markerSpot(aim: Aim, way: Vec3, width: number, height: number, inset: number): { x: number; y: number; edge: boolean } {
  const seen = onScreen(aim, way, width, height);
  if (seen && seen.x >= inset && seen.y >= inset && seen.x <= width - inset && seen.y <= height - inset) return { ...seen, edge: false };
  let x = dot(way, aim.right), y = -dot(way, aim.up);
  // Straight behind: down.
  if (Math.hypot(x, y) <= 1e-9 * Math.hypot(...way)) { x = 0; y = 1; }
  const reach = Math.min((width / 2 - inset) / Math.abs(x), (height / 2 - inset) / Math.abs(y));
  return { x: width / 2 + x * reach, y: height / 2 + y * reach, edge: true };
}
