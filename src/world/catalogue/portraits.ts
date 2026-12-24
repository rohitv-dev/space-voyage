/**
 * Galaxies with looks of their own, after their photos, by catalogue key. Only looks: place, size and tilt stay the
 * catalogue's. Lengths are in galaxy radii.
 */
import type { Companion, GalaxyShape } from '../galaxyShape';
import type { GalaxyKind } from '../imagined';

type Colour = readonly [number, number, number];

/** The numbers of a portrait's small picture, fitted to its volume (tests/galaxy.test.ts). Pairs: brightness and width. */
export interface SmallPicture {
  /** A sharp middle and a broad round glow, of the flatness below. */
  readonly middle: readonly [number, number];
  readonly body: readonly [number, number];
  /** The flat disc. */
  readonly disc: readonly [number, number];
  /** Flatness of the glow seen edge-on, and how much brighter it then is. */
  readonly thin: number;
  readonly gain: number;
  readonly inner: Colour;
  readonly outer: Colour;
  /** The dust ring: radius, half width, and how dark. */
  readonly ring: readonly [number, number, number];
}

export interface Portrait {
  readonly key: string;
  readonly kind: GalaxyKind;
  readonly shape: GalaxyShape;
  /** How many radii off a flight ends, on the line from the Sun. */
  readonly distance: number;
  readonly small: SmallPicture;
  /** Two galaxies that touch. The host's volume draws both: the satellite is a glow at its place in the catalogue. */
  readonly pair?: { readonly host: string; readonly satellite: string };
}

const M51 = { host: 'NGC5194', satellite: 'NGC5195' };
/** NGC5195's glow, in its own radii. Where it lies and which way its dust faces come from the catalogue. */
export const M51_GLOW: Companion = { at: [0, 0, 0], size: 0.11, ownSize: 0.11, toward: [1, 0, 0], side: [0, 0, 1], light: 2.8, dust: 1.5 };

/** The place of each in this list is the number its small picture goes by, so add at the end. */
export const PORTRAITS: readonly Portrait[] = [
  {
    key: 'NGC4594', // the Sombrero
    kind: 'spiral',
    shape: {
      seed: 594, arms: 2, pitch: 0.1, turn: 0, disc: 0.25, thickness: 0.008, bulge: 0.038, bar: 0, armed: 0, dust: 0.08, young: 0.05,
      ring: { radius: 0.77, width: 0.03, dust: 1.9, young: 0.075, fade: [-0.75, -0.5, 0.3, 0.9], fine: 1, wander: 0.3, tall: 0.8 }, halo: { size: 0.2, light: 0.076 }, flatness: 1.2, pale: 1, glow: 0.55, core: 10, edge: [0.65, 0.88],
    },
    distance: 1.85,
    small: {
      middle: [0.756, 0.04], body: [0.374, 0.181], disc: [0.049, 0.695], thin: 0.668, gain: 1.115, inner: [1, 0.836, 0.684], outer: [1, 0.931, 0.915],
      ring: [0.775, 0.03, 0.5],
    },
  },
  {
    key: 'NGC5128', // Centaurus A
    kind: 'round',
    shape: {
      seed: 128, arms: 0, pitch: 0.3, turn: 0, disc: 0.001, thickness: 0.016, bulge: 0.06, bar: 0, armed: 0, young: 0, pink: 0.85,
      // The dust disc is warped: its tip against the catalogue's plane, after the measured rings (Quillen 2010), eased to
      // two thirds so that the band looks as in photos. The
      // middle stays free of dust, for a black hole.
      ring: {
        radius: 0.155, width: 0.105, dust: 4, young: 0.45, fade: [-1.15, -0.7, 0.4, 3.3], lit: 0.45, rim: 1.4, torn: 1,
        bend: { x: [0.011, -0.077, 0.163], z: [-0.098, -0.059, 0.604] },
      },
      halo: { size: 0.22, light: 0.1 }, flatness: 1, pale: 1, glow: 0.65,
    },
    distance: 1.65,
    small: {
      middle: [0.072, 0.081], body: [0.374, 0.21], disc: [0, 0.3], thin: 1, gain: 0, inner: [1, 0.8, 0.68], outer: [1, 0.97, 0.93],
      ring: [0.19, 0.06, 0.79],
    },
  },
  {
    key: 'NGC0224', // Andromeda
    kind: 'spiral',
    shape: {
      seed: 224, arms: 2, pitch: 0.13, turn: 0, disc: 0.62, thickness: 0.012, bulge: 0.045, bar: 0, armed: 0.1, order: 0.5, dust: 0,
      young: 0.6, lanes: 0.75, glow: 0.85, haze: 1,
      // The measured ring of new stars, broad and soft.
      ring: { radius: 0.5, width: 0.12, dust: 0, young: 0.035, fade: [-0.8, -0.3, 0.3, 2.4], wander: 0.6 },
      halo: { size: 0.1, light: 0.3 }, flatness: 2.2, pale: 0.2, core: 10, edge: [0.48, 1.15],
    },
    distance: 1.65,
    small: {
      middle: [1.469, 0.034], body: [0.138, 0.211], disc: [0.06, 0.517], thin: 0.769, gain: 2.526, inner: [1, 0.72, 0.45], outer: [0.74, 0.78, 1],
      ring: [0.5, 0.05, 0],
    },
  },
  {
    key: 'NGC5194', // the Whirlpool
    kind: 'spiral',
    shape: {
      // turn: one arm's faint outer end points at its companion, NGC5195, 0.64 radii off.
      seed: 5194, size: 0.6, arms: 2, pitch: 0.33, turn: 2.71, disc: 0.34, thickness: 0.012, bulge: 0.045, bar: 0, armed: 1, order: 0.25,
      dust: 1.2, young: 1.55, pink: 0.8, beaded: 1, glow: 0.82, pale: 0.4, core: 8, edge: [0.62, 1],
    },
    distance: 1.5,
    pair: M51,
    small: {
      middle: [0, 0.758], body: [0.377, 0.088], disc: [0.053, 1.348], thin: 0.035, gain: 1.55, inner: [0.979, 0.713, 0.522], outer: [0.959, 0.672, 0.692],
      ring: [0.5, 0.05, 0],
    },
  },
  {
    key: 'NGC5195', // the Whirlpool's companion, drawn by the Whirlpool's volume. Its shape places its stars.
    kind: 'spiral',
    shape: { seed: 5195, arms: 2, armed: 0, pitch: 0.3, turn: 0, disc: 0.1, thickness: 0.05, bulge: 0.1, bar: 0 },
    distance: 1.8,
    pair: M51,
    small: {
      middle: [0.517, 0.052], body: [0.325, 0.103], disc: [0.006, 0.425], thin: 0.885, gain: 0, inner: [1, 0.794, 0.425], outer: [1, 0.557, 0.427],
      ring: [0.5, 0.05, 0],
    },
  },
  {
    key: 'NGC0598', // Triangulum
    kind: 'spiral',
    shape: {
      // Negative pitch: it winds the other way. turn: one of the two leading arms runs through NGC 604, the great cloud,
      // 12 arcmin north-east of the middle.
      seed: 598, arms: 4, pitch: -0.55, turn: 3.21, disc: 0.24, thickness: 0.014, bulge: 0.012, bar: 0, armed: 0.8, order: 0.05,
      dust: 0.12, young: 1.5, pink: 0.55, beaded: 0.5, leading: 0.9, glow: 0.6, pale: 0.6, core: 1.5, edge: [0.4, 1.05],
      cloud: { at: [0.325, 0.309], size: 0.027, light: 7 },
    },
    distance: 2,
    small: {
      middle: [0.001, 0.267], body: [0.134, 0.205], disc: [0.112, 0.347], thin: 0.13, gain: 1.222, inner: [1, 0.9, 0.9], outer: [0.66, 0.713, 0.858],
      ring: [0.5, 0.05, 0],
    },
  },
];

const BY_KEY = new Map(PORTRAITS.map((portrait, i) => [portrait.key, { portrait, own: 1 + (i + 0.5) / 256 }]));

export const portraitOf = (key: string): Portrait | undefined => BY_KEY.get(key)?.portrait;
/** The own number of a portrait's galaxy. It is above 1, which no other galaxy's is. */
export const portraitNumber = (key: string): number | undefined => BY_KEY.get(key)?.own;
export const portraitAt = (own: number): Portrait | undefined => (own >= 1 ? PORTRAITS[Math.floor((own - 1) * 256)] : undefined);
