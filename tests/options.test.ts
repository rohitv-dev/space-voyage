import { describe, expect, it } from 'vitest';
import { readOptions } from '../src/debug/options';
import { length } from '../src/space/vec3';

describe('options in the page address', () => {
  it('give normal play when empty', () => {
    const options = readOptions('');
    expect(options.quality.fixed).toBe(false);
    expect(options.frames).toBe(0);
    expect(options.time).toBeUndefined();
    expect(options.beside.name).toBe('Earth');
    expect(length(options.opening.position)).toBeCloseTo(4.14, 2);
  });

  it('adjust a shot and fix the quality', () => {
    const options = readOptions('?shot=tilted&distance=20&scale=1&clean');
    expect(length(options.opening.position)).toBeCloseTo(20, 9);
    expect(options.quality).toMatchObject({ fixed: true, scale: 1 });
  });

  it('name the problem when a shot does not exist', () => expect(() => readOptions('?shot=nowhere')).toThrow(/Unknown shot/));
});
