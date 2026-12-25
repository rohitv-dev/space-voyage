import { ballRim } from '../../physics/ball';
import { displacement } from '../../space/frames';
import { smooth } from '../../space/smooth';
import { LIGHT_YEAR } from '../../space/units';
import { POINT, widthOf } from '../../world/brightness';
import { starGlow } from '../../world/imagined';
import type { Nebula } from '../../world/nebula';
import { inHorizons, type NeutronStar } from '../../world/neutronStars';
import { add, dot, length, normalize, scale, type Vec3, sub } from '../../space/vec3';
import { UP, type Body, type Place } from '../../world/types';
import { from, type Pose } from '../view';

/** Most bodies drawn at once: the solar system, and the stars being visited. */
export const MOST = 16;
/** How far a star's glow and Earth's air reach, in radii. The shaders fade both to nothing there. */
export const CORONA = 6, AIR = 1.03;
/** Pele, Io's great volcano: latitude and east longitude in degrees, from the side that faces Jupiter. */
export const PELE = [-18.7, 104.7] as const;
/**
 * How far Io's plume reaches from the middle, in radii: the radius, the plume's height and three times the thinnest its
 * dome is drawn (io.wgsl.ts: 1 + 0.214 + 3 * 0.016), rounded up.
 */
export const PLUME = 1.27;
/** Light of a star's surface, and of a white surface in full sunlight. */
export const STARLIGHT = 5.5, SUNLIGHT = 0.65;
/**
 * Light of a neutron star's surface in the middle and at the edge: white-hot, going deep blue (bare.wgsl.ts). No brighter,
 * or it would darken the stars round it.
 */
export const BALL_LIGHT: Vec3 = [0.52, 0.76, 1.25], BALL_EDGE: Vec3 = [0.012, 0.045, 0.3];
/** The darkening goes by the cosine of the slant to this power, whose mean over the disc is 2 / (2 + it). */
export const BALL_DARKENING = 1.2;
/** The mean over its disc. */
const BALL_MEAN = add(BALL_EDGE, scale(sub(BALL_LIGHT, BALL_EDGE), 2 / (2 + BALL_DARKENING)));

/** Apparent radius, in window pixels, between which a soft point becomes a disc. */
const DISC_FROM = 1, DISC_FULL = 2;
/** How a planet too small to resolve dims with its size. 2 would be true, and would hide them all, so this is gentler, as eyes are. */
const DIMMING = 0.8;
/** Distances over which planets fade out, in light-years. */
const PLANET_FADE = [0.02, 0.2] as const;
/** Fainter points cannot be seen. */
const FAINTEST = 0.0015;
/** Drawn pixels of room around everything, for soft edges. */
const MARGIN = 4;

export interface PixelLens {
  /** Tangent of half the field of view, across and up. */
  readonly scale: readonly [number, number];
  /** Drawn pixels, across and down. */
  readonly size: readonly [number, number];
  /** Drawn pixels per window pixel, squared. */
  readonly density: number;
}

/** Left, bottom, right and top on screen, -1..1. */
export type Box = readonly [number, number, number, number];

/** One body as the camera sees it. Lengths are in its radii. */
export interface Shown {
  readonly place: Place;
  readonly body: Body;
  /** Unit direction from the camera to its centre. */
  readonly toward: Vec3;
  readonly distance: number;
  /** Apparent radius, in drawn pixels. */
  readonly pixels: number;
  /** Unit direction from its centre to the star that lights it. */
  readonly sun: Vec3;
  /** How much of it is drawn as a disc, 0..1, and the part of the screen that needs. */
  readonly disc: number;
  readonly discBox?: Box;
  /** The solid ball fills the whole picture, so nothing behind it can be seen. */
  readonly covers: boolean;
  /** The rest is a soft point. Light is its total, divided by pi, in window pixels: the same measure as in StarLayer. */
  readonly light: Vec3;
  /** Centre of the point, in drawn pixels from the top left, and its softness. */
  readonly spot: readonly [number, number];
  readonly softness: number;
  readonly pointBox?: Box;
}

const brightest = (light: Vec3) => Math.max(...light);

/** How much of a neutron star is drawn as a ball rather than a point. pixels: apparent radius in window pixels. */
export const resolvedShare = (pixels: number): number => smooth(DISC_FROM, DISC_FULL, pixels);

/** How far its rings, air or glow reach. */
export const extent = (body: Body): number =>
  body.kind === 'star' || body.dwarf ? CORONA : body.kind === 'earth' || body.surface?.haze ? AIR : body.kind === 'io' ? PLUME : Math.max(1, body.rings?.[1] ?? 1);

/** Share of a full disc's light left when only part of the lit side shows. Angle between star and camera, seen from the body. */
export function phase(cosine: number): number {
  const c = Math.min(1, Math.max(-1, cosine)), angle = Math.acos(c);
  return (Math.sin(angle) + (Math.PI - angle) * c) / Math.PI;
}

/** Average light of the disc. */
function surface(body: Body, lit: number): Vec3 {
  const { colour: own, face, dwarf } = body;
  if (dwarf) return scale(own, STARLIGHT * dwarf.shine);
  if (body.kind === 'star') return scale(face ? [own[0] * own[0], own[1] * own[1], own[2] * own[2]] : own, STARLIGHT * (face ?? 1));
  const colour: Vec3 = body.kind === 'earth' ? [0.33, 0.39, 0.5] : body.colour;
  return scale(colour, SUNLIGHT * (2 / 3) * lit);
}

/** Light of the soft point. pixels: apparent radius in window pixels. metres: distance. */
export function pointLight(body: Body, pixels: number, metres: number, lit: number): Vec3 {
  const years = metres / LIGHT_YEAR, whole = surface(body, lit);
  // From here on a true disc is about to take over, so the point carries exactly its light.
  const disc = scale(whole, pixels * pixels);
  let light: Vec3;
  if (body.glow) {
    // A star: exactly its sprite's light at any distance, until the disc is brighter.
    const point = starGlow(body.colour, body.glow, metres);
    // A disc too faint to see must not outlast the point.
    return brightest(disc) > Math.max(brightest(point), FAINTEST) ? disc : point;
  } else {
    light = pixels > DISC_FROM ? disc : scale(whole, (pixels / DISC_FROM) ** DIMMING * DISC_FROM ** 2 * (1 - smooth(...PLANET_FADE, years)));
  }
  // Fades to exactly nothing, so that no light goes out suddenly.
  const most = brightest(light);
  return most > FAINTEST ? scale(light, (most - FAINTEST) / most) : [0, 0, 0];
}

/** What part of one screen axis a ball covers, or nothing if it misses the screen. side and ahead: its direction. */
function reach(side: number, ahead: number, sine: number, tangent: number, margin: number): [number, number] | undefined {
  const flat = Math.hypot(side, ahead);
  if (sine >= flat) return [-1, 1]; // it surrounds this axis
  const middle = Math.atan2(side, ahead), half = Math.asin(sine / flat);
  const edge = (angle: number) => (angle <= -Math.PI / 2 ? -Infinity : angle >= Math.PI / 2 ? Infinity : Math.tan(angle) / tangent);
  const low = edge(middle - half) - margin, high = edge(middle + half) + margin;
  return low < 1 && high > -1 ? [Math.max(-1, low), Math.min(1, high)] : undefined;
}

/** Whether a ball hides the whole picture: the rays through all four corners, and a little beyond, hit it. */
export function coversScreen(toward: Vec3, distance: number, aim: Pose, lens: PixelLens): boolean {
  if (distance <= 1) return false;
  const edge = Math.sqrt(1 - 1 / (distance * distance)); // cosine of its apparent radius
  const [across, upright] = lens.scale.map((tangent, i) => tangent * (1 + (2 * MARGIN) / lens.size[i]));
  // What a ball hides is convex on screen, so the corners speak for everything between them.
  return [[1, 1], [1, -1], [-1, 1], [-1, -1]].every(([x, y]) => {
    const ray = add(aim.forward, add(scale(aim.right, x * across), scale(aim.up, y * upright)));
    return dot(ray, toward) > edge * length(ray);
  });
}

/** The screen box around a ball, or nothing if it is out of sight. sine: of its apparent radius. room: drawn pixels beyond. */
export function boxAround(toward: Vec3, sine: number, aim: Pose, lens: PixelLens, room = MARGIN): Box | undefined {
  const ahead = dot(toward, aim.forward);
  const across = reach(dot(toward, aim.right), ahead, sine, lens.scale[0], (2 * room) / lens.size[0]);
  const upright = reach(dot(toward, aim.up), ahead, sine, lens.scale[1], (2 * room) / lens.size[1]);
  return across && upright && [across[0], upright[0], across[1], upright[1]];
}

function show(place: Place, body: Body, pose: Pose, lens: PixelLens, share: number): Shown | undefined {
  const eye = from(place, pose.position), distance = length(eye);
  const toward = scale(eye, -1 / distance);
  const pixels = Math.asin(Math.min(1, 1 / distance)) / ((2 * lens.scale[1]) / lens.size[1]);
  const window = pixels / Math.sqrt(lens.density);
  const sun = body.sun ? normalize(displacement(place.position, body.sun)) : UP;

  const resolved = smooth(DISC_FROM, DISC_FULL, window), disc = resolved * share;
  const discBox = disc > 0 ? boxAround(toward, extent(body) / distance, pose, lens) : undefined;

  const point = pointLight(body, window, distance * place.radius, phase(-dot(sun, toward)));
  // The disc takes over the point's light. A bright star's small disc gives less than its point did, so the point keeps the rest.
  const given = body.glow ? scale(surface(body, 1), resolved * window * window) : scale(point, resolved);
  const light = scale([0, 1, 2].map((i) => Math.max(0, point[i] - given[i])) as unknown as Vec3, share);
  // As wide as the star sprite of the same light, which is reckoned before the tint.
  const spread = pointAt(light, brightest(light) / (body.glow ? brightest(body.colour) : 1), toward, pose, lens);
  if (!discBox && !spread.pointBox) return undefined;
  return {
    place, body, toward, distance, pixels, sun, disc, discBox, light, ...spread,
    covers: disc === 1 && coversScreen(toward, distance, pose, lens),
  };
}

/** Where a soft point of this light lies, how wide it is and the box it needs. */
function pointAt(light: Vec3, strength: number, toward: Vec3, pose: Pose, lens: PixelLens): Pick<Shown, 'softness' | 'spot' | 'pointBox'> {
  const softness = widthOf(strength);
  const pointBox = brightest(light) > 0 ? boxAround(toward, 0, pose, lens, Math.max(MARGIN, POINT.reach * softness)) : undefined;
  const ahead = Math.max(1e-3, dot(toward, pose.forward));
  return {
    softness, pointBox,
    spot: [
      (0.5 + (0.5 * dot(toward, pose.right)) / (ahead * lens.scale[0])) * lens.size[0],
      (0.5 - (0.5 * dot(toward, pose.up)) / (ahead * lens.scale[1])) * lens.size[1],
    ],
  };
}

/**
 * A neutron star as a point, with the light its ball really has, which from afar is nothing. BareHoleLayer draws the
 * ball itself, and takes over as this gives way.
 */
function showBall(place: Place, star: NeutronStar, pose: Pose, lens: PixelLens): Shown | undefined {
  const eye = from(place, pose.position), distance = length(eye), toward = scale(eye, -1 / distance);
  const ball = inHorizons(star), angle = (2 * lens.scale[1]) / lens.size[1];
  const pixels = ballRim(ball, distance * ball) / angle, window = pixels / Math.sqrt(lens.density);
  const whole = scale(BALL_MEAN, window * window), most = brightest(whole);
  if (most <= FAINTEST) return undefined;
  // Fades to exactly nothing, as other points do.
  const light = scale(whole, ((1 - resolvedShare(window)) * (most - FAINTEST)) / most);
  const spread = pointAt(light, brightest(light), toward, pose, lens);
  if (!spread.pointBox) return undefined;
  const body: Body = { kind: 'star', colour: BALL_LIGHT, seed: 0 };
  return { place, body, toward, distance, pixels, sun: UP, disc: 0, light, covers: false, ...spread };
}

/** Apparent size of a nebula, in window pixels, between which its point gives way to the cloud itself (NebulaLayer). */
const CLOUD_FROM = 3, CLOUD_FULL = 12;
/** No nearer than this is its point reckoned, so that it does not blaze as the cloud takes over. */
const CLOUD_NEAREST = 100 * LIGHT_YEAR;

/** A nebula too small to show as a cloud: a soft point with its light, as a star has. */
function showCloud(place: Place, { far }: Nebula, pose: Pose, lens: PixelLens): Shown | undefined {
  const eye = from(place, pose.position), distance = length(eye), toward = scale(eye, -1 / distance);
  const pixels = place.radius / (distance * place.radius) / ((2 * lens.scale[1]) / lens.size[1]);
  const left = 1 - smooth(CLOUD_FROM, CLOUD_FULL, pixels / Math.sqrt(lens.density));
  if (left <= 0) return undefined;
  const light = scale(starGlow(far.colour, far, Math.max(distance * place.radius, CLOUD_NEAREST)), left);
  const spread = pointAt(light, brightest(light) / brightest(far.colour), toward, pose, lens);
  if (!spread.pointBox) return undefined;
  const body: Body = { kind: 'star', colour: far.colour, seed: 0 };
  return { place, body, toward, distance, pixels, sun: UP, disc: 0, light, covers: false, ...spread };
}

/** Everything worth drawing, furthest first. shares: how much of a visited place its sprite has handed over. */
export function visibleBodies(places: readonly Place[], pose: Pose, lens: PixelLens, shares?: ReadonlyMap<Place, number>): Shown[] {
  const shown: Shown[] = [];
  for (const place of places) {
    const one = place.body ? show(place, place.body, pose, lens, shares?.get(place) ?? 1)
      : place.neutronStar ? showBall(place, place.neutronStar, pose, lens)
        : place.nebula && showCloud(place, place.nebula, pose, lens);
    if (one) shown.push(one);
  }
  if (shown.length > MOST) shown.sort((a, b) => b.pixels - a.pixels).length = MOST;
  return shown.sort((a, b) => b.distance * b.place.radius - a.distance * a.place.radius);
}

/** A solid disc on screen: the direction of its middle and its apparent radius in radians. */
export interface HidingDisc { readonly toward: Vec3; readonly radius: number }

/**
 * The largest disc that hides all behind it, if any: only balls drawn whole count, never rings, air or glow.
 * Heavy effects behind it need not be traced.
 */
export function hidingDisc(shown: readonly Shown[]): HidingDisc | undefined {
  let largest: HidingDisc | undefined;
  for (const { toward, distance, disc } of shown) {
    if (disc < 1 || distance <= 1) continue;
    const radius = Math.asin(1 / distance);
    if (!largest || radius > largest.radius) largest = { toward, radius };
  }
  return largest;
}

/** The one number that sets bodies of a kind apart. gas: contrast of its bands. rock: 1 for polar caps. */
export function character({ body, radius }: Place): number {
  if (body?.kind === 'gas') return Math.min(1, Math.max(0.16, (radius / 7e7) ** 2)); // the largest are the stormiest
  if (body?.kind === 'rock') return body.seed % 5 === 3 ? 1 : 0;
  return 0;
}
