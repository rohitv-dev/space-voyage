/**
 * What may be played: a key that wanders slowly, chords made within it, and which note of a chord a voice takes next.
 */
export const between = ([from, to]: readonly [number, number]) => from + Math.random() * (to - from);
const oneOf = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];

/** A value from 0 to 1 that wanders: a new aim after each random span, with no period. */
export class Wander {
  private from = Math.random();
  private aim = Math.random();
  private began = -Infinity;
  private ends = -Infinity;

  constructor(private readonly span: readonly [number, number]) {}

  at(time: number): number {
    if (time >= this.ends) {
      this.from = this.aim;
      this.aim = Math.random();
      // After a long gap, begin from now rather than going through all that was missed.
      this.began = time - this.ends < this.span[0] ? this.ends : time;
      this.ends = this.began + between(this.span);
    }
    const t = Math.min(Math.max((time - this.began) / (this.ends - this.began), 0), 1);
    return this.from + (this.aim - this.from) * t * t * (3 - 2 * t);
  }
}

/**
 * The effects stand on A and E whatever the music does. So it keeps to the notes of G major and D major, which have none
 * a semitone from either. Within those two the home wanders, which gives the modes.
 */
const SCALE = [0, 2, 4, 5, 7, 9, 11];
const COLLECTIONS = [7, 2];
/** Steps of the scale that may be home: major, dorian, lydian, mixolydian, minor. */
const HOMES = [0, 1, 3, 4, 5];
/** Steps of the scale above the chord's root: triads, sevenths, added ninths, suspensions, stacked fourths and fifths. */
const SHAPES = [[0, 2, 4], [0, 2, 4, 6], [0, 2, 4, 8], [0, 3, 4], [0, 1, 4], [0, 4, 8, 9], [0, 3, 6, 9], [0, 2, 4, 6, 8]];
/** Seconds between moves of the key. */
const KEY = [80, 190] as const;

export interface Chord {
  /** Pitch class of the root, 0..11. */
  readonly root: number;
  /** Pitch classes, the root first. */
  readonly notes: readonly number[];
}

export class Harmony {
  private collection = oneOf(COLLECTIONS);
  private home = oneOf(HOMES);
  private degree = this.home;
  private chord: Chord | null = null;
  private changes = -Infinity;
  private moves = -Infinity;

  /** The chord at this time; a new one lasts for a time within `lasts`. */
  at(time: number, lasts: readonly [number, number]): Chord {
    if (!this.chord || time >= this.changes) {
      if (time >= this.moves) {
        if (this.chord) this.move();
        this.moves = time + between(KEY);
      }
      this.chord = this.next();
      this.changes = time + between(lasts);
    }
    return this.chord;
  }

  /** To another home among the same notes, or to the other collection, which shares six of the seven. */
  private move(): void {
    if (Math.random() < 0.4) this.collection = COLLECTIONS[0] + COLLECTIONS[1] - this.collection;
    else this.home = oneOf(HOMES.filter((home) => home !== this.home));
  }

  private next(): Chord {
    const note = (step: number) => (this.collection + SCALE[step % 7]) % 12;
    // Another degree than the last, the home more often than others, and none with a diminished fifth, which is restless.
    const degrees = [0, 1, 2, 3, 4, 5, this.home, this.home]
      .filter((d) => d !== this.degree && (note(d + 4) - note(d) + 12) % 12 === 7);
    this.degree = oneOf(degrees);
    const notes = oneOf(SHAPES).map((step) => note(this.degree + step));
    return { root: note(this.degree), notes };
  }
}

/** Whether two notes (MIDI) together would be harsh: a semitone apart, plain or widened, or close together low down. */
function harsh(a: number, b: number): boolean {
  const apart = Math.abs(a - b);
  return apart === 1 || apart === 11 || apart === 13 || (apart === 2 && Math.min(a, b) < 60);
}

/**
 * A note of these pitch classes from low to high, mostly near where the voice was (or near `centre`), seldom one that
 * others hold. Null if every one would be harsh.
 */
export function noteFor(
  notes: readonly number[], [low, high]: readonly [number, number], centre: number, last: number | null,
  held: readonly number[],
): number | null {
  const found: [number, number][] = [];
  let total = 0;
  for (let midi = low; midi <= high; midi++) {
    if (!notes.includes(midi % 12) || held.some((other) => harsh(midi, other))) continue;
    let weight = Math.exp(-Math.abs(midi - centre) / 5);
    if (last !== null) weight *= midi === last ? 0.15 : Math.exp(-Math.abs(midi - last) / 4);
    if (held.some((other) => (midi - other) % 12 === 0)) weight *= 0.2;
    found.push([midi, weight]);
    total += weight;
  }
  let pick = Math.random() * total;
  for (const [midi, weight] of found) if ((pick -= weight) <= 0) return midi;
  return found.length ? found[found.length - 1][0] : null;
}
