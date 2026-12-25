// @ts-expect-error the game has no Node types; only this test reads files
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { shots, viewFromShot } from '../src/debug/shots';
import type { FlightInput } from '../src/flight/flight';
import { readSpot, writeSpot } from '../src/game/spot';
import { Voyage } from '../src/game/Voyage';
import { bolometricCorrection, starRadius, starTemperature } from '../src/physics/stars';
import { pointLight, STARLIGHT, visibleBodies, type Lens } from '../src/render/bodies/visible';
import { placeStar } from '../src/render/cells/StarLayer';
import { OUTSIDE } from '../src/render/cells/streak.wgsl';
import type { Pose } from '../src/render/view';
import { displacement, move, rebase, type Position } from '../src/space/frames';
import { LIGHT_YEAR } from '../src/space/units';
import { add, cross, dot, length, normalize, scale, sub, type Vec3 } from '../src/space/vec3';
import { FADE_OUT, FAINT, GLOW, HEATS, heatOf, knownShare, luminosityOf, magnitudeOf, POINT, seenOf, STARS_KNOWN, SUN, TINT, WIDEST_REACH, widthOf } from '../src/world/brightness';
import { BLOCK } from '../src/world/catalogue/blocks';
import { readStars } from '../src/world/catalogue/read';
import { CELL_STRIDE, fillCells, STRIDE, type Cell, type CellSource } from '../src/world/cells';
import { cook } from '../src/world/cells.worker';
import { celestial } from '../src/world/directions';
import { smooth } from '../src/world/galaxyShape';
import { earth, milkyWayFrame, solar, sun, sunPosition } from '../src/world/handcrafted';
import { starGlow, starTint } from '../src/world/imagined';
import { RULES, Space, starRecipe } from '../src/world/space';
import { STAR_SIZES } from '../src/world/starCells';
import { type CatalogueEntry, type Place } from '../src/world/types';
import { whereabouts } from '../src/world/whereabouts';
import { cachedCells } from './cachedCells';

const file = (name: string) => readFileSync(new URL(`../public/catalogue/${name}`, import.meta.url));
const source = readStars(new Uint8Array(file('stars.bin')).buffer, JSON.parse(String(file('star-names.json'))) as unknown);
const cells = cachedCells();
const newSpace = () => new Space(cells, { stars: source });
const space = newSpace(), real = space.realStars!, blocks = real.blocks;
const sunAt = sunPosition.offset;
/** As the game has it: without the star that is placed by hand (catalogue/stars.ts). */
const catalogue = real.catalogue;

const step = 1 / 60;
const still: FlightInput = { move: [0, 0, 0], turn: [0, 0, 0], boost: false };
const tangent = Math.tan((25 * Math.PI) / 180);
const lens: Lens = { scale: [(tangent * 16) / 9, tangent], size: [1920, 1080], density: 1 };
const pixelAngle = (2 * tangent) / 1080;

const rowOf = (name: string) => catalogue.id.indexOf(real.byName(name)!.catalogue.key as number);
/** Light-years from the Sun. */
const fromSun = (i: number): Vec3 => [catalogue.at[3 * i], catalogue.at[3 * i + 1], catalogue.at[3 * i + 2]];
const numberOf = (i: number) => blocks.objectAt({ from: 'catalogue', key: catalogue.id[i] });

/** Where a star is from the camera, as the shader has it from its block, and how strongly it shows. */
function inBlock(i: number, { cells, data } = blocks) {
  const number = numberOf(i), o = Math.floor(number / BLOCK) * CELL_STRIDE, start = number * STRIDE;
  const way = [0, 1, 2].map((k) => Math.fround(cells[o + k] + Math.fround(data[start + k] * cells[o + 3]))) as unknown as Vec3;
  return { way, shows: cells[o + 4], reach: cells[o + 5], luminosity: data[start + 3], heat: data[start + 4] };
}

/** The light of a point, as the sprite and the body should give it. d in light-years. */
const glow = (luminosity: number, d: number, reach: number) => Math.max(...starGlow([1, 1, 1], { luminosity, reach }, d * LIGHT_YEAR));

function aimed(position: Position, at: Position): Pose {
  const forward = normalize(displacement(position, at));
  const right = normalize(cross(forward, Math.abs(forward[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
  return { position, forward, right, up: cross(right, forward), fov: 50 };
}
const begin = async (space = newSpace()) => {
  const voyage = new Voyage(space, viewFromShot(shots.earth), earth);
  await voyage.settle();
  return voyage;
};

describe('the blocks of real stars', () => {
  beforeAll(() => blocks.update(sunAt, 0, -1));

  it('hold every star once, at most 256 to a block, seen as far as imagined ones of its brightness', () => {
    const taken = new Set<number>();
    for (let i = 0; i < catalogue.count; i++) {
      const number = numberOf(i);
      expect(number).toBeGreaterThanOrEqual(0);
      taken.add(number);
    }
    expect(taken.size).toBe(catalogue.count);
    let filled = 0;
    for (let slot = 0; slot < blocks.count * BLOCK; slot++) if (blocks.data[slot * STRIDE + 3]) { filled++; expect(taken.has(slot)).toBe(true); }
    expect(filled).toBe(catalogue.count);
    for (let i = 0; i < catalogue.count; i++) {
      const { luminosity, reach } = inBlock(i);
      expect(luminosity).toBe(Math.fround(luminosityOf(catalogue.magnitude[i])));
      expect(STAR_SIZES).toContain(reach);
      if (reach > STAR_SIZES[0]) expect(luminosity).toBeGreaterThanOrEqual(reach * reach);
      if (reach < STAR_SIZES.at(-1)!) expect(luminosity).toBeLessThan(4 * reach * reach);
    }
    console.log(`${catalogue.count} real stars in ${blocks.count} blocks`);
  });

  it('place each one well within a small part of its distance, and of how far it is seen', () => {
    const corners = (blocks as unknown as { corners: Float64Array }).corners;
    let worst = 0, worstReach = 0;
    for (let i = 0; i < catalogue.count; i++) {
      const number = numberOf(i), b = Math.floor(number / BLOCK), { way, reach } = inBlock(i), true_ = fromSun(i);
      worst = Math.max(worst, length(sub(way, true_)) / length(true_));
      // Block corner in 64 bits, place in 32.
      const at = [0, 1, 2].map((k) => corners[3 * b + k] + blocks.data[number * STRIDE + k] * blocks.cells[b * CELL_STRIDE + 3] - sunAt[k]) as unknown as Vec3;
      worstReach = Math.max(worstReach, length(sub(at, true_)) / reach);
    }
    expect(worst).toBeLessThan(1e-4);
    expect(worstReach).toBeLessThan(2e-6);
  });

  it('rest beyond two reaches, and all of them at high speed', () => {
    const corners = blocks as unknown as { corners: Float64Array; spans: Float64Array };
    for (const at of [sunAt, add(sunAt, [3000, 500, -200])]) {
      blocks.update(at, 0, -1);
      let showing = 0, resting = 0;
      for (let b = 0; b < blocks.count; b++) {
        const gap = Math.hypot(...[0, 1, 2].map((k) => Math.max(corners.corners[3 * b + k] - at[k], at[k] - corners.corners[3 * b + k] - corners.spans[3 * b + k], 0)));
        const shows = blocks.cells[b * CELL_STRIDE + 4];
        expect(shows).toBe(gap < FADE_OUT[1] * blocks.cells[b * CELL_STRIDE + 5] ? 1 : 0);
        if (shows) showing++; else resting++;
      }
      expect(showing).toBeGreaterThan(0);
      expect(resting).toBeGreaterThan(0);
    }
    for (let i = 0; i < 120; i++) blocks.update(sunAt, 1e6, step);
    for (let b = 0; b < blocks.count; b++) expect(blocks.cells[b * CELL_STRIDE + 4]).toBe(0);
    expect(blocks.showing).toBe(false);
    blocks.update(sunAt, 0, -1);
  });

  it('find the same star as a search through every one that is seen', () => {
    for (const forward of [celestial(101, -17), celestial(84, 0), celestial(200, 60), celestial(300, -50)]) {
      const score = (x: number, y: number, z: number, distance: number, data: Float32Array, start: number) => {
        const cosine = (x * forward[0] + y * forward[1] + z * forward[2]) / distance;
        return cosine < 0.99 ? Infinity : Math.acos(Math.min(1, cosine)) + 0.004 * Math.log(1 + (distance * distance) / data[start + 3]);
      };
      let best = Infinity, key = -1;
      for (let i = 0; i < catalogue.count; i++) {
        const { way, reach, shows } = inBlock(i), d = length(way);
        if (!shows || d >= FADE_OUT[1] * reach) continue;
        const value = score(...way, d, blocks.data, numberOf(i) * STRIDE);
        if (value < best) { best = value; key = catalogue.id[i]; }
      }
      expect(blocks.find(sunAt, false, score)!.id).toEqual({ from: 'catalogue', key });
    }
  });

  it('keep the shape of Orion\'s belt', () => {
    const seen = (name: string) => normalize(inBlock(rowOf(name)).way);
    const apart = (a: string, b: string) => (Math.acos(dot(seen(a), seen(b))) * 180) / Math.PI;
    expect(apart('Mintaka', 'Alnilam')).toBeCloseTo(1.39, 1);
    expect(apart('Alnilam', 'Alnitak')).toBeCloseTo(1.36, 1);
  });
});

/** The text of a shader function. */
const code = (shader: unknown) => ((shader as { functionNode?: { code: string } }).functionNode ?? (shader as { code: string })).code;

describe('one rule of brightness', () => {
  const numbers = (pattern: RegExp) => pattern.exec(code(placeStar))!.slice(1).map(Number);

  it('is the same in the star shader as here', () => {
    expect(numbers(/min\(([\d.]+) \* pow\(one\.w \/ \(d \* d\), ([\d.]+)\), ([\d.]+)\)/)).toEqual([GLOW.scale, GLOW.power, GLOW.most]);
    expect(numbers(/smoothstep\(([\d.]+), ([\d.]+), d \/ size\)/)).toEqual([...FADE_OUT]);
    expect(numbers(/var tint = mix\(vec3f\(([\d.]+), ([\d.]+), ([\d.]+)\), vec3f\(([\d.]+), ([\d.]+), ([\d.]+)\), smoothstep\(([\d.]+), ([\d.]+), heat\)/))
      .toEqual([...TINT.orange, ...TINT.white, ...TINT.toWhite]);
    expect(numbers(/tint = mix\(tint, vec3f\(([\d.]+), ([\d.]+), ([\d.]+)\), smoothstep\(([\d.]+), ([\d.]+), heat\)/)).toEqual([...TINT.blue, ...TINT.toBlue]);
    expect(starTint(0)).toEqual([...TINT.orange]);
    expect(starTint(1)).toEqual([...TINT.blue]);
    expect(numbers(/smoothstep\(([\d.]+), ([\d.]+), s\.long\)/)).toEqual([...POINT.streaking]);
    expect(numbers(/mix\(whole, min\(whole, ([\d.]+)\), moving\)/)).toEqual([POINT.streakMost]);
    expect(numbers(/let sharp = ([\d.]+) \+ ([\d.]+) \* smoothstep\(([\d.]+), ([\d.]+), light\)\s+\+ ([\d.]+) \* log2\(max\(light \/ ([\d.]+), 1\.0\)\) \* \(1\.0 - moving\)/))
      .toEqual([POINT.width, POINT.grow, ...POINT.from, POINT.bloom, POINT.knee]);
    expect(numbers(/let reach = ([\d.]+) \* sharp/)).toEqual([POINT.reach]);
    expect(OUTSIDE).toBeGreaterThanOrEqual(WIDEST_REACH);
  });

  it('adds little light to a streak beyond what its point or the old cap gave', () => {
    // All the light of a streak, as placeCellStar spreads it. long: half its length in pixels.
    const total = (whole: number, long: number) => {
      const moving = smooth(...POINT.streaking, long), light = whole + (Math.min(whole, POINT.streakMost) - whole) * moving;
      const sharp = widthOf(light, 1 - moving), drawn = Math.sqrt(sharp * sharp + long * long * 0.6);
      return (light / (sharp * sharp)) * (sharp / drawn) ** 0.45 * sharp * drawn;
    };
    for (let long = 0; long < 400; long += 0.5) {
      expect(total(GLOW.most, long)).toBeLessThan(1.2 * Math.max(total(GLOW.most, 0), total(POINT.streakMost, long)));
    }
  });

  it('shows the Sun from 10 light-years as a sprite of magnitude 4.83', () => {
    expect(luminosityOf(4.83)).toBeCloseTo(SUN, 9);
    const light = pointLight(sun.body!, 1e-9, 10 * LIGHT_YEAR, 1);
    const sprite = Math.min(GLOW.scale * (luminosityOf(4.83) / 100) ** GLOW.power, GLOW.most);
    light.forEach((value, i) => expect(value).toBeCloseTo(sun.body!.colour[i] * sprite, 9));
    expect(seenOf(7.5)).toBe(FAINT);
  });

  it('gives the heat of a colour', () => {
    for (const [colour, heat] of HEATS) expect(heatOf(colour)).toBeCloseTo(heat, 12);
    expect(heatOf(3)).toBe(0);
    expect(heatOf(-1)).toBe(1);
    expect(heatOf(0.825)).toBeCloseTo(0.425, 12);
  });

  it('gives temperatures and sizes near the measured ones', () => {
    expect(starTemperature(0.65)).toBeCloseTo(5772, -2);
    expect(starTemperature(0)).toBeCloseTo(10125, -3);
    expect(bolometricCorrection(100)).toBe(-5);
    const radius = (name: string) => { const i = rowOf(name); return starRadius(catalogue.magnitude[i], catalogue.colour[i]); };
    const between = (value: number, low: number, high: number) => { expect(value).toBeGreaterThan(low); expect(value).toBeLessThan(high); };
    between(starRadius(4.83, 0.65), 0.9, 1.1);
    between(radius('Sirius'), 1.71 * 0.9, 1.71 * 1.1);
    between(radius('Betelgeuse'), 600, 1100);
    between(radius('Rigel'), 60, 100);
    between(radius('Vega'), 2.4, 2.8);
    between(radius('Proxima Centauri'), 0.1, 0.2);
    expect(starRadius(20, 0)).toBe(0.1);
    expect(starRadius(-12, 2)).toBe(1500);
  });
});

if (starRecipe.kind !== 'stars') throw new Error('Not stars');
const [seed, shape, axes, rules] = starRecipe.settings, known = rules.known!;
const thinned = cook(starRecipe), whole = cook({ kind: 'stars', key: 'all', settings: [seed, shape, axes, { ...rules, known: { all: -100, none: -99 } }] });

/** The stars of a cell: their numbers as made, and how bright each is from the Sun. */
function starsIn(source: CellSource, cell: Cell) {
  const data = fillCells(source, [cell]), size = source.sizes[cell.level], stars: { numbers: string; seen: number }[] = [];
  for (let o = 0; o < data.length && data[o + 3]; o += STRIDE) {
    const d = Math.hypot((cell.x + data[o]) * size - sunAt[0], (cell.y + data[o + 1]) * size - sunAt[1], (cell.z + data[o + 2]) * size - sunAt[2]);
    stars.push({ numbers: data.slice(o, o + STRIDE).join(), seen: data[o + 3] / (d * d) });
  }
  return stars;
}
/** The cells of a level up to some cells away from a position. */
function around(level: number, at: Vec3, away: number): Cell[] {
  const size = STAR_SIZES[level], [x0, y0, z0] = at.map((v) => Math.floor(v / size)), cells: Cell[] = [];
  for (let z = z0 - away; z <= z0 + away; z++) for (let y = y0 - away; y <= y0 + away; y++) for (let x = x0 - away; x <= x0 + away; x++) cells.push({ level, x, y, z });
  return cells;
}

describe('imagined stars make way for real ones', () => {
  it('near the Sun only, without changing the rest', () => {
    expect(known).toEqual(STARS_KNOWN);
    expect([6, STARS_KNOWN.all, 8.3, STARS_KNOWN.none, 11].map((m) => knownShare(seenOf(m), known))).toEqual([1, 1, expect.closeTo(0.5, 9), 0, 0]);
    expect(magnitudeOf(seenOf(8.2))).toBeCloseTo(8.2, 9);
    // Shares kept in four steps across the magnitudes where the catalogue thins out.
    const kept = [0, 0, 0, 0], all = [0, 0, 0, 0];
    for (let level = 0; level < 9; level++) for (const cell of around(level, sunAt, 3)) {
      const left = starsIn(thinned, cell), made = starsIn(whole, cell), there = new Set(left.map((star) => star.numbers));
      expect(left.every((star) => made.some((other) => other.numbers === star.numbers))).toBe(true);
      for (const { numbers, seen } of made) {
        const part = ((magnitudeOf(seen) - known.all) / (known.none - known.all)) * 4;
        if (part < -1e-6) expect(there.has(numbers)).toBe(false);
        else if (part > 4 + 1e-6) expect(there.has(numbers)).toBe(true);
        else {
          const step = Math.min(3, Math.max(0, Math.floor(part)));
          all[step]++;
          if (there.has(numbers)) kept[step]++;
        }
      }
    }
    const shares = kept.map((n, i) => n / all[i]);
    console.log(`share kept from magnitude ${known.all} to ${known.none}: ${shares.map((s) => s.toFixed(2)).join(' ')}`);
    expect(shares[0]).toBeLessThan(0.15);
    expect(shares[3]).toBeGreaterThan(0.85);
    for (let i = 1; i < 4; i++) expect(shares[i]).toBeGreaterThan(shares[i - 1]);
    // 8,000 light-years away, nothing of the small cells is bright enough to go.
    const far = add(sunAt, scale(normalize(sunAt), -8000));
    for (let level = 0; level < 7; level++) for (const cell of around(level, far, 2)) {
      expect(fillCells(thinned, [cell])).toEqual(fillCells(whole, [cell]));
    }
  });

  it('leaving no hole and no double count in what is seen from the Sun', () => {
    const bins = new Map<number, [number, number, number]>(); // real, imagined, imagined without the rule
    const count = (seen: number, which: 0 | 1 | 2) => {
      const magnitude = 7.5 - 2.5 * Math.log10(seen / FAINT), bin = Math.floor(magnitude * 2) / 2;
      if (bin < 5 || bin >= 9.5) return;
      const row = bins.get(bin) ?? bins.set(bin, [0, 0, 0]).get(bin)!;
      row[which]++;
    };
    for (let i = 0; i < catalogue.count; i++) count(luminosityOf(catalogue.magnitude[i]) / length(fromSun(i)) ** 2, 0);
    // A cell of any level more than 8 cells away holds nothing brighter than magnitude 9.5.
    for (let level = 0; level < STAR_SIZES.length; level++) for (const cell of around(level, sunAt, 8)) {
      for (const { seen } of starsIn(thinned, cell)) count(seen, 1);
      for (const { seen } of starsIn(whole, cell)) count(seen, 2);
    }
    const rows = [...bins].sort((a, b) => a[0] - b[0]);
    console.log('magnitude  real  imagined  both  (imagined without the rule)\n'
      + rows.map(([m, [r, i, w]]) => `${m.toFixed(1).padStart(5)}  ${r}  ${i}  ${r + i}  (${w})`).join('\n'));
    for (const [m, [r, i, w]] of rows) {
      if (m + 0.5 <= STARS_KNOWN.all) expect(i, `imagined at ${m}`).toBe(0);
      // Real and imagined together are as many as the imagined would be alone.
      if (m >= 6.5) expect(Math.abs((r + i) / w - 1), `total at ${m}`).toBeLessThan(0.15);
    }
  }, 300000);
});

describe('the shots of the sky', () => {
  it('have the Sun and every planet behind the camera', () => {
    const skies = Object.entries(shots).filter(([, shot]) => 'toward' in shot);
    expect(skies.length).toBeGreaterThan(5);
    for (const [name, shot] of skies) {
      const view = viewFromShot(shot), eye = move(sun.position, scale(view.position, sun.radius));
      for (const place of solar.places) {
        const way = normalize(displacement(eye, place.position));
        expect(dot(way, view.forward), `${place.name} in ${name}`).toBeLessThan(0);
      }
    }
  });
});

describe('looking at a star', () => {
  it('picks the Sun from Sirius, and Alkaid from Earth in front of the void', async () => {
    const voyage = await begin();
    const lookAlong = (way: Vec3) => {
      voyage.flight = { ...voyage.flight, forward: normalize(way) };
      return voyage.lookedAt()?.name;
    };
    expect(lookAlong(fromSun(rowOf('Alkaid')))).toBe('Alkaid');
    voyage.jumpTo(real.byName('Sirius')!);
    await voyage.settle();
    // A degree off the Sun, where its planets are all as near the middle.
    const way = normalize(displacement(voyage.flight.position, sun.position));
    const aside = scale(normalize(cross(way, [0, 1, 0])), 0.017);
    expect(lookAlong([way[0] + aside[0], way[1] + aside[1], way[2] + aside[2]])).toBe(sun.name);
  });
});

describe('a spot beside a real star', () => {
  it('saves and restores', async () => {
    const voyage = await begin();
    voyage.jumpTo(real.byName('Sirius')!);
    await voyage.settle();
    const text = writeSpot(voyage.spot), spot = readSpot(text)!;
    expect(spot.real).toEqual({ kind: 'star', key: catalogue.id[rowOf('Sirius')] });
    const next = await begin();
    expect(next.restore(spot)).toBe(true);
    expect(next.near.name).toBe('Sirius');
    expect(length(displacement(voyage.flight.position, next.flight.position))).toBeLessThan(1);
    expect(next.visited[0].share).toBe(1);

    const saved = JSON.parse(text) as Record<string, unknown>;
    expect(readSpot(JSON.stringify({ ...saved, rules: RULES - 1 }))).toBeUndefined();
    expect(readSpot(JSON.stringify({ ...saved, version: 1 }))).toBeUndefined();
    const fresh = await begin();
    expect(fresh.restore({ ...spot, real: { kind: 'star', key: 999999999 } })).toBe(false);
    expect(fresh.visited).toEqual([]);
  });
});

/** All the light of one real star on screen: the share its sprite keeps, and its body's point and disc. */
function lightOf(voyage: Voyage, i: number, entry: CatalogueEntry) {
  const visit = voyage.visited.find((one) => one.found.id.from === 'catalogue' && one.found.id.key === catalogue.id[i]);
  const share = visit?.share ?? 0, tint = Math.max(...starTint(heatOf(catalogue.colour[i])));
  const { way, shows, reach, luminosity } = inBlock(i, voyage.space.realStars!.blocks);
  const sprite = shows * glow(luminosity, length(way), reach) * tint * (1 - share);
  let body = 0, pixels = 0;
  if (visit) {
    const shares = new Map<Place, number>(voyage.visited.map((one) => [one.place, one.share]));
    const [shown] = visibleBodies([visit.place], aimed(voyage.flight.position, visit.place.position), lens, shares);
    if (shown) {
      body = Math.max(...shown.light) + shown.disc * STARLIGHT * Math.max(...shown.body.colour) * shown.pixels ** 2;
    }
    pixels = Math.asin(Math.min(1, visit.place.radius / length(displacement(voyage.flight.position, visit.place.position)))) / pixelAngle;
  }
  const d = length(displacement(voyage.flight.position, visit?.place.position ?? entry.position)) / LIGHT_YEAR;
  const ideal = Math.max(glow(luminosity, d, reach) * tint, STARLIGHT * tint * pixels * pixels);
  return { total: sprite + body, ideal, share };
}

describe('flying to a real star', () => {
  for (const name of ['Sirius', 'Betelgeuse']) it(`from Earth to ${name}, lit once all the way`, async () => {
    const space = newSpace(), voyage = await begin(space), entry = real.byName(name)!, i = rowOf(name);
    voyage.flyTo(entry);
    const goal = voyage.trip!.goal;
    expect(goal.name).toBe(name);
    let ratio: number | undefined, frames = 0, worst = 0, last = voyage.flight.position;
    let left = length(displacement(last, goal.position));
    for (; frames < 200 * 60 && voyage.trip; frames++) {
      voyage.step(still, step);
      await Promise.resolve(); // lets new cells arrive
      const light = lightOf(voyage, i, entry);
      if (light.ideal > 0.01) {
        const now = light.total / light.ideal;
        expect(now).toBeGreaterThan(0.95);
        expect(now).toBeLessThan(1.05);
        if (ratio !== undefined) worst = Math.max(worst, Math.abs(now - ratio));
        ratio = now;
      }
      // It only ever comes nearer, and by no more than its speed carries it.
      const moved = length(displacement(last, voyage.flight.position)), now = length(displacement(voyage.flight.position, goal.position));
      expect(moved).toBeLessThanOrEqual(1.5 * length(voyage.flight.velocity) * step + 1e-6 * now);
      expect(now).toBeLessThan(left * 1.001);
      left = now;
      last = voyage.flight.position;
    }
    console.log(`${name}: ${(frames * step).toFixed(0)} s, ${(goal.radius / 6.957e8).toFixed(1)} solar radii, largest step in light ${worst.toFixed(4)}`);
    expect(voyage.trip).toBeUndefined();
    expect(worst).toBeLessThan(0.03);
    expect(left / goal.radius).toBeCloseTo(goal.arrival.distance, 0);
    expect(voyage.near).toBe(goal);
    expect(whereabouts(voyage.places, voyage.flight.position).name).toBe(name);
    const visit = voyage.visited.find((one) => one.place === goal)!;
    expect(visit.share).toBe(1);
    expect(lightOf(voyage, i, entry).share).toBe(1);
    // One object stands there: this star, and no imagined one within a tenth of a light-year.
    expect(voyage.places.filter((place) => length(displacement(place.position, goal.position)) < 0.1 * LIGHT_YEAR)).toEqual([goal]);
    const imagined = space.stars.find(space.starsAt, false, (_x, _y, _z, distance) => distance)!;
    expect(imagined.distance).toBeGreaterThan(0.1);
    // Free flight there goes by the room beside the star.
    const room = (voyage as unknown as { pace: { room: number } }).pace.room;
    expect(room).toBeGreaterThan(goal.radius);
    expect(room).toBeLessThan(6 * goal.radius);
  }, 300000);

  it('slowly up to an unnamed one makes a place of it, named by its number', async () => {
    const i = Array.from({ length: catalogue.count }, (_, row) => row).find((row) => !catalogue.names.has(catalogue.id[row])
      && length(fromSun(row)) > 50 && luminosityOf(catalogue.magnitude[row]) < 200)!;
    const at: Position = { frame: milkyWayFrame, offset: add(sunAt, fromSun(i)) };
    const out = normalize([0.3, 0.9, -0.2]), space = newSpace(), voyage = await begin(space);
    let years = 0.3;
    const go = () => {
      const position = rebase(move(at, scale(out, years * LIGHT_YEAR))), { forward, right, up } = aimed(position, at);
      voyage.flight = { ...voyage.flight, position, forward, right, up };
    };
    go();
    await voyage.settle();
    const own = () => voyage.visited.find((one) => one.found.id.from === 'catalogue' && one.found.id.key === catalogue.id[i]);
    expect(own()).toBeUndefined();
    while (years > 0.05 && (own()?.share ?? 0) < 1) {
      years *= 0.985;
      go();
      voyage.step(still, step);
      await Promise.resolve();
    }
    expect(own()!.share).toBe(1);
    expect(own()!.place.name).toMatch(/^(HD|HIP|HYG) \d+$/);
    expect(own()!.place.origin).toBe('catalogue');
    expect(voyage.places).toContain(own()!.place);
  });
});
