const KEY = 'space-voyage-sound';

/** Whether the player wants sound: on, unless they have turned it off. Where it cannot be remembered, it holds for this visit. */
export class SoundChoice {
  on = true;
  private changed = () => {};

  constructor(private readonly storage: () => Pick<Storage, 'getItem' | 'setItem'> = () => localStorage) {
    try { this.on = storage().getItem(KEY) !== 'off'; } catch { /* nothing is remembered */ }
  }

  toggle(): void {
    this.on = !this.on;
    try { this.storage().setItem(KEY, this.on ? 'on' : 'off'); } catch { /* it just is not remembered */ }
    this.changed();
  }

  /** One listener: the sound. */
  listen(changed: () => void): void { this.changed = changed; }
}
