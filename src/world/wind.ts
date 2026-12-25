/**
 * The cloud that a young pulsar's wind blows: rings round its equator, two jets along its axis and a faint nebula round
 * it. Data only. Lengths in light-years from the star. render/wind draws it.
 */
import { LIGHT_YEAR, MEGAPARSEC } from '../space/units';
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

export interface WindShape {
  /** The inner and the outer. */
  readonly rings: readonly [WindRing, WindRing];
  /** Along the axis, and faint and shorter against it. */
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
  };
  /** An egg, long along the axis: half-width and half-length. cavity: the empty middle inside the inner ring. */
  readonly cloud: { readonly across: number; readonly half: number; readonly cavity: number; readonly light: number };
}

/** A shape set on the sky: x is the side its jet curls to, y the star's axis. */
export interface Wind extends WindShape {
  readonly axes: readonly [Vec3, Vec3, Vec3];
}

const LIGHT_YEAR_IN_PARSECS = LIGHT_YEAR / (MEGAPARSEC / 1e6);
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
  rings: [
    { radius: across(15.6, CRAB_PARSECS), across: 0.011, thick: 0.035, height: 0, speed: 0.49, light: 0.42 },
    { radius: across(41.33, CRAB_PARSECS), across: 0.11, thick: 0.08, height: 0, speed: 0.55, light: 0.3 },
  ],
  jet: { length: 1.9, width: 0.075, endWidth: 0.22, curl: 1, speed: 0.4, light: 0.3, back: 1.4, backLight: 0.6 },
  cloud: { across: 3.5, half: 5, cavity: 0.5, light: 0.13 },
};

/** Seconds in which the noise of the wisps drifts through once. Chosen: calm, though far faster than real. */
export const WISP_PERIOD = 42;

/** Sets a shape on the sky. sight: the way from the Sun to the star. The jet of the Crab curls to the south. */
export function setWind(shape: WindShape, axis: Vec3, sight: Vec3): Wind {
  const flat = (v: Vec3, to: Vec3) => sub(v, scale(to, dot(v, to)));
  const south = flat(celestial(0, -90), sight);
  const x = normalize(flat(south, axis));
  return { ...shape, axes: [x, axis, cross(x, axis)] };
}

/** North on the sky at a star, which is up in the pictures of it. */
export const skyNorth = (sight: Vec3): Vec3 => normalize(sub(celestial(0, 90), scale(sight, dot(celestial(0, 90), sight))));
