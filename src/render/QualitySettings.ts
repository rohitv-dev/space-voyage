import type { WebGPURenderer } from 'three/webgpu';
import { chooseTier, detail, drawSize, QualityControl, tierNames, tiers, type TierName } from './quality';
import type { Scene } from './Scene';

export type Choice = 'auto' | TierName;

const KEY = 'space-voyage-quality';
function load(): Choice {
  try {
    const saved = localStorage.getItem(KEY);
    return tierNames.find((name) => name === saved) ?? 'auto';
  } catch { return 'auto'; } // storage can be blocked
}
function save(choice: Choice): void {
  try { localStorage.setItem(KEY, choice); } catch { /* it just is not remembered */ }
}

/** Set by tests and benchmarks, whose pictures must not depend on this machine's speed. */
export interface FixedQuality {
  /** Always the high tier at full detail, whatever the player chose. */
  readonly fixed: boolean;
  readonly width?: number;
  readonly height?: number;
  readonly scale?: number; // disc resolution, as a share of the full size
  readonly steps?: number;
  readonly ground?: number; // detail of rocky worlds, 0..1, as the high tier has it at that level
}

/** Decides how large and how detailed to draw, from the window, the player's choice and the card's speed. */
export class QualitySettings {
  choice: Choice;
  /** The best tier this card can manage. */
  best: TierName = 'high';
  /** Milliseconds per million pixels, from the start-up test. */
  speed = 0;
  private control = new QualityControl();
  private full = false;

  constructor(private readonly renderer: WebGPURenderer, private readonly scene: Scene, private readonly override: FixedQuality) {
    this.choice = override.fixed ? 'high' : load();
    renderer.setPixelRatio(1);
    this.apply();
  }

  get level(): number { return this.control.level; }
  get label(): string { return this.choice === 'auto' ? `automatic (${this.best})` : this.choice; }

  /** Takes the time one frame of the hardest view needed at the current size. */
  measured(ms: number): void {
    const { width, height } = this.renderer.domElement;
    this.speed = (ms * 1e6) / (width * height);
    this.fit();
  }

  /** Call when the window changes size. */
  fit(): void {
    if (!this.override.fixed) this.best = chooseTier(this.speed, innerWidth * this.density, innerHeight * this.density);
    this.apply();
  }

  /** Moves to the player's next choice. */
  next(): void {
    if (this.override.fixed) return;
    const order: Choice[] = ['auto', ...tierNames];
    this.choice = order[(order.indexOf(this.choice) + 1) % order.length];
    save(this.choice);
    this.control = new QualityControl();
    this.apply();
  }

  /** Full detail of the tier while asked for, without forgetting the level that frames led to. */
  setFull(full: boolean): void {
    this.full = full;
    this.applyDetail();
  }

  /** Watches how long frames take, and adjusts detail to match. */
  frame(ms: number): void { if (!this.override.fixed && this.control.frame(ms)) this.applyDetail(); }

  private get tier() { return tiers[this.choice === 'auto' ? this.best : this.choice]; }
  /** Display scaling: screen pixels per window pixel. */
  private get density(): number { return this.override.fixed ? 1 : devicePixelRatio; }

  private apply(): void {
    const { width = innerWidth, height = innerHeight, scale } = this.override;
    const size = drawSize(this.tier, width * this.density, height * this.density);
    this.renderer.setSize(size.width, size.height, false);
    this.renderer.domElement.style.width = `${width}px`;
    this.renderer.domElement.style.height = `${height}px`;
    this.scene.resize(size.width, size.height, scale ?? this.tier.disc[0], size.width / width);
    this.applyDetail();
  }

  private applyDetail(): void {
    const wanted = detail(this.tier, this.full ? 1 : this.level);
    const { scale: share = wanted.share, steps = wanted.steps, ground } = this.override;
    const { bumps, pairs } = ground === undefined ? wanted : detail(tiers.high, ground);
    this.scene.setDetail({ share, steps, bumps, pairs });
  }
}
