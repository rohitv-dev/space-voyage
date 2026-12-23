import { PlayerError } from '../PlayerError';

const LOST = 'The graphics card stopped. Refresh to go on.';

/** The words that cover the game while it starts, and when it cannot go on. */
export class Message {
  /** Set once nothing more can be drawn. Nothing replaces or hides the words then. */
  stopped = false;

  constructor(private readonly element: Pick<HTMLElement, 'textContent' | 'hidden'>) {}

  /** The graphics card is gone. Returns what the player is told. */
  lost(): string {
    this.stopped = true;
    this.say(LOST);
    return LOST;
  }

  /** Starting up went wrong. */
  failed(error: unknown): void {
    if (!this.stopped) this.say(error instanceof PlayerError ? error.message : 'Something went wrong while starting. Details are in the browser console.');
  }

  /** The game has started. */
  ready(): void { if (!this.stopped) this.element.hidden = true; }

  private say(text: string): void {
    this.element.textContent = text;
    this.element.hidden = false;
  }
}
