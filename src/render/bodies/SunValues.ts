import { DataTexture, FloatType, NearestFilter, RGBAFormat, Vector2, Vector3, Vector4 } from 'three/webgpu';
import { uniform } from 'three/tsl';
import { smooth } from '../../space/smooth';
import { coloursOf, featuresOf, flareAt, MOST_GROUPS, MOST_PROMINENCES, spinAt, type Features, type StarColours, type StarLook } from '../../world/starLook';

/** Apparent radius of the disc, in window pixels, over which its detail comes in: first the face and corona, then the finer. */
const FAR = [20, 45] as const, NEAR = [40, 90] as const;
/** The latitude whose turning the granules and mottling go by. */
const SURFACE = 20;
/**
 * The colour of the middle of the disc deepens from pale (the Sun's is today's) to deep (its gold) over these radii. Deep colour is made with less
 * green and blue, which would take light from the disc: from far off it keeps all of it, so that the exposure stays.
 * Close up, where the exposure is at its limit all the same, it may keep less, and its red glow stays in bounds.
 */
const DEEPENS = [45, 180] as const, KEPT = 0.75;
/** The Sun's powers of limb darkening (StarLook.darkening). */
const DARKENING = [1, 1.35, 1.6] as const;
/** The shares of the frame's glow that show over the disc and beside it, once the colour is deep (sun.wgsl.ts, veil). */
const GLOW_OVER = 0.04, GLOW_BESIDE = 0.2;

const RADIANS = Math.PI / 180;

/** How much of a star's detail shows: nothing below FAR, where today's star is drawn. */
export const sunShares = (pixels: number): [far: number, near: number] => [smooth(...FAR, pixels), smooth(...NEAR, pixels)];

/** The values that sunLight reads, filled in for one star before it is drawn (sun.wgsl.ts). */
export class SunValues {
  private readonly data = new Float32Array(8 * (MOST_GROUPS + MOST_PROMINENCES));
  readonly table = new DataTexture(this.data, 2, MOST_GROUPS + MOST_PROMINENCES, RGBAFormat, FloatType);
  readonly rim = uniform(new Vector3());
  /** StarLook.darkening. */
  readonly power = uniform(new Vector3());
  /** StarLook's grain, mottle, streamers and wind. */
  readonly made = uniform(new Vector4());
  /** The colour, and the share of the disc's light that is kept. */
  readonly face = uniform(new Vector4());
  readonly gas = uniform(new Vector3());
  readonly corona = uniform(new Vector3());
  readonly loop = uniform(new Vector3());
  readonly flare = uniform(new Vector3());
  readonly under = uniform(new Vector3());
  readonly shares = uniform(new Vector2(1, 1));
  readonly counts = uniform(new Vector4());
  readonly look = uniform(new Vector4());
  readonly activity = uniform(0);
  readonly time = uniform(0);
  private readonly features = new WeakMap<StarLook, { features: Features; colours: StarColours }>();

  constructor() {
    this.table.minFilter = this.table.magFilter = NearestFilter;
  }

  /** clock: of the planets, for turning. seconds: real ones, for granules, swaying and flares. */
  describe(look: StarLook, pixels: number, clock: number, seconds: number): void {
    let own = this.features.get(look);
    if (!own) this.features.set(look, (own = { features: featuresOf(look), colours: coloursOf(look) }));
    const { features: { groups, prominences }, colours } = own;
    // Along the body's own axes, as world/clock.ts has them: longitude 0 along x, eastwards towards -z.
    const way = (latitude: number, longitude: number) => {
      const a = latitude * RADIANS, b = longitude * RADIANS + spinAt(look, latitude, clock);
      return [Math.cos(a) * Math.cos(b), Math.sin(a), -Math.cos(a) * Math.sin(b)];
    };
    groups.forEach((group, i) => {
      // The two turn together, or they would drift apart.
      const spin = spinAt(look, group[0].latitude, clock) / RADIANS;
      group.forEach(({ latitude, longitude, radius }, j) => {
        const own = spinAt(look, latitude, clock) / RADIANS;
        this.data.set([...way(latitude, longitude + spin - own), radius], 8 * i + 4 * j);
      });
    });
    prominences.forEach(({ latitude, longitude, half, height, heading }, i) => {
      const a = latitude * RADIANS, b = longitude * RADIANS + spinAt(look, latitude, clock), h = heading * RADIANS;
      const east = [-Math.sin(b), 0, -Math.cos(b)], north = [-Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)];
      const run = east.map((x, k) => x * Math.cos(h) + north[k] * Math.sin(h));
      this.data.set([...way(latitude, longitude), half, ...run, height], 8 * (MOST_GROUPS + i));
    });
    this.table.needsUpdate = true;
    const flare = flareAt(look, groups.length, seconds);
    this.counts.value.set(groups.length, prominences.length, flare.group, flare.strength);
    this.look.value.set(look.granule, ...sunShares(pixels), spinAt(look, SURFACE, clock));
    this.rim.value.set(...colours.rim);
    this.power.value.set(...(look.darkening ?? DARKENING));
    this.made.value.set(look.grain ?? 1, look.mottle ?? 0, look.streamers ?? 1, look.wind ?? 0);
    const deep = smooth(...DEEPENS, pixels), turned = deep * (look.deepens ?? 1);
    const [r, g, b] = colours.pale.map((pale, i) => pale * (colours.deep[i] / pale) ** turned);
    this.face.value.set(r, g, b, 1 + ((look.kept ?? KEPT) - 1) * deep);
    this.gas.value.set(...colours.gas);
    this.corona.value.set(...colours.corona);
    this.loop.value.set(...colours.loop);
    this.flare.value.set(...colours.flare);
    this.under.value.set(...colours.under);
    this.shares.value.set(1 + (GLOW_OVER - 1) * deep, (1 + (GLOW_BESIDE - 1) * deep) * (look.spill ?? 1));
    this.activity.value = look.activity;
    this.time.value = seconds % 3600;
  }
}
