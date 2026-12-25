/**
 * The clouds that young pulsars' winds blow: rings or arcs round the equator, two jets along the axis and a faint nebula
 * round it. Data only: one shader (render/wind) draws every shape. Lengths in light-years from the star.
 */
import { LIGHT_YEAR, PARSEC } from '../space/units';
import { cross, dot, normalize, scale, sub, type Vec3 } from '../space/vec3';
import { celestial } from './directions';

/** One ring round the axis. */
export interface WindRing {
  readonly radius: number;
  /** Its half-width outwards, and along the axis. */
  readonly across: number;
  readonly thick: number;
  /** How far it stands from the equator, along the axis. */
  readonly height: number;
  /** Of its gas, flowing outwards, as a share of the speed of light: the side coming towards us is the brighter. */
  readonly speed: number;
  readonly light: number;
}

/** Linear light, red, green and blue, each 0..1. */
export type Tint = Vec3;

export interface WindShape {
  /**
   * 'torus': a thin ring within a wide torus of threads (rings: the inner, then the outer). 'arcs': two thin bright rings,
   * usually above and below the equator, which show as bows.
   */
  readonly form: 'torus' | 'arcs';
  /** The inner and the outer, or the two arcs. */
  readonly rings: readonly [WindRing, WindRing];
  /** The long one, and faint and shorter the other way. */
  readonly jet: {
    readonly length: number;
    /** Half-widths at the root and at the end. */
    readonly width: number;
    readonly endWidth: number;
    /** How far the end is bent aside. */
    readonly curl: number;
    readonly speed: number;
    readonly light: number;
    /** The other one's length, and its light as a share. */
    readonly back: number;
    readonly backLight: number;
    /** 1 if the long jet runs along the axis, -1 if against it. */
    readonly toward: 1 | -1;
    /** How far it snakes aside, and how much light is gathered in knots (0 for none). */
    readonly wave: number;
    readonly knots: number;
    /** How many times finer than the Crab's its twists and threads are. */
    readonly grain: number;
  };
  /**
   * An egg, long along the axis: half-width and half-length. cavity: the empty middle. haze: how much of its light is
   * smooth, not in threads. grain: how many times finer than the Crab's its threads are.
   */
  readonly cloud: {
    readonly across: number; readonly half: number; readonly cavity: number; readonly light: number; readonly haze: number; readonly grain: number;
  };
  /**
   * deep and pale: the outer parts of the rings and their bright middle. line: the inner ring, or the warm heart of the
   * arcs. glow: the soft gas round the rings. cloud: from the inside out.
   */
  readonly tints: { readonly deep: Tint; readonly pale: Tint; readonly line: Tint; readonly glow: Tint; readonly jet: Tint; readonly cloud: readonly [Tint, Tint, Tint] };
  /** Light-years from the star at which a flight ends. */
  readonly arrival: number;
  /** What of it is measured, for its label, after "The place, distance, turning and". */
  readonly measured: string;
}

/** A shape set on the sky: x is the side its jet curls to, y the star's axis. near: 1 if z leans towards the Sun, else -1. */
export interface Wind extends WindShape {
  readonly axes: readonly [Vec3, Vec3, Vec3];
  readonly near: 1 | -1;
}

const LIGHT_YEAR_IN_PARSECS = LIGHT_YEAR / PARSEC;
/** Light-years across of so many arcseconds at so many parsecs. */
const across = (arcseconds: number, parsecs: number) => ((arcseconds / 3600) * (Math.PI / 180) * parsecs) / LIGHT_YEAR_IN_PARSECS;

/** The distance for which the sizes below were measured: arXiv 2306.01617. */
const CRAB_PARSECS = 1900;
/**
 * The Crab. Measured: the radii of the rings (15.6 and 41.33 arcseconds) and the speeds of their gas (0.49 and 0.55 of
 * light), Ng & Romani 2008, Table 2, https://arxiv.org/html/0710.4168, with the axis in neutronStars.ts. By eye from the
 * reference picture (chandra.harvard.edu/photo/2018/crab): the jet's length, widths and curl, and a cloud about 10
 * light-years long. Chosen: the rings' thickness, the jets' speed and every light.
 */
export const CRAB_WIND: WindShape = {
  form: 'torus',
  // Its rings fill half the view. Chosen, as are all the colours.
  arrival: 5,
  measured: 'the tilt and size of its rings',
  rings: [
    { radius: across(15.6, CRAB_PARSECS), across: 0.011, thick: 0.035, height: 0, speed: 0.49, light: 0.42 },
    { radius: across(41.33, CRAB_PARSECS), across: 0.11, thick: 0.08, height: 0, speed: 0.55, light: 0.3 },
  ],
  jet: { length: 1.9, width: 0.075, endWidth: 0.22, curl: 1, speed: 0.4, light: 0.3, back: 1.4, backLight: 0.6, toward: 1, wave: 0, knots: 0, grain: 1 },
  cloud: { across: 3.5, half: 5, cavity: 0.5, light: 0.145, haze: 0.025, grain: 1 },
  tints: {
    deep: [0.3, 0.45, 1], pale: [0.66, 0.8, 1], line: [0.74, 0.85, 1], glow: [0.3, 0.46, 1], jet: [0.66, 0.8, 1],
    cloud: [[0.13, 0.36, 1], [0.34, 0.2, 0.95], [0.62, 0.12, 0.6]],
  },
};

/** The distance for which the sizes below were measured: astro-ph/0302374. */
const VELA_PARSECS = 293;
const VELA_ARC = {
  radius: across(21.25, VELA_PARSECS), across: 0.014, thick: 0.007, speed: 0.44, light: 0.5,
};
/** Half of the 11.6 arcseconds between the two. */
const VELA_HEIGHT = across(11.6 / 2, VELA_PARSECS);
/**
 * Vela. Measured: the radius of its two arcs (21.25 arcseconds), how far apart they are (11.6), the speed of their gas
 * (0.44 of light), Ng & Romani 2008, and the jet's length of 0.7 light-years (chandra.harvard.edu/photo/2013/vela). By eye
 * from that picture: the way the long jet goes (against the axis as given, away from us), its bend and knots, and the small
 * quiet cloud. Chosen: the thickness of the arcs, the jets' speed, every light and colour.
 */
export const VELA_WIND: WindShape = {
  form: 'arcs',
  arrival: 1.05,
  measured: 'the tilt, size and gas speed of its arcs and the length of its jet',
  rings: [{ ...VELA_ARC, height: VELA_HEIGHT }, { ...VELA_ARC, height: -VELA_HEIGHT }],
  jet: { length: 0.7, width: 0.008, endWidth: 0.028, curl: 0.13, speed: 0.4, light: 0.45, back: 0.16, backLight: 0.14, toward: -1, wave: 0.014, knots: 0.8, grain: 3 },
  cloud: { across: 0.27, half: 0.36, cavity: 0.11, light: 0.065, haze: 0.2, grain: 12 },
  tints: {
    deep: [0.34, 0.2, 0.95], pale: [0.56, 0.72, 1], line: [1, 0.76, 0.46], glow: [0.3, 0.26, 1], jet: [0.54, 0.69, 1],
    cloud: [[0.22, 0.3, 0.95], [0.38, 0.18, 0.9], [0.5, 0.13, 0.72]],
  },
};

/** Seconds in which the noise of the wisps drifts through once. Chosen: calm, though far faster than real. */
export const WISP_PERIOD = 42;

/** Sets a shape on the sky. sight: the way from the Sun to the star. The jets of the Crab and Vela curl to the south. */
export function setWind(shape: WindShape, axis: Vec3, sight: Vec3): Wind {
  const flat = (v: Vec3, to: Vec3) => sub(v, scale(to, dot(v, to)));
  const south = flat(celestial(0, -90), sight);
  const x = normalize(flat(south, axis));
  const z = cross(x, axis);
  return { ...shape, axes: [x, axis, z], near: dot(z, sight) < 0 ? 1 : -1 };
}

/** North on the sky at a star, which is up in the pictures of it. */
export const skyNorth = (sight: Vec3): Vec3 => normalize(sub(celestial(0, 90), scale(sight, dot(celestial(0, 90), sight))));
