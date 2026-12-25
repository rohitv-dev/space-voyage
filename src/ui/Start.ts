import { onPress } from './press';
import type { Seen } from './seen';

const WORDS = 'Welcome. Nothing here can go wrong. Where would you like to go?';

/** How this visit began. asked: the address has options of the game's. restored: the player is back where they were. */
export interface Visit { readonly asked: boolean; readonly restored: boolean; readonly clean: boolean }
export const newcomer = ({ asked, restored, clean }: Visit): boolean => !asked && !restored && !clean;
export const mayWelcome = (visit: Visit, seen: Pick<Seen, 'has'>): boolean => newcomer(visit) && !seen.has('start');

export interface Choices { saturn(): void; blackHole(): void; look(): void }

/** The first choice. Once closed, however that happened, it never comes back. It never takes the keyboard by itself. */
export class Start {
  constructor(private readonly element: HTMLElement, private readonly seen: Seen, choices: Choices) {
    for (const [name, choose] of Object.entries(choices) as [string, () => void][]) {
      onPress(element.querySelector<HTMLElement>(`[data-go="${name}"]`)!, () => { choose(); this.close(); });
    }
  }

  get isUp(): boolean { return !this.element.hidden; }

  show(): void {
    this.element.hidden = false;
    // Written a moment later, so that screen readers hear it.
    setTimeout(() => { this.element.querySelector('[role=status]')!.textContent = WORDS; }, 100);
  }

  close(): void {
    if (!this.isUp) return;
    this.seen.add('start');
    this.element.inert = true; // nothing can be pressed while it fades
    this.element.hidden = true;
  }
}
