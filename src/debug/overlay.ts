import { GPUTimer, type WebGPURenderer } from 'three/webgpu';

const SAMPLES = 90;
const median = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0;
const average = (values: number[]) => values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);

/** GPU time per pass and memory use. Chrome rounds GPU timings, so each figure is the median of many frames. */
export class Overlay {
  private readonly times = new Map<string, number[]>();
  private readonly frames: number[] = [];
  private readonly free = new Map<string, GPUTimer[]>();
  private lastFrame = 0;
  private lastDraw = 0;

  constructor(private readonly renderer: WebGPURenderer, private readonly element: HTMLElement, private readonly gpuName: string) {}

  /** Runs one pass and records its GPU time. */
  pass(name: string, run: () => void): void {
    const pool = this.free.get(name) ?? [];
    this.free.set(name, pool);
    const timer = pool.pop() ?? new GPUTimer(this.renderer);
    timer.begin();
    run();
    void timer.end().then((result) => {
      pool.push(timer);
      if (result) this.record(this.times, name, result.delta);
    });
  }

  endFrame(now: number, extra: string[]): void {
    if (this.lastFrame) { this.frames.push(now - this.lastFrame); if (this.frames.length > SAMPLES) this.frames.shift(); }
    this.lastFrame = now;
    if (now - this.lastDraw < 250) return;
    this.lastDraw = now;
    const { memory } = this.renderer.info;
    const passes = Object.entries(this.report().passes).map(([name, ms]) => `${name.padEnd(14)}${ms.toFixed(2)} ms`);
    this.element.textContent = [
      this.gpuName, ...passes,
      `frame         ${average(this.frames).toFixed(1)} ms, worst ${Math.max(0, ...this.frames).toFixed(1)}`,
      `textures      ${memory.textures}, ${((memory as { total?: number }).total ?? 0) / 2 ** 20 | 0} MB total`,
      ...extra,
    ].join('\n');
  }

  /** The time until the next frame is not one of the game's. */
  pause(): void { this.lastFrame = 0; }

  reset(): void { this.times.clear(); }

  report(): { passes: Record<string, number>; samples: number } {
    const passes: Record<string, number> = {};
    let samples = Infinity;
    for (const [name, values] of this.times) { passes[name] = median(values); samples = Math.min(samples, values.length); }
    return { passes, samples: Number.isFinite(samples) ? samples : 0 };
  }

  private record(into: Map<string, number[]>, name: string, value: number): void {
    const values = into.get(name) ?? [];
    into.set(name, values);
    values.push(value);
    if (values.length > SAMPLES) values.shift();
  }
}
