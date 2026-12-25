/**
 * The shape of a spiral galaxy, shared by the stars placed in it and the clouds of light drawn for it.
 * Lengths are in galaxy radii, with y along the axis. The shader copy is in render/galaxy/galaxy.wgsl.ts.
 */
import { smooth } from '../space/smooth';
import type { Vec3 } from '../space/vec3';
import { spiralArm } from './spiral';

export interface GalaxyShape {
  readonly seed: number;
  /** The own number of a spiral that keeps the arms of its far picture (spiral.ts). */
  readonly spiral?: number;
  readonly arms: number;
  /** Angle at which the arms open, in radians. */
  readonly pitch: number;
  /** Turns the whole pattern. */
  readonly turn: number;
  /** The disc thins out by e over this distance. */
  readonly disc: number;
  readonly thickness: number;
  readonly bulge: number;
  /** How bright its glow is drawn, if not as usual. */
  readonly glow?: number;
  /** Half-length of the central bar, or 0. */
  readonly bar: number;
  // What follows is for portraits (catalogue/portraits.ts). Left out, each means a galaxy as any other: see looksOf.
  /** Strength of the arms and their lanes, 0..1. At 0 the disc is smooth. */
  readonly armed?: number;
  /** Scales how far the arms wander: smaller is tidier. */
  readonly order?: number;
  /** Scales the dust of disc and arms. */
  readonly dust?: number;
  /** Scales the blue light and knots of the disc. */
  readonly young?: number;
  readonly ring?: Ring;
  /** A second, broader round glow. light: its brightness against the bulge's. */
  readonly halo?: { readonly size: number; readonly light: number };
  /** The factor on height in the bulge and halo. 1 is a ball. */
  readonly flatness?: number;
  /** Turns the orange of the old light towards cream white, 0..1. */
  readonly pale?: number;
  /** Brightness of a small sharp point at the very middle. */
  readonly core?: number;
  /** The radii between which the disc fades out. */
  readonly edge?: readonly [number, number];
  /** The share of the knots of young light that are pink clouds of glowing hydrogen, 0..1. */
  readonly pink?: number;
  /** How dark narrow lanes of dust are that run round the disc, wound as tight as rings. */
  readonly lanes?: number;
  /**
   * 0..1: smooths the disc and ring into a fine-grained haze, gold only near the middle, then pale, then blue-grey. It
   * also keeps the lanes to the near side.
   */
  readonly haze?: number;
  /** 0..1: a thin brown dust lane along the inner edge of each arm, in place of the broad clouds, and beads of new stars just outside it. */
  readonly beaded?: number;
  /** Above 0, a beaded galaxy is ragged, of many short arms: how much two of them stand out near the middle. */
  readonly leading?: number;
  /** One cloud of glowing gas larger than all others. at: along the galaxy's x and z. at, size: in its radii. */
  readonly cloud?: { readonly at: readonly [number, number]; readonly size: number; readonly light: number };
  /**
   * Shrinks the whole pattern, disc, bulge, dust and grain alike, to this share of the galaxy's radius. The lengths
   * here are the pattern's own, before shrinking.
   */
  readonly size?: number;
  /** Clean rings, with spokes between if said, and little else: a ring galaxy (ringGalaxies.ts). See Wheel. */
  readonly wheel?: Wheel;
  readonly companion?: Companion;
  /** The key of the larger neighbour whose volume draws this galaxy too. This one has no volume of its own. */
  readonly host?: string;
}

/**
 * A small galaxy close by, drawn with a galaxy as a round, dusty glow, without steps along the ray. at, size: its
 * middle and core radius, in this galaxy's radii.
 * toward, side: two directions fixed in space, along this galaxy's axes, which its dust is laid out by.
 */
export interface Companion {
  /** Its key in the catalogue. */
  readonly key?: string;
  readonly at: Vec3;
  readonly size: number;
  /** The same radius in its own radii. */
  readonly ownSize: number;
  readonly toward: Vec3;
  readonly side: Vec3;
  readonly light: number;
  readonly dust: number;
}

/**
 * One ring of a wheel, in the disc's plane, of light and stars without dust. Lengths in galaxy radii. radius: where it
 * is brightest. inner, outer: how far its soft sides reach from there, to nothing.
 */
export interface Hoop {
  readonly radius: number;
  readonly inner: number;
  readonly outer: number;
  /** Brightness of its haze, seen face on. */
  readonly light: number;
  readonly colour: Vec3;
  /** Brightness of its clumps of new blue-white stars. */
  readonly knots: number;
  /** How crowded its separate stars are, as starDensity has it. */
  readonly stars: number;
  /** The share of those stars that are young, 1 if not said. */
  readonly fresh?: number;
  /** Its middle, along the galaxy's x and z. Left out, the galaxy's. */
  readonly at?: readonly [number, number];
  /** Along x and z: that way it is brighter by the length of this, below 1, and the other way dimmer. */
  readonly uneven?: readonly [number, number];
}

/** Uneven, branching spokes from the galaxy's middle out to the first hoop. */
export interface Spokes {
  readonly count: number;
  readonly light: number;
  /** The radius they start at. */
  readonly from: number;
  /** How far they bend: radians for each factor of e in radius. */
  readonly curve: number;
  readonly stars: number;
  readonly uneven?: readonly [number, number];
}

export interface Wheel {
  /** The outer ring first. */
  readonly hoops: readonly [Hoop] | readonly [Hoop, Hoop];
  readonly spokes?: Spokes;
  /** Multiplies the colour of the bulge and halo. */
  readonly warmth?: Vec3;
}

/** A ring in the disc's plane, with dust and young stars of its own. width: half of it. */
export interface Ring {
  readonly radius: number;
  readonly width: number;
  readonly dust: number;
  readonly young: number;
  /** Where the dust fades in and out again, in half widths from the radius: in from, in to, out from, out to. */
  readonly fade?: readonly [number, number, number, number];
  /** How much starlight its dust scatters back, 1 if not said: less is darker. */
  readonly lit?: number;
  /** Its young stars lie this many half widths further out than usual. */
  readonly rim?: number;
  /** How torn it is, 0..1: dark and tight in the middle, further out ragged, flared, see-through clumps, with beads of new stars. */
  readonly torn?: number;
  /**
   * 0 or 1: fine threads of browner dust, thin on the inner face that is seen on the far side, and a broader pale zone
   * of young stars just inside it.
   */
  readonly fine?: number;
  /** Scale how far the noise moves its edges, and how high its dust reaches. */
  readonly wander?: number;
  readonly tall?: number;
  /**
   * A plane that tips with radius: the ring's height is u * x + v * z. u and v are each a + b * L + c * L * L, where L is
   * the log of the radius over the ring's.
   */
  readonly bend?: { readonly x: readonly [number, number, number]; readonly z: readonly [number, number, number] };
}

const FADE = [-0.8, -0.3, 0.3, 0.9] as const;
/** Where a ring's young stars fade in and out, in half widths from its radius. */
export const STARS = [-4, -0.8, -1.2, 0.5] as const, FINE_STARS = [-4.5, -2.5, -0.8, 0.5] as const, HAZY_STARS = [-2.4, -0.2, 0.2, 2.4] as const;
/** A torn ring flares from this share of its radius to where its dust ends, and its young stars come back over these shares of that way. */
export const FLARE_FROM = 0.7, TORN_YOUNG = [0.2, 0.55] as const;
/** The half height of the slab that is traced: these times the thickness, the bulge and the halo's size, the last no higher than most. */
export const SLAB = { thickness: 6, bulge: 3.6, halo: 4.75, most: 0.95 } as const;
/** The radii, against the ring's, outside which a bent plane tips no further. */
export const BEND_SPAN = [0.5, 2.2] as const;

const NO_RING: Ring = { radius: 0, width: 1, dust: 0, young: 0 };
const NO_HALO = { size: 1, light: 0 };
const EDGE = [0.7, 1.05] as const;

/** The properties of a shape with all that may be left out filled in. */
export function looksOf({ armed = 1, order = 1, dust = 1, young = 1, ring = NO_RING, halo = NO_HALO, flatness = 1.5, pale = 0, core = 0, edge = EDGE, pink = 0, lanes = 0, haze = 0, beaded = 0, size = 1, leading = 0 }: GalaxyShape) {
  return { armed, order, dust, young, ring, halo, flatness, pale, core, edge, pink, lanes, haze, beaded, size, leading };
}

/** A shape as the shader takes it (render/galaxy/galaxy.wgsl.ts). */
export function shapeVectors(shape: GalaxyShape) {
  const { armed, order, dust, young, ring, halo, flatness, pale, core, edge, pink, lanes, haze, beaded, leading } = looksOf(shape);
  const { bend } = ring, none = [0, 0, 0] as const;
  const { hoops = [], spokes, warmth } = shape.wheel ?? {};
  // Three of four numbers for each hoop: radius, sides and light; colour and knots; middle and unevenness.
  const hoop = (one?: Hoop) => ({
    band: one ? [one.radius, one.inner, one.outer, one.light] : [0, 1, 1, 0],
    tint: one ? [...one.colour, one.knots] : [0, 0, 0, 0],
    place: [...(one?.at ?? [0, 0]), ...(one?.uneven ?? [0, 0])],
  });
  const first = hoop(hoops[0]), second = hoop(hoops[1]);
  const { at = none, size: width = 0, toward = none, side = none, light = 0, dust: dark = 0 } = shape.companion ?? {}, shrunk = shape.size ?? 1;
  return {
    plan: [shape.arms, 1 / Math.tan(shape.pitch), shape.turn, shape.seed],
    build: [shape.disc, shape.thickness, shape.bulge, lanes],
    look: [armed, order, dust, young],
    ring: [ring.radius, ring.width, ring.dust, ring.young],
    glow: [halo.size, halo.light, flatness, pale],
    more: [core, pink, edge[0], edge[1]],
    ramps: ring.fade ?? FADE,
    tear: [ring.torn ?? 0, ring.fine ?? 0, ring.wander ?? 1, ring.tall ?? 1],
    bendX: [...(bend?.x ?? none), ring.rim ?? 0],
    bendZ: [...(bend?.z ?? none), ring.lit ?? 1],
    haze,
    beaded,
    leading,
    cloud: [(shape.cloud?.at[0] ?? 0) / shrunk, (shape.cloud?.at[1] ?? 0) / shrunk, (shape.cloud?.size ?? 0) / shrunk, shape.cloud?.light ?? 0],
    spiral: shape.spiral ?? 0,
    ball: [at[0] / shrunk, at[1] / shrunk, at[2] / shrunk, width / shrunk],
    toward: [...toward, light],
    side: [...side, dark],
    hoopA: first.band, tintA: first.tint, placeA: first.place,
    hoopB: second.band, tintB: second.tint, placeB: second.place,
    spokes: [spokes?.count ?? 0, spokes?.light ?? 0, spokes?.from ?? 0, spokes?.curve ?? 0],
    spokeWay: [...(spokes?.uneven ?? [0, 0]), 0, 0],
    warmth: warmth ? [...warmth, 1] : [0, 0, 0, 0],
  } as const;
}

/**
 * The share of a halo galaxy's light that is one smooth glow, with no arms to break it up: the halo, the bulge and as
 * much of the disc as has no arms. 0 without a halo. Each part is its density summed over all of space.
 */
export function smoothShare(shape: GalaxyShape): number {
  const { halo, armed } = looksOf(shape);
  if (!halo.light) return 0;
  const round = (12 * Math.PI) / shape.bulge * (shape.bulge ** 3 + halo.light * halo.size ** 3), disc = 2 * Math.PI * shape.disc ** 2 * 0.7;
  return (round + disc * (1 - armed)) / (round + disc);
}

/** The half height of the slab that is traced. */
export function slabTop(shape: GalaxyShape): number {
  const { halo } = looksOf(shape);
  return Math.max(shape.thickness * SLAB.thickness, shape.bulge * SLAB.bulge, halo.light > 0 ? Math.min(halo.size * SLAB.halo, SLAB.most) : 0);
}

/** How much of a ring's dust and of its young stars there is at this radius. Both edges are soft, the inner ones sharper. */
export function ringAt({ radius, width, fade = FADE, rim = 0, fine = 0 }: Ring, r: number, haze = 0): [dust: number, young: number] {
  const off = (r - radius) / width, [a, b, c, d] = haze ? HAZY_STARS : fine ? FINE_STARS : STARS;
  return [smooth(fade[0], fade[1], off) * (1 - smooth(fade[2], fade[3], off)), smooth(a, b, off - rim) * (1 - smooth(c, d, off - rim))];
}

/** The share of a ring's young stars left at this radius: a torn ring keeps its middle dark. As in the shader. */
export function tornYoung({ radius, width, fade = FADE, torn = 0 }: Ring, r: number): number {
  return 1 - torn * (1 - 0.5 * smooth(...TORN_YOUNG, smooth(radius * FLARE_FROM, radius + fade[3] * width, r)));
}

/** The height of a ring's plane at (x, z): 0 unless it is bent. */
export function ringLift({ radius, bend }: Ring, x: number, z: number): number {
  if (!bend) return 0;
  const l = Math.log(Math.min(BEND_SPAN[1], Math.max(BEND_SPAN[0], Math.hypot(x, z) / radius)));
  const tip = ([a, b, c]: readonly [number, number, number]) => a + l * (b + l * c);
  return tip(bend.x) * x + tip(bend.z) * z;
}

/**
 * The drawn bulge ends softly, from the first to the second share of an oval this wide, in galaxy radii, and as high as
 * the slab that is traced, so that even a large one never shows the walls of that box. Small ones are long gone there.
 */
export const BULGE_END = { from: 0.55, to: 1, radius: 1 } as const;

/** How much of a hoop there is at (x, z): 1 where it is brightest. As in the shader, without its noise. */
export function hoopAt({ radius, inner, outer, at = [0, 0], uneven = [0, 0] }: Hoop, x: number, z: number): number {
  const u = x - at[0], v = z - at[1], r = Math.hypot(u, v);
  const lean = (u * uneven[0] + v * uneven[1]) / Math.max(r, 1e-4);
  return smooth(radius - inner, radius, r) * (1 - smooth(radius, radius + outer, r)) * (1 + lean);
}

/** The same for the spokes, between their start and the first hoop. */
export function spokeAt({ hoops: [rim], spokes }: Wheel, x: number, z: number): number {
  if (!spokes) return 0;
  const { count, from, curve, uneven = [0, 0] } = spokes, r = Math.hypot(x, z);
  const angle = Math.atan2(z, x) + curve * Math.log(Math.max(r, 0.05));
  const [cx, cz] = rim.at ?? [0, 0], out = Math.hypot(x - cx, z - cz);
  const lean = (x * uneven[0] + z * uneven[1]) / Math.max(r, 1e-4);
  return (0.5 + 0.5 * Math.cos(count * angle)) ** 6 * smooth(from * 0.8, from * 1.3, r) * (1 - smooth(rim.radius - rim.inner, rim.radius, out)) * (1 + lean);
}

/** A wheel's stars in its plane at (x, z), and the young ones among them. */
function wheelStars(wheel: Wheel, x: number, z: number): [all: number, young: number] {
  let all = (wheel.spokes?.stars ?? 0) * spokeAt(wheel, x, z), young = 0;
  for (const hoop of wheel.hoops) {
    const own = hoop.stars * hoopAt(hoop, x, z);
    all += own;
    young += own * (hoop.fresh ?? 1);
  }
  return [all, young];
}

/** 0 between the arms, 1 along their middle. */
export function armStrength(shape: GalaxyShape, x: number, z: number): number {
  if (shape.spiral !== undefined) return spiralArm(shape.spiral, shape.turn, x, z);
  const r = Math.hypot(x, z) / looksOf(shape).size;
  const angle = Math.atan2(z, x) - shape.turn - Math.log(Math.max(r, 0.02) / 0.1) / Math.tan(shape.pitch);
  return (0.5 + 0.5 * Math.cos(shape.arms * angle)) ** 2;
}

/** How crowded the stars are, about 1 at the very centre of the disc. */
export function starDensity(shape: GalaxyShape, x: number, y: number, z: number): number {
  const [disc, bulge] = densityParts(shape, x, y, z);
  return disc + bulge;
}

/**
 * The disc's and the bulge's share of starDensity, how much of an arm is there, and what share of the disc's stars there
 * are young, as the volume draws it: looks.young of the disc's own, and all of a ring's.
 */
export function densityParts(shape: GalaxyShape, x: number, y: number, z: number): [disc: number, bulge: number, arm: number, fresh: number] {
  const { armed, young, ring, halo, flatness, edge, haze, size } = looksOf(shape);
  let arm = armStrength(shape, x, z) * armed + 0.375 * (1 - armed); // 0.375 is its average
  x /= size;
  y /= size;
  z /= size;
  const r = Math.hypot(x, z);
  const rim = 1 - smooth(Math.min(0.8, edge[0] + 0.1), edge[1], r);
  const height = Math.abs(y) / shape.thickness, ringed = ring.young ? ring.young * ringAt(ring, r, haze)[1] * tornYoung(ring, r) : 0;
  const off = Math.abs(y - ringLift(ring, x, z)) / shape.thickness; // the same from the ring's own plane
  const own = 0.5 * ringed * Math.exp(-off), disc = Math.exp(-r / shape.disc - height) * (0.45 + 0.9 * arm) * rim + own;
  const ringShare = own > 0 ? Math.min(1, (1.4 * own) / disc) : 0;
  const round = Math.hypot(r, y * flatness);
  const bulge = 1.6 * (Math.exp(-round / shape.bulge) + halo.light * Math.exp(-round / halo.size));
  let fresh = Math.min(1, young + (1 - Math.min(1, young)) * ringShare);
  arm += (1 - arm) * ringShare;
  if (!shape.wheel) return [disc, bulge, arm, fresh];
  const [all, blue] = wheelStars(shape.wheel, x, z), thin = Math.exp(-height), more = all * thin, sum = disc + more;
  // Nearly all of a wheel's young stars are as in an arm.
  if (more > 0) {
    fresh = (fresh * disc + blue * thin) / sum;
    arm = (arm * disc + more) / sum;
  }
  return [sum, bulge, arm, fresh];
}

/** Within this many of its radii a companion names the surroundings and holds its stars, over its larger neighbour. */
export const COMPANION_REACH = 2;

/** Radius on screen, in pixels, between which an imagined galaxy grows from a small picture into a volume. */
export const VOLUME_FROM = [40, 90] as const;
