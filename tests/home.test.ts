import { describe, expect, it } from 'vitest';
import { shots } from '../src/debug/shots';
import { LightTravel, obstacle } from '../src/home/light';
import { nearestThing } from '../src/home/nearest';
import {
  apparentMagnitude, clockText, duration, Faintness, GALAXY_FAINT, LIGHT, markerSpot, markOpacity, MILKY_WAY_MAGNITUDE,
  multipleText, SUN_FAINT, SUN_MAGNITUDE, tooFaint, TOP_EXPONENT, travelText,
} from '../src/home/numbers';
import { placeMark } from '../src/home/View';
import { displacement, move } from '../src/space/frames';
import { AU, LIGHT_YEAR, MEGAPARSEC } from '../src/space/units';
import { length, normalize, scale } from '../src/space/vec3';
import { keyAction } from '../src/ui/keys';
import { earth, moon } from '../src/world/handcrafted';
import { quasar } from '../src/world/quasar';
import { begin, distance, run } from './voyageSetup';
import { still, step } from './setup';

const YEAR = LIGHT_YEAR / LIGHT;

describe('the clock home', () => {
  it('tells times in the unit they fill, rounded', () => {
    const cases: [number, string][] = [
      [1, '1 second'], [1.28, '1.3 seconds'], [42.4, '42 seconds'], [59.99, '1 minute'], [499, '8.3 minutes'], [3600, '1 hour'],
      [5 * 3600, '5 hours'], [26.8 * 86400, '27 days'], [4.24 * YEAR, '4.2 years'], [640 * YEAR, '640 years'],
      [26000 * YEAR, '26 thousand years'], [2.5e6 * YEAR, '2.5 million years'], [1e6 * YEAR, '1 million years'], [2.4e9 * YEAR, '2.4 billion years'],
    ];
    for (const [seconds, text] of cases) expect(duration(seconds)).toBe(text);
  });

  it('says where home is', () => {
    expect(clockText(6.4e6)).toBe('You are home');
    expect(clockText(3.844e8)).toBe('Light from here reaches home in 1.3 seconds');
    expect(clockText(4.2 * LIGHT_YEAR)).toBe('Light from here reaches home in 4.2 years');
  });

  it('says when nothing will seem to move, and not when things do', () => {
    expect(travelText(4.2 * LIGHT_YEAR, 'star')).toBe('Nothing here will seem to move for about 27 days. The nearest star is 4.2 years away.');
    expect(travelText(3.844e8, 'world')).toBe('');
    expect(travelText(Infinity, 'galaxy')).toBe('');
  });
});

describe('the Sun fading', () => {
  const near = 10 * LIGHT_YEAR, sunGone = 100 * LIGHT_YEAR, allGone = 20e6 * LIGHT_YEAR;

  it('goes by apparent magnitude', () => {
    expect(apparentMagnitude(SUN_MAGNITUDE, AU)).toBeCloseTo(-26.74, 1);
    expect([55, 65].map((ly) => tooFaint(SUN_MAGNITUDE, ly * LIGHT_YEAR))).toEqual([false, true]);
    expect([8e6, 9e6].map((ly) => tooFaint(MILKY_WAY_MAGNITUDE, ly * LIGHT_YEAR))).toEqual([false, true]);
  });

  it('says each once, and marks hollow while too faint', () => {
    const faintness = new Faintness();
    expect(faintness.frame(near, near, true)).toEqual({ hollow: false, galaxy: false, say: undefined });
    expect(faintness.frame(sunGone, sunGone, false)).toMatchObject({ hollow: true, say: undefined }); // waits until it can be read
    expect(faintness.frame(sunGone, sunGone, true).say).toBe(SUN_FAINT);
    expect(faintness.frame(near, near, true).hollow).toBe(false);
    expect(faintness.frame(sunGone, sunGone, true).say).toBeUndefined();
    expect(faintness.frame(allGone, allGone, true)).toEqual({ hollow: true, galaxy: true, say: GALAXY_FAINT });
    expect(faintness.frame(allGone, allGone, true).say).toBeUndefined();
  });

  it('says only the galaxy after a jump past both', () => {
    const faintness = new Faintness();
    expect(faintness.frame(allGone, allGone, true).say).toBe(GALAXY_FAINT);
    expect(faintness.frame(sunGone, sunGone, true).say).toBeUndefined();
  });

  it('dims the marker but never hides it', () => {
    expect(markOpacity(near)).toBeGreaterThan(markOpacity(allGone));
    expect(markOpacity(1e30)).toBeGreaterThan(0.3);
  });

  it('puts the marker over the Sun, or at the edge towards it', () => {
    const aim = { right: [1, 0, 0], up: [0, 1, 0], forward: [0, 0, -1], fov: 60 } as const;
    const spot = (way: [number, number, number]) => markerSpot(aim, way, 1000, 600, 40);
    expect(spot([0, 0, -1])).toEqual({ x: 500, y: 300, edge: false });
    expect(spot([10, 0, -1])).toEqual({ x: 960, y: 300, edge: true });
    expect(spot([-1, 0, 5])).toEqual({ x: 40, y: 300, edge: true }); // behind, to the left
    expect(spot([0, 1, 5])).toEqual({ x: 500, y: 40, edge: true });
    expect(spot([0, 0, 1])).toEqual({ x: 500, y: 560, edge: true }); // straight behind
  });
});

describe('the marker at the edge', () => {
  it('stays at the edge when its words are wider than the room left there', () => {
    const window = { width: 1000, height: 600 };
    expect(placeMark({ x: 919, y: 295 }, { width: 90, height: 20 }, window, [])).toEqual({ x: 902, y: 295 });
  });
});

describe('light speed', () => {
  const towards = (voyage: Awaited<ReturnType<typeof begin>>) => normalize(displacement(voyage.flight.position, moon.position));

  it('has its own key', () => {
    expect(keyAction({ code: 'KeyX', repeat: false, ctrlKey: false, metaKey: false, altKey: false })).toBe('light');
  });

  it('flies at exactly c, stops short of the Moon, and gives the controls back', async () => {
    const voyage = await begin(shots['moon-low'], moon);
    // From by Earth, straight at the Moon.
    const from = move(earth.position, scale(normalize(displacement(earth.position, moon.position)), 2e7));
    voyage.flight = { ...voyage.flight, position: from };
    voyage.flight = { ...voyage.flight, forward: towards(voyage) };
    const before = distance(voyage, moon);
    expect(voyage.startLight()).toBe(true);
    run(voyage, 30);
    expect(before - distance(voyage, moon)).toBeCloseTo(LIGHT * 30 * step, -3);
    expect(voyage.speed).toBeCloseTo(LIGHT, 0);
    run(voyage, 120);
    expect(voyage.atLightSpeed).toBe(false);
    expect(voyage.stoppedShort).toBe(moon);
    expect(distance(voyage, moon)).toBeCloseTo(moon.radius * moon.closest, -2);
    expect(voyage.speed).toBe(0);
    // Pointing into it from there, it does not set off.
    voyage.flight = { ...voyage.flight, forward: towards(voyage) };
    expect(voyage.startLight()).toBe(false);
  });

  it('ends on movement, on a new destination and on stop', async () => {
    const voyage = await begin(shots['moon-low'], moon);
    const away = () => {
      voyage.flight = { ...voyage.flight, forward: scale(towards(voyage), -1) };
      expect(voyage.startLight()).toBe(true);
    };
    away();
    voyage.step({ ...still, move: [0, 0, 1] }, step);
    expect(voyage.atLightSpeed).toBe(false);
    away();
    voyage.flyTo(earth);
    expect(voyage.atLightSpeed).toBe(false);
    away(); // ends the flight
    expect(voyage.trip).toBeUndefined();
    voyage.stop();
    expect([voyage.atLightSpeed, voyage.speed]).toEqual([false, 0]);
  });

  it('goes on while movement is held since before, and ends on a new press', async () => {
    const voyage = await begin(shots['moon-low'], moon);
    const forward = { ...still, move: [0, 0, 1] as const };
    voyage.step(forward, step);
    voyage.flight = { ...voyage.flight, forward: scale(towards(voyage), -1) };
    expect(voyage.startLight()).toBe(true);
    run(voyage, 3, forward);
    expect(voyage.atLightSpeed).toBe(true);
    run(voyage, 1);
    voyage.step(forward, step);
    expect(voyage.atLightSpeed).toBe(false);
  });

  it('loses no distance to rounding far from any origin', () => {
    // A step of one frame is far under the precision of an offset this large.
    const at = move(quasar.position, [MEGAPARSEC * 0.01, 0, 0]);
    const travel = new LightTravel(at, [1, 0, 0]);
    let position = at;
    for (let i = 0; i < 6000; i++) ({ position } = travel.step(position, 1, []));
    expect(length(displacement(at, position)) / (6000 * LIGHT)).toBeCloseTo(1, 1);
  });

  it('is not stopped by what it leaves behind or passes by', () => {
    const at = move(moon.position, [moon.radius * 3, 0, 0]);
    expect(obstacle(at, [1, 0, 0], [moon]).metres).toBe(Infinity);
    expect(obstacle(at, [0, 1, 0], [moon]).metres).toBe(Infinity);
    expect(obstacle(at, [-1, 0, 0], [moon]).metres).toBeCloseTo(moon.radius * (3 - moon.closest), 0);
  });

  const key = (typed: string, code: string) => keyAction({ code, key: typed, repeat: false, ctrlKey: false, metaKey: false, altKey: false });

  it('has keys for its multiple, by what they type', () => {
    expect([key('-', 'Minus'), key('=', 'Equal'), key('+', 'BracketRight')]).toEqual(['lightSlower', 'lightFaster', 'lightFaster']);
  });

  it('tells the multiple readably', () => {
    expect([1, 0.4, 10000, 1e6, 1e9, 1e12, 1e15].map(multipleText))
      .toEqual(['1', '0.4', '10,000', '1 million', '1 billion', '1 trillion', '1,000 trillion']);
  });

  it('says how far the nearest thing is as a distance above light speed', () => {
    expect(travelText(4.2 * LIGHT_YEAR, 'star', 10 * LIGHT))
      .toBe('Nothing here will seem to move for about 2.7 days. The nearest star is 4.2 light-years away.');
  });

  it('keeps the chosen multiple within its ends, and reaches it smoothly', async () => {
    const voyage = await begin(shots['moon-low'], moon);
    voyage.stepLight(-1);
    expect(voyage.lightExponent).toBe(0);
    voyage.stepLight(99);
    expect(voyage.lightExponent).toBe(TOP_EXPONENT);
    const travel = new LightTravel(move(quasar.position, [MEGAPARSEC, 0, 0]), [1, 0, 0]);
    let position = move(quasar.position, [MEGAPARSEC, 0, 0]), velocity = [0, 0, 0] as readonly number[];
    ({ position, velocity } = travel.step(position, step, [], 6));
    expect(velocity[0]!).toBeLessThan(2 * LIGHT);
    for (let i = 0; i < 300; i++) ({ position } = travel.step(position, step, [], 6));
    const from = position;
    for (let i = 0; i < 60; i++) ({ position } = travel.step(position, step, [], 6));
    expect(length(displacement(from, position)) / (60 * step * 1e6 * LIGHT)).toBeCloseTo(1, 5);
  });

  it('goes through nothing solid, however long the step', async () => {
    const voyage = await begin(shots['moon-low'], moon);
    const away = normalize(displacement(earth.position, moon.position));
    const from = move(moon.position, scale(away, 3000 * LIGHT_YEAR));
    const travel = new LightTravel(from, scale(away, -1));
    let position = from, stopped;
    // At 10^12 times light speed, a frame covers hundreds of light-years.
    for (let i = 0; i < 6000 && !stopped; i++) {
      ({ position, stopped } = travel.step(position, step, voyage.places, 12));
      expect(length(displacement(position, moon.position))).toBeGreaterThan(moon.radius * moon.closest - 2);
    }
    expect(stopped).toBe(moon);
    expect(length(displacement(position, moon.position))).toBeCloseTo(moon.radius * moon.closest, -2);
  });

  it('crosses from among the planets to among the galaxies in one step', () => {
    const travel = new LightTravel(earth.position, [0, 1, 0]);
    let position = earth.position;
    for (let i = 0; i < 400; i++) ({ position } = travel.step(position, step, [], 12));
    const before = position;
    ({ position } = travel.step(position, 1e6, [], 12));
    expect(position.frame.parent).toBeNull();
    expect(length(displacement(before, position)) / (1e18 * LIGHT)).toBeCloseTo(1, 6);
  });

  it('knows the nearest thing', async () => {
    const voyage = await begin(shots['moon-low'], moon);
    expect(nearestThing(voyage.space, voyage.places, voyage.flight.position).noun).toBe('world');
  });
});
