const KEY = 'space-voyage-frame-rate';

/** Whether drawing is held near 60 frames a second: it is, unless the player has turned that off. */
export class FrameChoice {
  capped = true;

  constructor(private readonly storage: () => Pick<Storage, 'getItem' | 'setItem'> = () => localStorage) {
    try { this.capped = storage().getItem(KEY) !== 'screen'; } catch { /* nothing is remembered */ }
  }

  toggle(): void {
    this.capped = !this.capped;
    try { this.storage().setItem(KEY, this.capped ? '60' : 'screen'); } catch { /* it just is not remembered */ }
  }
}
