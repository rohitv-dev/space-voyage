import { describe, expect, it } from 'vitest';
import { AS_IT_IS, DROP, IMPACT, NEAR_AFTER, NEAR_FLIGHT, nearWarpAt, STRETCH, TUNNEL, warpAt, type WarpLook } from '../src/flight/warpJump';
import { Jump, type Ways } from '../src/game/Jump';
import { Voyage } from '../src/game/Voyage';
import { WarpCover } from '../src/game/WarpCover';
import { shots, viewFromShot } from '../src/debug/shots';
import { displacement } from '../src/space/frames';
import { dot, normalize } from '../src/space/vec3';
import { earth, handcrafted } from '../src/world/handcrafted';
import { Space } from '../src/world/space';
import { cells, step, still } from './setup';

/** The whole of a warp, a millisecond at a time. */
function whole(tunnelled: number): WarpLook[] {
  const looks: WarpLook[] = [];
  for (const [phase, length] of [['stretch', STRETCH], ['tunnel', tunnelled], ['drop', DROP]] as const) {
    for (let ms = 0; ms <= Math.round(length * 1000); ms++) looks.push(warpAt(phase, ms / 1000, tunnelled));
  }
  return looks;
}

describe('the timing of a warp', () => {
  it('starts and ends as the view is, without a jump on the way, and with finite numbers', () => {
    for (const tunnelled of [TUNNEL, TUNNEL + 5.4321]) {
      const looks = whole(tunnelled);
      const { travel: _first, ring: _ring, open: _open, ...start } = looks[0];
      const { open: _as, ...plain } = AS_IT_IS;
      expect(start).toEqual(plain); // open shows only with a tunnel
      const { travel: _last, ring: _past, ...end } = looks.at(-1)!;
      expect(end).toEqual(AS_IT_IS);
      looks.forEach((look, i) => {
        for (const [key, value] of Object.entries(look)) {
          expect(Number.isFinite(value), key).toBe(true);
          // The ring goes back to the middle unseen, with no strength.
          if (key === 'ring' && !look.ripple) continue;
          if (i) expect(Math.abs(value - looks[i - 1][key as keyof WarpLook]), `${key} at ${i} ms`).toBeLessThan(0.05);
        }
        expect(look.bulge).toBeGreaterThan(-0.5);
        if (i) expect(look.travel).toBeGreaterThanOrEqual(looks[i - 1].travel);
      });
    }
  });
});

describe('the drop out of the tunnel', () => {
  const at = (seconds: number) => warpAt('drop', seconds);

  it('stops the destination dead at full size, then shakes it', () => {
    expect(at(IMPACT).inner).toBeCloseTo(1, 9);
    expect(at(IMPACT - 0.001).inner).toBeCloseTo(1, 1);
    expect(at(IMPACT + 0.11).inner).toBeGreaterThan(1.08);
    expect(at(IMPACT + 0.35).inner).toBeLessThan(0.97);
    // The lens is strongest at the impact, then pinches and swells.
    expect(at(IMPACT).bulge).toBeCloseTo(1.2, 9);
    expect(at(IMPACT + 0.15).bulge).toBeCloseTo(-0.35, 9);
    expect(at(IMPACT + 0.34).bulge).toBeCloseTo(0.15, 9);
    // The tunnel is not slowed until then.
    const speed = (seconds: number) => (at(seconds + 0.001).travel - at(seconds).travel) * 1000;
    expect(speed(IMPACT - 0.01)).toBeCloseTo(speed(0.1), 6);
    expect(speed(IMPACT + 0.4)).toBeLessThan(0.1 * speed(0.1));
  });
});

describe('the picture of a warp within a system', () => {
  const lengths = [NEAR_FLIGHT, 2 * NEAR_FLIGHT];

  it('starts and ends as the view is, keeps the scene whole and never jumps', () => {
    for (const flight of lengths) {
      const at = (seconds: number) => nearWarpAt(seconds, flight), over = flight + NEAR_AFTER;
      const { travel: _t, ring: _r, ...start } = at(0), { travel: _last, ring: _past, ...end } = at(over);
      expect(start).toEqual(AS_IT_IS);
      expect(end).toEqual(AS_IT_IS);
      let before = at(0);
      for (let ms = 1; ms <= Math.round(over * 1000); ms++) {
        const look = at(ms / 1000);
        for (const [key, value] of Object.entries(look)) {
          expect(Number.isFinite(value), key).toBe(true);
          if (key === 'ring' && !look.ripple) continue;
          expect(Math.abs(value - before[key as keyof WarpLook]), `${key} at ${ms} ms`).toBeLessThan(0.05);
        }
        expect(look.picture).toBe(1);
        expect(look.tunnel).toBe(0);
        if (ms < flight * 1000) {
          expect(look.inner).toBe(1);
          expect(look.outer).toBeLessThan(1.41);
        }
        before = look;
      }
    }
  });

  it('strikes as the drop out of the tunnel does, however long the flight', () => {
    for (const flight of lengths) {
      for (const after of [0, 0.11, 0.35, 0.8]) {
        const near = nearWarpAt(flight + after, flight), drop = warpAt('drop', IMPACT + after);
        for (const key of ['inner', 'bulge', 'ring', 'ripple', 'fringe'] as const) expect(near[key], key).toBeCloseTo(drop[key], 9);
      }
    }
  });
});

describe('a jump by warp', () => {
  const run = async (change: Partial<Ways> = {}) => {
    const done: string[] = [], warp = new WarpCover();
    const jump = new Jump({
      cover: async () => { done.push('fade'); }, move: () => { done.push('move'); }, load: async () => {}, redraw: async () => {},
      resume: () => { done.push('resume'); }, report: (error) => { done.push(`report ${String(error)}`); }, ...change,
    });
    let over = false, frames = 0;
    const going = jump.to(earth, warp).then(() => { over = true; });
    while (!over && frames < 2000) {
      warp.step(0.05);
      frames++;
      await new Promise((next) => setTimeout(next));
    }
    await going;
    return { jump, warp, done, seconds: frames * 0.05 };
  };

  it('covers with the warp and not the fade, and takes at least its time', async () => {
    const { jump, warp, done, seconds } = await run();
    expect(done).toEqual(['move', 'resume']);
    expect(seconds).toBeGreaterThan(STRETCH + TUNNEL + DROP - 0.1);
    expect(jump.busy || jump.held || warp.active).toBe(false);
  });

  it('comes back after a failure', async () => {
    const fail = () => Promise.reject(new Error('no'));
    for (const change of [{ load: fail }, { redraw: fail }, { move: () => { throw new Error('no'); } }, { resume: () => { throw new Error('no'); } }]) {
      const { jump, warp, done } = await run(change);
      expect(done).toContain('report Error: no');
      expect(jump.busy || jump.held || warp.active).toBe(false);
    }
  });
});

describe('lining up for a warp', () => {
  const saturn = handcrafted.places().find((place) => place.name === 'Saturn')!;
  const begin = async () => {
    const voyage = new Voyage(new Space(cells), viewFromShot(shots.earth), earth);
    await voyage.settle();
    return voyage;
  };

  it('stops a flight and turns to face the goal', async () => {
    const voyage = await begin();
    voyage.flyTo(saturn);
    const lined = voyage.lineUp(saturn);
    expect(voyage.trip).toBeUndefined();
    for (let i = 0; i < 20 * 60 && voyage.liningUp; i++) voyage.step(still, step);
    expect(await lined).toBe(true);
    expect(dot(voyage.flight.forward, normalize(displacement(voyage.flight.position, saturn.position)))).toBeGreaterThan(0.999);
    expect(Math.abs(dot(voyage.flight.forward, voyage.flight.up))).toBeLessThan(1e-9);
  });

  it('is broken off by anything else asked of the ship', async () => {
    const voyage = await begin();
    const others = [
      () => voyage.stop(), () => voyage.flyTo(saturn), () => voyage.startLight(), () => voyage.jumpTo(earth),
      () => voyage.step({ ...still, move: [0, 0, 1] }, step), () => voyage.cancelLineUp(), () => void voyage.lineUp(saturn),
    ];
    for (const other of others) {
      const lined = voyage.lineUp(saturn);
      other();
      expect(await lined, String(other)).toBe(false);
    }
  });
});
