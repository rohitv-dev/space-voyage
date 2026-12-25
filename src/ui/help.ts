/** The card that says how to play. The game goes on behind it. */
export class Help {
  /** The button that had the keyboard when the card was opened. */
  private opener?: HTMLElement;

  constructor(private readonly card: HTMLElement, private readonly button: HTMLElement) {
    button.ariaExpanded = 'false';
  }

  get isOpen(): boolean { return !this.card.hidden; }
  get focused(): boolean { return this.card.contains(document.activeElement); }

  open(): void {
    if (this.isOpen) return;
    const active = document.activeElement;
    this.opener = active instanceof HTMLButtonElement ? active : undefined;
    this.card.hidden = false;
    this.button.ariaExpanded = 'true';
    this.card.scrollTop = 0;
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
