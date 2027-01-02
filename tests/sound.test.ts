import { describe, expect, it, vi } from 'vitest';
import { DROP, IMPACT, NEAR_AFTER, STRETCH } from '../src/flight/warpJump';
import { type NearClock, type TunnelClock, type WarpCues, WarpCueing } from '../src/game/warpCues';
import { Effects, pulseOf, SWELL_APART, SwellGate } from '../src/sound/Effects';
import { GeneratedMusic } from '../src/sound/GeneratedMusic';
import { type Mood, musicMoodOf, QUIET } from '../src/sound/mood';
import { Sound } from '../src/sound/Sound';
import { WarpSound } from '../src/sound/WarpSound';
import { neutronPlaces } from '../src/world/handcrafted';

const mood = (part: Partial<Mood>): Mood => ({ ...QUIET, ...part });

describe('sound', () => {
  it('chooses the music by where one is', () => {
    expect(musicMoodOf(mood({ scale: 'system' }))).toBe('warm');
    expect(musicMoodOf(mood({ near: 'star', closeness: 0.9 }))).toBe('warm');
    expect(musicMoodOf(mood({}))).toBe('open');
    expect(musicMoodOf(mood({ scale: 'galaxies' }))).toBe('sparse');
    expect(musicMoodOf(mood({ scale: 'void', near: 'star', closeness: 1 }))).toBe('hush');
  });

  it('pulses once in each real turn, with a gap', () => {
    for (const { neutronStar: { turn } } of neutronPlaces) {
      const { seconds, lasts } = pulseOf(turn);
      expect(seconds).toBe(turn);
      expect(lasts).toBeGreaterThan(0);
      expect(lasts).toBeLessThan(seconds);
    }
  });

  it('begins at most one swell a second', () => {
    const gate = new SwellGate(), begun: number[] = [];
    for (let i = 0; i < 100; i++) {
      const now = i / 10, from = gate.at(i % 2 === 0, now);
      // It begins if it is still wanted when its time comes, a tenth of a second on.
      if (i % 2 === 0 && from < now + 0.1) begun.push(from);
    }
    expect(begun.length).toBeGreaterThan(1);
    for (let i = 1; i < begun.length; i++) expect(begun[i] - begun[i - 1]).toBeGreaterThanOrEqual(SWELL_APART - 1e-9);
  });

  it('keeps swells apart over a stop and a new start', () => {
    const clock = { currentTime: 0 }, begun: number[] = [];
    const param = () => ({
      value: 0, cancelScheduledValues() {},
      // Of all that glides here, only the swell is bound above 0 and below 1.
      setTargetAtTime(value: number, at: number) { if (value > 0 && value < 1) begun.push(at); },
    });
    const node = () => ({
      gain: param(), frequency: param(), Q: param(), connect: (to: unknown) => to, disconnect() {},
      start() {}, stop() {}, setPeriodicWave() {},
    });
    const context = Object.assign(clock, {
      sampleRate: 100, createGain: node, createBiquadFilter: node, createOscillator: node, createBufferSource: node,
      createPeriodicWave: () => ({}), createBuffer: (_: number, length: number) => ({ getChannelData: () => new Float32Array(length) }),
    });
    const effects = new Effects(context as unknown as BaseAudioContext, node() as unknown as AudioNode);
    effects.start();
    effects.setMood(mood({ flying: true, speed: 1 }));
    clock.currentTime = 0.3;
    effects.stop();
    effects.start(); // still in flight
    expect(begun).toEqual([0, SWELL_APART]);
  });

  it('plays for hours without harsh notes or piling up sources, also over a sleep', () => {
    interface Source { frequency: { value: number }; from: number; to: number; freed: boolean; onended?: () => void }
    let sources: Source[] = [];
    const all: Source[] = [];
    const param = () => ({ value: 0, cancelScheduledValues() {}, setTargetAtTime() {}, setValueAtTime() {}, linearRampToValueAtTime() {} });
    const node = () => ({
      gain: param(), frequency: param(), detune: param(), Q: param(), connect: (to: unknown) => to, disconnect() {},
      setPeriodicWave() {},
    });
    const source = () => {
      const made = {
        ...node(), frequency: param(), from: 0, to: 0, freed: false, onended: undefined as (() => void) | undefined,
        start(at = 0) { made.from = at; }, stop(at: number) { made.to = at; }, disconnect() { made.freed = true; },
      };
      sources.push(made);
      all.push(made);
      return made;
    };
    const context = {
      currentTime: 0, sampleRate: 100, createGain: node, createBiquadFilter: node, createOscillator: source,
      createBufferSource: source, createPeriodicWave: () => ({}),
      createBuffer: (_: number, length: number) => ({ getChannelData: () => new Float32Array(length) }),
    };
    const music = new GeneratedMusic(context as unknown as BaseAudioContext, node() as unknown as AudioNode);
    music.setMood('warm');
    music.start();
    let made = 0, ended = 0;
    const run = (to: number) => {
      for (; context.currentTime < to; context.currentTime++) {
        if (context.currentTime % 97 === 0) music.setMood((['warm', 'open', 'sparse', 'hush'] as const)[(context.currentTime / 97) % 4]);
        const before = sources.length;
        music.update(context.currentTime + 3);
        made += sources.length - before;
        for (const s of sources) if (s.to <= context.currentTime) { s.onended!(); expect(s.freed).toBe(true); ended++; }
        sources = sources.filter((s) => !s.freed);
        expect(sources.length).toBeLessThan(90);
      }
    };
    run(3 * 3600);
    expect(made).toBeGreaterThan(1000);
    expect(ended).toBeGreaterThan(made - 60);

    // The effects stand on A and E: no note is a semitone from either, nor, for long, from another, also across moods.
    const notes = all.filter((s) => s.frequency.value > 0)
      .map((s) => ({ ...s, midi: Math.round(12 * Math.log2(s.frequency.value / 440)) + 69 })).sort((a, b) => a.from - b.from);
    expect(notes.filter((n) => [3, 5, 8, 10].includes(n.midi % 12))).toEqual([]);
    const clashes = notes.flatMap((a, i) => notes.slice(i + 1, i + 100).filter((b) =>
      [1, 11, 13].includes(Math.abs(a.midi - b.midi)) && Math.min(a.to, b.to) - Math.max(a.from, b.from) > 3));
    expect(clashes.length).toBe(0);

    context.currentTime += 8 * 3600;
    const before = sources.length;
    music.update(context.currentTime + 3);
    expect(sources.length - before).toBeLessThan(20);
    for (const s of sources.slice(before)) expect(s.from).toBeGreaterThanOrEqual(context.currentTime);
  });

  it('rests the context while it is off, and wakes it again', () => {
    vi.useFakeTimers();
    let state = 'running';
    const param = () => ({ value: 0, cancelScheduledValues() {}, setTargetAtTime() {} });
    const node = () => ({ gain: param(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(), connect() {} });
    const context = {
      currentTime: 0, createGain: node, createDynamicsCompressor: node, close: async () => {},
      suspend: async () => { state = 'suspended'; }, resume: async () => { state = 'running'; },
    };
    const silent = { start() {}, stop() {}, setMood() {}, setVolume() {}, update() {} };
    const effects = ['start', 'stop', 'setMood', 'setVolume', 'update'] as const;
    for (const name of effects) vi.spyOn(Effects.prototype, name).mockImplementation(() => {});
    const made = vi.fn(() => context as unknown as BaseAudioContext);
    // Effects make their noise as they are made.
    // The warp's sounds make their reverb and waves too.
    Object.assign(context, { createConvolver: node, createPeriodicWave: () => ({}), sampleRate: 100, createBuffer: (_: number, length: number) => ({ getChannelData: () => new Float32Array(length) }) });
    const sound = new Sound(made, () => silent);
    sound.prepare();
    expect(state).toBe('suspended');
    sound.start();
    expect([state, made.mock.calls.length]).toEqual(['running', 1]);
    sound.stop();
    vi.advanceTimersByTime(1000);
    sound.stop(); // asked again at each key, which must not put it off
    vi.advanceTimersByTime(2000);
    expect(state).toBe('suspended');
    sound.setHidden(true);
    sound.setHidden(false);
    sound.wake();
    expect(state).toBe('suspended');
    sound.start();
    sound.stop();
    sound.start(); // before it has come to rest
    vi.advanceTimersByTime(10000);
    expect(state).toBe('running');
    sound.stop();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('tells each moment of a warp once, and an early end', () => {
    const heard: string[] = [];
    const cues: WarpCues = {
      enter: (near) => heard.push(near ? 'near' : 'enter'), tunnel: () => heard.push('tunnel'),
      arrive: (seconds) => heard.push(`arrive ${seconds.toFixed(1)}`), end: () => heard.push('end'),
    };
    const watch = new WarpCueing();
    type Clocks = [TunnelClock?, NearClock?];
    const run = (...clocks: Clocks[]) => {
      heard.length = 0;
      for (const [tunnel, near] of [...clocks, []]) watch.step(tunnel, near, cues);
      return heard;
    };
    const stretch = { phase: 'stretch', seconds: 0 } as const, tunnel = { phase: 'tunnel', seconds: 1 } as const;
    const drop = (seconds: number) => ({ phase: 'drop', seconds }) as const;
    expect(run([stretch], [stretch], [tunnel], [tunnel], [drop(0)], [drop(IMPACT)], [drop(DROP - 0.01)]))
      .toEqual(['enter', 'tunnel', `arrive ${IMPACT.toFixed(1)}`]);
    expect(run([stretch], [tunnel])).toEqual(['enter', 'tunnel', 'end']);
    expect(run([tunnel], [stretch])).toEqual(['enter', 'tunnel', 'end', 'enter', 'end']); // a second one
    const flight = { seconds: 0, path: { lasts: 2.3 } };
    const at = (seconds: number): Clocks => [undefined, Object.assign(flight, { seconds })];
    heard.length = 0;
    for (const seconds of [0, 1, 2.3 - IMPACT + 0.01, 2.3, 2.3 + NEAR_AFTER]) watch.step(...at(seconds), cues);
    watch.step(undefined, undefined, cues);
    expect(heard).toEqual(['near', 'arrive 0.7']);
    expect(run(at(0), at(1))).toEqual(['near', 'end']);
  });

  /**
   * An audio context for the warp's sounds, as strict as the standard about curves, whose clock moves on at every
   * reading as a busy thread's does.
   */
  const warpContext = () => {
    interface Source { from: number; to: number; onended?: () => void }
    const sources: Source[] = [], heard = { cut: 0, duck: 0, crests: [] as number[] };
    let time = 10;
    const clock = { get currentTime() { return (time += 0.003); }, wait(seconds: number) { time += seconds; } };
    const param = (aims?: (value: number) => void) => {
      let value = 0, events: number[] = [];
      const curves: [number, number][] = [];
      const add = (at: number) => {
        if (curves.some(([from, to]) => at > from && at < to)) throw new Error('An event within a curve');
        events.push(at);
      };
      return {
        get value() { return value; },
        set value(to: number) { add(clock.currentTime); value = to; },
        setValueAtTime(_: number, at: number) { add(at); },
        linearRampToValueAtTime(to: number, at: number) { add(at); if (to > 0) heard.crests.push(at); },
        exponentialRampToValueAtTime(_: number, at: number) { add(at); },
        setTargetAtTime(to: number, at: number) { add(at); aims?.(to); },
        setValueCurveAtTime(_: Float32Array, at: number, lasts: number) {
          const end = at + lasts;
          if (!(lasts > 0) || events.some((e) => e > at && e < end) || curves.some(([from, to]) => at < to && end > from)) {
            throw new Error('A curve over another event');
          }
          curves.push([at, end]);
        },
        cancelScheduledValues(at: number) { events = events.filter((e) => e < at); },
      };
    };
    const node = () => ({
      gain: param(), frequency: param(), detune: param(), Q: param(), pan: param(), delayTime: param(), playbackRate: param(),
      connect: (to: unknown) => to, disconnect() { heard.cut++; }, setPeriodicWave() {},
    });
    const source = () => {
      const made = {
        ...node(), from: 0, to: Infinity, onended: undefined as (() => void) | undefined,
        start(at = 0) { made.from = at; }, stop(at = 0) { made.to = at; },
      };
      sources.push(made);
      return made;
    };
    const context = Object.assign(clock, {
      sampleRate: 100, createGain: node, createBiquadFilter: node, createStereoPanner: node, createDelay: node,
      createConvolver: node, createWaveShaper: node, createOscillator: source, createBufferSource: source,
      createPeriodicWave: () => ({}), createBuffer: (_: number, length: number) => ({ getChannelData: () => new Float32Array(length) }),
    });
    const duck = param((to) => { heard.duck = to; });
    const warp = new WarpSound(context as unknown as BaseAudioContext, node() as unknown as AudioNode, duck as unknown as AudioParam);
    return { context, sources, heard, warp };
  };

  it('crests at the impact whenever the cues come, and leaves nothing behind', () => {
    const warn = vi.spyOn(console, 'warn');
    const { context, sources, heard, warp } = warpContext();
    // Begun before the sound was on: nothing of it is heard.
    warp.tunnel();
    warp.arrive(IMPACT);
    warp.end();
    expect(sources.length).toBe(0);

    // The tunnel at once, early, on time or late; the goal with its full warning, a little, or none.
    for (const near of [false, true]) {
      for (const gap of [0, 0.01, STRETCH, STRETCH + 0.2]) {
        for (const seconds of [0, 0.01, 0.06, 0.09, IMPACT]) {
          sources.length = 0;
          warp.enter(near);
          context.wait(gap);
          warp.tunnel();
          context.wait(gap);
          const before = sources.length, now = context.currentTime;
          heard.crests.length = 0;
          warp.arrive(seconds);
          // Its swells are loudest on the picture's moment, or a gentle climb on if the cue came too late for one.
          // Nothing starts at the impact itself, which would be a hit.
          const crest = now + Math.max(seconds, 0.2);
          expect(heard.crests.filter((at) => Math.abs(at - crest) < 0.02).length).toBeGreaterThan(3);
          expect(Math.max(...heard.crests)).toBeLessThan(crest + 0.02);
          expect(sources.slice(before).every((s) => s.from < now + 0.05)).toBe(true);
          expect(sources.every((s) => Number.isFinite(s.to))).toBe(true);
          const cut = heard.cut;
          for (const s of sources) s.onended!();
          expect(heard.cut).toBe(cut + sources.length + 2); // and the warp's two buses
          expect(warp.sounding).toBe(false);
        }
      }
    }
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('breaks off all of a warp, also the one still ringing beside the next', () => {
    const { context, sources, heard, warp } = warpContext();
    warp.enter(false);
    warp.tunnel();
    warp.arrive(IMPACT);
    const first = sources.length;
    warp.enter(true);
    // The first rings on.
    expect(sources.slice(0, first).some((s) => s.to > context.currentTime + 2)).toBe(true);
    warp.end();
    for (const s of sources) expect(s.to).toBeLessThan(context.currentTime + 0.6);
    expect([warp.sounding, heard.duck]).toEqual([false, 1]);
  });

  it('loses only the warp to a fault in it, and gives the music back', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { context, sources, heard, warp } = warpContext();
    // Partway into the bed.
    context.createDelay = () => { throw new Error('no delay'); };
    expect(() => {
      warp.enter(true);
      warp.enter(true);
      warp.end();
    }).not.toThrow();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(sources.length).toBeGreaterThan(0);
    for (const s of sources) expect(s.to).toBeLessThanOrEqual(context.currentTime + 0.6);
    expect([warp.sounding, heard.duck]).toEqual([false, 1]);
    warn.mockRestore();
  });

  it('does nothing at the cues of a warp while the sound has not started', () => {
    const made = vi.fn();
    const sound = new Sound(made);
    sound.warp.enter(false);
    sound.warp.tunnel();
    sound.warp.arrive(IMPACT);
    sound.warp.end();
    expect(made).not.toHaveBeenCalled();
  });

  it('goes silent, and never throws, when the audio fails', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const broken = [
      () => { throw new Error('no audio'); },
      () => ({}) as BaseAudioContext,
    ];
    for (const make of broken) {
      const sound = new Sound(make);
      expect(() => {
        sound.start();
        sound.setMood(mood({ near: 'blackHole', closeness: 1, flying: true, speed: 1 }));
        sound.setMusicVolume(0.5);
        sound.setEffectsVolume(0.5);
        sound.playMusic(false);
        sound.chime();
        sound.update(10);
        sound.setHidden(true);
        sound.wake();
        sound.stop();
      }).not.toThrow();
    }
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });
});
