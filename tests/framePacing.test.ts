import { describe, expect, it } from 'vitest';
import { FramePacer } from '../src/game/framePacing';
import { FrameChoice } from '../src/ui/FrameChoice';

/** Runs a screen for some refreshes, and returns the gaps between drawn frames once it has settled. */
function gaps(hertz: number, capped = true, jitter = 0.3) {
  const pacer = new FramePacer(), drawn: number[] = [];
  for (let i = 0; i < 600; i++) {
    const now = 1000 + (i * 1000) / hertz + (i % 3 - 1) * jitter;
    if (pacer.due(now, capped) && i >= 100) drawn.push(now);
  }
  return drawn.slice(1).map((at, i) => at - drawn[i]);
}

describe('the frame cap', () => {
  it('draws evenly, as few refreshes as still give 60 a second', () => {
    const screens = [[30, 30], [59.94, 59.94], [60, 60], [75, 75], [90, 90], [100, 100], [118, 59], [119.9, 59.95], [120, 60], [144, 72], [165, 82.5], [240, 60]];
    for (const [hertz, rate] of screens) {
      for (const gap of gaps(hertz)) expect(Math.abs(gap - 1000 / rate), `${hertz} Hz`).toBeLessThan(1);
    }
  });

  it('draws every refresh of a card too slow for 60', () => {
    const pacer = new FramePacer();
    for (let i = 0; i < 100; i++) expect(pacer.due(i * 25, true)).toBe(true);
  });

  it('keeps its pace when drawn frames come to hold the next refresh back', () => {
    const pacer = new FramePacer(), period = 1000 / 120, drawn: number[] = [];
    let now = 0, late = false;
    for (let i = 0; i < 400; i++) {
      now += late ? 2 * period : period;
      const due = pacer.due(now, true);
      if (due) drawn.push(now);
      late = due && i >= 100; // the load rises only after the screen has been measured
    }
    for (let i = 1; i < drawn.length; i++) if (i > 10) expect(drawn[i] - drawn[i - 1]).toBeCloseTo(2 * period, 5);
  });

  it('draws every refresh when switched off', () => {
    const run = gaps(144, false);
    expect(run.length).toBe(499);
  });

  it('waits no longer after a refresh that never came', () => {
    const pacer = new FramePacer();
    let now = 0;
    for (let i = 0; i < 100; i++) pacer.due((now += 1000 / 120), true);
    pacer.due((now += 1000 / 120), true);
    expect(pacer.due((now += 3000 / 120), true)).toBe(true);
  });

  it('is on until switched off, which is remembered', () => {
    let text: string | null = null;
    const storage = { getItem: () => text, setItem: (_: string, value: string) => { text = value; } };
    const choice = new FrameChoice(() => storage);
    expect(choice.capped).toBe(true);
    choice.toggle();
    expect(new FrameChoice(() => storage).capped).toBe(false);
    const blocked = new FrameChoice(() => { throw new Error('blocked'); });
    blocked.toggle();
    expect(blocked.capped).toBe(false);
  });
});
