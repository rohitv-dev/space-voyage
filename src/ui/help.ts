/** The card that says how to play, with the settings on a second page. The game goes on behind it. */
export class Help {
  /** The button that had the keyboard when the card was opened. */
  private opener?: HTMLElement;

  constructor(private readonly card: HTMLElement, private readonly button: HTMLElement) {
    button.ariaExpanded = 'false';
  }

  /** Shows one of the card's pages, from its top. */
  turn(page: 'play' | 'settings'): void {
    for (const part of this.card.querySelectorAll<HTMLElement>('[data-shows]')) part.hidden = part.dataset.shows !== page;
    for (const tab of this.card.querySelectorAll<HTMLElement>('[data-page]')) tab.ariaPressed = String(tab.dataset.page === page);
    this.card.scrollTop = 0;
  }

  get isOpen(): boolean { return !this.card.hidden; }
  get focused(): boolean { return this.card.contains(document.activeElement); }

  open(): void {
    if (this.isOpen) return;
    const active = document.activeElement;
    this.opener = active instanceof HTMLButtonElement ? active : undefined;
    this.card.hidden = false;
    this.button.ariaExpanded = 'true';
    this.turn('play');
    this.card.focus(); // not a button in it, so that Space still flies and presses nothing
  }

  close(): void {
    if (!this.isOpen) return;
    const had = this.focused;
    this.card.hidden = true;
    this.button.ariaExpanded = 'false';
    if (!had) return;
    this.opener?.focus();
    if (this.focused) (document.activeElement as HTMLElement).blur();
  }
}
