/** How hard the graphics card may work. Automatic scaling stays inside a tier's limits. */
export interface Tier {
  /** Most pixels to draw, in millions. Larger windows are drawn smaller and stretched. */
  readonly megapixels: number;
  /** Disc resolution as a share of width and height: at best, and when struggling. */
  readonly disc: readonly [number, number];
  readonly steps: readonly [number, number];
  /** Whether rocky ground has slopes between its craters, at full level. It takes reads for every pixel of it. */
  readonly bumps: 0 | 1;
  /** How early the second craters of its cells show, at best and when struggling. */
  readonly pairs: readonly [number, number];
}

/** What the heavy effects may cost right now. */
export interface Detail {
  readonly share: number; // disc resolution
  readonly steps: number;
  readonly bumps: number;
  readonly pairs: number;
}

export const tiers = {
  high: { megapixels: 3.7, disc: [0.5, 0.34], steps: [48, 32], bumps: 1, pairs: [1, 0] },
  medium: { megapixels: 1.3, disc: [0.45, 0.3], steps: [40, 28], bumps: 1, pairs: [0.7, 0] },
  low: { megapixels: 0.6, disc: [0.4, 0.25], steps: [32, 20], bumps: 0, pairs: [0.4, 0] },
} satisfies Record<string, Tier>;

export type TierName = keyof typeof tiers;
export const tierNames = Object.keys(tiers) as TierName[];

export function drawSize(tier: Tier, width: number, height: number): { width: number; height: number } {
  const share = Math.min(1, Math.sqrt((tier.megapixels * 1e6) / (width * height)));
  return { width: Math.max(1, Math.round(width * share)), height: Math.max(1, Math.round(height * share)) };
}

/** Milliseconds a demanding frame may take in the start-up test. The rest of a 60 fps frame is a safety margin. */
const COMFORTABLE = 13.5;

/** Picks the best tier for a card that needs this long per million pixels. */
export function chooseTier(msPerMegapixel: number, width: number, height: number): TierName {
  return tierNames.find((name) => {
    const size = drawSize(tiers[name], width, height);
    return (msPerMegapixel * size.width * size.height) / 1e6 <= COMFORTABLE;
  }) ?? 'low';
}

/**
 * The disc's resolution drops first, then its step count. The ground of rocky worlds loses its bumps at the first step
 * down, as only none at all saves their reads, and its second craters bit by bit. level runs from 0 to 1.
 */
export function detail(tier: Tier, level: number): Detail {
  const between = ([best, least]: readonly [number, number], t: number) => least + (best - least) * Math.min(1, Math.max(0, t));
  return {
    share: between(tier.disc, level * 2 - 1), steps: Math.round(between(tier.steps, level * 2)),
    bumps: level >= 1 ? tier.bumps : 0, pairs: between(tier.pairs, level),
  };
}

/** A value on its way to a goal, moving no further than a step at a time. */
export const ease = (value: number, goal: number, most: number) => value + Math.min(most, Math.max(-most, goal - value));

const LATE = 21; // ms; a missed frame at 60 fps
const PAUSE = 250; // ms; longer gaps are hidden tabs, not slow frames
const WINDOW = 45; // frames
const TOO_MANY = 6; // late frames in one window

/**
 * Lowers detail when frames arrive late and carefully raises it again. It watches missed frames rather than GPU
 * timings, because a lightly loaded card slows its clock and then looks busier than it is.
 */
export class QualityControl {
  level = 1;
  private late = 0;
  private count = 0;
  private calm = 0; // seconds without trouble
  private patience = 4; // seconds of calm before trying more detail
  private rising = false;

  /** Returns true when the level changed. */
  frame(ms: number): boolean {
    if (ms > PAUSE) return false;
    this.count++;
    if (ms > LATE) this.late++;
    this.calm += ms / 1000;
    if (this.late >= TOO_MANY) {
      // If the last rise caused this, wait longer before the next one.
      if (this.rising) this.patience = Math.min(60, this.patience * 2);
      return this.set(this.level - 0.25, false);
    }
    if (this.count >= WINDOW) this.count = this.late = 0;
    if (this.calm > this.patience && this.level < 1) return this.set(this.level + 0.125, true);
    return false;
  }

  private set(level: number, rising: boolean): boolean {
    const next = Math.min(1, Math.max(0, level));
    const changed = next !== this.level;
    this.level = next;
    this.rising = rising;
    this.late = this.count = this.calm = 0;
    return changed;
  }
}
