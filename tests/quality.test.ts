import { describe, expect, it } from 'vitest';
import { chooseTier, detail, drawSize, QualityControl, tierNames, tiers } from '../src/render/quality';

const run = (control: QualityControl, seconds: number, ms: (level: number) => number) => {
  for (let t = 0; t < seconds; ) { const step = ms(control.level); control.frame(step); t += step / 1000; }
};

describe('quality', () => {
  it('picks lighter tiers for slower cards', () => {
    expect(chooseTier(5, 1920, 1080)).toBe('high');
    expect(chooseTier(10, 1920, 1080)).toBe('medium');
    expect(chooseTier(40, 1920, 1080)).toBe('low');
  });

  it('draws large windows smaller, and never enlarges', () => {
    expect(drawSize(tiers.high, 1920, 1080)).toEqual({ width: 1920, height: 1080 });
    const low = drawSize(tiers.low, 1920, 1080);
    expect(low.width * low.height).toBeLessThan(0.61e6);
    expect(low.width / low.height).toBeCloseTo(16 / 9, 1);
  });

  it('lowers resolution before steps', () => {
    expect(detail(tiers.high, 1)).toMatchObject({ share: 0.5, steps: 48 });
    expect(detail(tiers.high, 0.5)).toMatchObject({ share: 0.34, steps: 48 });
    expect(detail(tiers.high, 0)).toMatchObject({ share: 0.34, steps: 32 });
  });

  it('is all there on the high tier at full level, and loses something at every step down', () => {
    expect(detail(tiers.high, 1)).toMatchObject({ bumps: 1, pairs: 1 });
    expect(detail(tiers.high, 0.875)).toMatchObject({ bumps: 0, pairs: 0.875 });
    expect(detail(tiers.high, 0)).toMatchObject({ bumps: 0, pairs: 0 });
    expect(detail(tiers.medium, 1).bumps).toBe(1);
    expect(detail(tiers.medium, 1).pairs).toBeLessThan(1);
    expect(detail(tiers.low, 1).bumps).toBe(0);
    for (const name of tierNames) expect(detail(tiers[name], 0.875).bumps).toBe(0);
  });

  it('keeps full detail on a fast card, even with a rare slow frame', () => {
    const control = new QualityControl();
    let i = 0;
    run(control, 60, () => (++i % 50 ? 16.7 : 33.4));
    expect(control.level).toBe(1);
  });

  it('drops when slow, recovers when fast again, and ignores pauses', () => {
    const control = new QualityControl();
    control.frame(5000);
    expect(control.level).toBe(1);
    run(control, 3, () => 33.4);
    expect(control.level).toBeLessThan(0.3);
    run(control, 60, () => 16.7);
    expect(control.level).toBe(1);
  });

  it('settles instead of swinging when only lower detail is fast enough', () => {
    const control = new QualityControl();
    const slowAbove = (level: number) => (level > 0.6 ? 33.4 : 16.7);
    run(control, 120, slowAbove);
    let changes = 0;
    for (let i = 0; i < 60 * 60; i++) if (control.frame(slowAbove(control.level))) changes++;
    expect(changes).toBeLessThanOrEqual(6);
  });
});
