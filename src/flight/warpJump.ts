/**
 * The timing of a warp jump: what the picture is made of at each moment. The view stretches outward into a tunnel of
 * streaks. At the other end the destination rushes up out of the middle, stops dead, and shakes space as it does.
 * Numbers only: render/post draws them.
 */

/** Seconds. The tunnel lasts at least its time, and longer while the destination is still being made. */
export const STRETCH = 0.8, TUNNEL = 3, DROP = 2;
/** Seconds into the drop out of the tunnel at which the destination stops dead. */
export const IMPACT = 0.7;
/**
 * A warp within a planetary system is a true flight (nearWarp.ts): its seconds up to the impact, unless it has far to
 * swing round, and those that follow.
 */
export const NEAR_FLIGHT = 2.3, NEAR_AFTER = DROP - IMPACT;
/** Seconds in which the lens takes hold as such a flight sets off. */
export const NEAR_ENTRY = 0.5;

export type WarpPhase = 'stretch' | 'tunnel' | 'drop';

export interface WarpLook {
  /** How much of the view shows, 0..1. */
  readonly picture: number;
  /** The view is smeared between two sizes of itself about the middle: each point of light runs from one to the other. */
  readonly inner: number;
  readonly outer: number;
  /** How softly the view ends at its borders, as a share of it. */
  readonly edge: number;
  /** How strong the streaks of the tunnel are. */
  readonly tunnel: number;
  /** How far the streaks have parted from the middle, 0..1. */
  readonly open: number;
  /** How long they are, 0..1. */
  readonly length: number;
  /** How far along the tunnel, which only ever grows. */
  readonly travel: number;
  /** A soft light from the middle, 0..1. */
  readonly swell: number;
  /** The middle of the view swells like a lens, or below 0 is pinched. Above -0.5, or it would fold. */
  readonly bulge: number;
  /** A ring of bent light running outward: its radius in half heights, and how far it shifts what it passes. */
  readonly ring: number;
  readonly ripple: number;
  /** How far the colours of the smear part, 0..1. */
  readonly fringe: number;
}

/** The view as it is, which the end of a warp must be. travel shows only with a tunnel, ring only with a ripple. */
export const AS_IT_IS: Omit<WarpLook, 'travel' | 'ring'> = {
  picture: 1, inner: 1, outer: 1, edge: 0, tunnel: 0, open: 1, length: 0, swell: 0, bulge: 0, ripple: 0, fringe: 0,
};

/** Units of the tunnel in a second, at full speed. */
const SPEED = 2.5;
/** Seconds in which that speed falls by e at the impact. */
const BRAKE = 0.1;
/** Where the view has got to as the tunnel begins, and the point it rises from again. */
const GONE = { inner: 2, outer: 6 }, SEED = 0.03;
/** How far ahead of the destination its far end is thrown, in its own sizes. Much less when it is the true view. */
const TAIL = 3.5, SMEAR = 1.4;
const EDGE = 0.2;
/** The shaking after the impact: a spring that dies away. Its first swing is about a tenth of the size. */
const SPRING = 0.15, BEAT = 12.5, DYING = 2.6;
/** The lens bulge: how much at the impact, and the swings it then springs through, each at seconds after it. */
const BULGE = 1.2, SWINGS = [[0, BULGE], [0.15, -0.35], [0.34, 0.15], [0.6, 0]] as const;
/** The ring: how far it gets, past every corner, and its strength at the start. */
const REACH = 3.4, SHIFT = 0.07;

const ease = (from: number, to: number, at: number) => {
  const x = Math.min(1, Math.max(0, (at - from) / (to - from)));
  return x * x * (3 - 2 * x);
};
/** Between two sizes by ratio, as sizes are seen. */
const grow = (from: number, to: number, share: number) => from * (to / from) ** share;

/** The bulge this long after the impact, coming to rest at each swing. */
function swing(after: number): number {
  const next = SWINGS.findIndex(([at]) => at > after);
  if (next < 0) return 0;
  const [from, a] = SWINGS[next - 1], [to, b] = SWINGS[next];
  return a + (b - a) * ease(from, to, after);
}

/** What is left of the shaking this long after the impact: 1 at first, 0 in the end. */
const dying = (after: number) => Math.exp(-DYING * after) * (1 - ease(0.7, DROP - IMPACT, after));
/** The spring that shakes space, -1..1. The sound wobbles with it. */
export const spring = (after: number) => dying(after) * Math.sin(BEAT * after);

/**
 * From the impact on, the same for both warps. after: seconds since. tail: how far the far end is still thrown at the
 * impact. snap: 0..1, how far it has been drawn in.
 */
function struck(after: number, tail: number) {
  // Everything is faded out to nothing by the end.
  const left = 1 - ease(0.7, DROP - IMPACT, after);
  const snap = ease(0, 0.25, after);
  const size = 1 + SPRING * spring(after);
  return {
    snap,
    look: {
      inner: size, outer: size * grow(tail, 1, snap), bulge: swing(after),
      ring: REACH * (1 - (1 - after / (DROP - IMPACT)) ** 1.8),
      ripple: SHIFT * ease(0, 0.05, after) * Math.exp(-1.6 * after) * left,
      fringe: 0.6 * dying(after),
    },
  };
}

/** seconds: since the phase began. tunnelled: seconds that the tunnel lasted, for the drop out of it. */
export function warpAt(phase: WarpPhase, seconds: number, tunnelled = TUNNEL): WarpLook {
  const stretched = (SPEED * STRETCH) / 3;
  if (phase === 'stretch') {
    const x = Math.min(1, Math.max(0, seconds / STRETCH)), s = ease(0, 1, x);
    return {
      picture: 1 - ease(0.55, 1, x), inner: grow(1, GONE.inner, s), outer: grow(1, GONE.outer, s), edge: EDGE * s,
      tunnel: ease(0.4, 1, x), open: 1 - s, length: s, travel: stretched * x ** 3, swell: s,
      // Drawn in for a moment, then thrown out.
      bulge: -0.35 * Math.sin(Math.PI * Math.min(1, x / 0.4)) + 0.6 * ease(0.4, 1, x), ring: 0, ripple: 0, fringe: 0.6 * ease(0, 0.7, x),
    };
  }
  if (phase === 'tunnel') {
    const back = ease(0, 1, seconds);
    return {
      picture: 0, inner: grow(GONE.inner, SEED, back), outer: grow(GONE.outer, SEED, back), edge: EDGE,
      tunnel: 1, open: 0, length: 1, travel: stretched + SPEED * seconds, swell: 1 - ease(0, 0.8, seconds),
      bulge: 0.6 * (1 - back), ring: 0, ripple: 0, fringe: 0.6 * (1 - back),
    };
  }
  const t = Math.min(DROP, Math.max(0, seconds)), after = Math.max(0, t - IMPACT);
  // At full speed until the impact, and then all but gone at once.
  const travel = stretched + SPEED * (tunnelled + Math.min(t, IMPACT) + BRAKE * (1 - Math.exp(-after / BRAKE)));
  if (t >= DROP) return { ...AS_IT_IS, ring: REACH, travel };
  const rise = Math.min(1, t / IMPACT);
  const { snap, look } = struck(after, TAIL);
  return {
    ...look,
    // Until the impact the destination rushes up, and the lens grows with it, so that it is seen.
    ...(t < IMPACT && { inner: grow(SEED, 1, rise ** 1.8), outer: grow(SEED, TAIL, rise ** 1.2), bulge: BULGE * ease(0.1, IMPACT, t), fringe: 0.6 * ease(0.1, IMPACT, t) }),
    picture: ease(0, 0.12, t), edge: EDGE * (1 - snap),
    // The streaks give way to the destination, and are gone half a second after the impact.
    tunnel: 1 - 0.5 * ease(0.4, IMPACT, t) - 0.5 * ease(IMPACT, IMPACT + 0.5, t),
    open: 0.9 * ease(0, IMPACT, t) + 0.1 * ease(IMPACT, IMPACT + 0.5, t),
    length: 1 - snap, travel,
    swell: ease(0.5, IMPACT + 0.05, t) * (1 - ease(IMPACT + 0.05, IMPACT + 0.7, t)),
  };
}

/**
 * The picture of a warp within a planetary system, seconds from its start. The scene stays whole and in place, as the
 * camera really flies: only the lens and a little smear, and at the impact what the other warp has. flight: its
 * seconds up to the impact.
 */
export function nearWarpAt(seconds: number, flight = NEAR_FLIGHT): WarpLook {
  const t = Math.min(flight + NEAR_AFTER, Math.max(0, seconds)), after = Math.max(0, t - flight);
  if (t >= flight + NEAR_AFTER) return { ...AS_IT_IS, ring: REACH, travel: 0 };
  const rise = ease(flight - 0.5, flight, t);
  const before = {
    inner: 1, outer: 1 + (SMEAR - 1) * (Math.sin(Math.PI * Math.min(1, t / NEAR_ENTRY)) + rise),
    // Drawn in for a moment, then a mild swell until the goal is nearly there.
    bulge: -0.2 * Math.sin(Math.PI * Math.min(1, t / 0.3)) + 0.25 * ease(0.2, NEAR_ENTRY, t) + (BULGE - 0.25) * rise,
    fringe: 0.2 * ease(0, NEAR_ENTRY, t) + 0.4 * rise,
  };
  return {
    ...struck(after, SMEAR).look, ...(t < flight && before),
    picture: 1, edge: 0, tunnel: 0, open: 1, length: 0, travel: 0, swell: 0.12 * rise * (1 - ease(0, 0.6, after)),
  };
}
