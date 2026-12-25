import { displacement } from '../space/frames';
import { length } from '../space/vec3';
import { distanceText, originText } from '../ui/words';
import type { Destination, Place } from '../world/types';
import { newestFirst } from './entries';
import type { Journal } from './journal';
import { CHAPTERS, type Page } from './types';

const LARGEST_FILE = 20 * 1024 * 1024; // bytes
const LINE_STAYS = 6000; // milliseconds
const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const DAMAGED = 'That file is not a journal, or it is damaged.';

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

function makeButton(className: string, text: string, onClick: () => void): HTMLButtonElement {
  const button = make('button', className, text);
  button.type = 'button';
  button.addEventListener('click', onClick);
  return button;
}

/** What the panel needs from the game. */
export interface Ways {
  placeOf(page: Page): Destination | undefined;
  earth(): Destination | undefined;
  busy(): boolean;
  go(page: Page): void;
  /** Whether the page's place is reached right now. */
  here(page: Page): boolean;
  /** Takes a new picture of it. false if it could not. */
  take(page: Page): Promise<boolean>;
}

/** The journal: its button, its panel, and the line that tells of a new page. The game goes on behind it. */
export class Panel {
  private readonly element = make('section');
  private readonly button = makeButton('', 'Journal ', () => { if (!this.ways.busy()) this.open(); });
  /** Always on the page, so that screen readers hear it change, as the next two. */
  private readonly line = make('p');
  private readonly told = make('p', 'told');
  private readonly unsaved = make('p', 'unsaved', 'This browser is not keeping the journal. Save it to a file to be safe.');
  private readonly content = make('div', 'pages');
  /** Where each page stands: its hint, and once found its row and what that opens. */
  private readonly slots = new Map<Page, HTMLElement>();
  /** The found pages, newest first, above the chapters, which keep the hints of the others. */
  private readonly found: HTMLElement;
  private readonly chapters: HTMLElement[] = [];
  /** While pages move: that takes the keyboard from them for a moment, which must not close the panel. */
  private moving = false;
  private opened?: Page;
  /** Pages whose picture was asked for by button and has not come. */
  private readonly taking = new Set<Page>();
  private lineTimer?: ReturnType<typeof setTimeout>;
  /** Keys pressed while the panel had them. */
  private readonly pressed = new Set<string>();

  constructor(private readonly journal: Journal, private readonly ways: Ways) {
    const { element, button, line, told } = this;
    button.id = 'journal-button';
    button.append(make('kbd', '', 'J'));
    line.id = 'journal-line';
    line.role = told.role = 'status';

    const group = (name: string) => {
      const section = make('section');
      section.role = 'group';
      section.ariaLabel = name;
      section.append(make('h2', '', name));
      this.content.append(section);
      return section;
    };
    this.found = group('Found');
    for (const chapter of CHAPTERS) {
      const section = group(chapter);
      this.chapters.push(section);
      for (const page of journal.pages) {
        if (page.chapter !== chapter) continue;
        const slot = make('div', 'page');
        const hint = make('p', 'hint', page.hint);
        hint.tabIndex = -1; // so that the arrows reach it, and scroll to it
        slot.append(hint);
        this.slots.set(page, slot);
        section.append(slot);
      }
    }

    const file = make('input');
    file.type = 'file';
    file.accept = '.json';
    file.hidden = true;
    file.addEventListener('change', () => {
      const chosen = file.files?.[0];
      file.value = ''; // so that the same file can be chosen again
      if (chosen) void this.load(chosen);
    });
    const files = make('div', 'files');
    files.append(makeButton('', 'Save to a file', () => void this.save()), makeButton('', 'Load from a file', () => file.click()), file);

    element.id = 'journal';
    element.ariaLabel = 'Journal';
    element.tabIndex = -1;
    element.append(this.content, files, told, this.unsaved);
    element.addEventListener('keydown', (event) => this.keyDown(event));
    element.addEventListener('keyup', (event) => {
      // Flight must still hear the release of a key that was held before the panel opened.
      if (this.pressed.delete(event.code)) event.stopPropagation();
    });
    // A click outside closes the panel. Switching to another window, as to choose a file, does not.
    element.addEventListener('focusout', (event) => {
      if (!this.moving && !element.contains(event.relatedTarget as Node | null) && document.hasFocus()) this.close();
    });
    // The keyboard elsewhere, as in the help or the list, closes it even if it had not the keyboard.
    addEventListener('focusin', (event) => { if (!element.contains(event.target as Node)) this.close(); });
    // The panel last, so that it covers the line.
    document.body.append(button, line, element);
    this.refresh();
  }

  get isOpen(): boolean { return this.element.classList.contains('open'); }

  open(): void {
    // Never over the help or the list of places, which are not the journal's to close.
    if (this.isOpen || document.querySelector('#help:not([hidden]), #destinations.open')) return;
    this.told.textContent = '';
    void this.journal.sync(); // another tab may have filled pages
    this.refresh();
    if (this.opened) this.choose(this.opened); // every page starts shut
    this.element.classList.add('open');
    this.content.scrollTop = 0; // where the newest page is
    this.element.focus();
  }

  close(): void {
    if (!this.isOpen) return;
    this.element.classList.remove('open');
    this.pressed.clear();
    // Give the keyboard back to flight.
    if (this.element.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  }

  toggle(): void {
    if (this.isOpen) this.close(); else this.open();
  }

  /**
   * Brings it up to date. A page only ever goes from hint to row, a hint with the keyboard hands it to its row, and the
   * row goes up among the found.
   */
  refresh(): void {
    for (const [page, slot] of this.slots) {
      const entry = this.journal.entries.get(page.id);
      if (!entry) continue;
      let day = slot.querySelector('.day');
      if (!day) {
        const row = makeButton('row', '', () => this.choose(page));
        row.ariaExpanded = 'false';
        day = make('span', 'day');
        row.append(make('span', '', page.title), day);
        const hint = slot.firstElementChild!;
        slot.append(row);
        // Before the hint goes: the keyboard leaving the panel would close it.
        if (document.activeElement === hint) row.focus();
        hint.remove();
      }
      const text = DAY.format(entry.found);
      if (day.textContent !== text) day.textContent = text;
    }
    this.sort();
    if (this.opened) this.update(this.opened);
    this.unsaved.hidden = this.journal.saved;
  }

  /** Puts the found pages in their order, moving only what is out of place, and hides what is empty. */
  private sort(): void {
    const held = document.activeElement as HTMLElement | null;
    this.moving = true;
    const order = newestFirst(this.journal.pages, this.journal.entries);
    order.forEach((page, at) => {
      const slot = this.slots.get(page)!, there = this.found.children[at + 1]; // after the heading
      if (there !== slot) this.found.insertBefore(slot, there ?? null);
    });
    this.found.hidden = !order.length;
    for (const chapter of this.chapters) chapter.hidden = !chapter.querySelector('.page');
    // Back to what had the keyboard, if a move took it.
    if (held && held !== document.activeElement && this.element.contains(held)) held.focus({ preventScroll: true });
    this.moving = false;
  }

  /** Tells of the pages just filled, at once: a line still shown gives way. */
  announce(titles: readonly string[]): void {
    const last = titles[titles.length - 1];
    this.line.textContent = titles.length === 1 ? `New page: ${last}` : `New pages: ${titles.slice(0, -1).join(', ')} and ${last}`;
    this.line.classList.add('shown');
    clearTimeout(this.lineTimer);
    this.lineTimer = setTimeout(() => this.hush(), LINE_STAYS);
  }

  /** Takes the line away. */
  hush(): void {
    clearTimeout(this.lineTimer);
    this.line.classList.remove('shown');
  }

  /** Opens a page in place, or shuts it. One is open at a time. */
  private choose(page: Page): void {
    const before = this.opened;
    if (before) {
      const slot = this.slots.get(before)!;
      slot.querySelector('.detail')?.remove();
      slot.querySelector('.row')!.ariaExpanded = 'false';
    }
    this.opened = before === page ? undefined : page;
    if (this.opened) {
      this.show(page);
      this.slots.get(page)!.scrollIntoView({ block: 'nearest' });
    }
  }

  private show(page: Page): void {
    const slot = this.slots.get(page)!;
    const detail = make('div', 'detail');
    detail.append(make('div', 'picture', 'No picture yet'), ...page.facts.map((fact) => make('p', '', fact)));
    const place = this.ways.placeOf(page), earth = this.ways.earth();
    if (place) {
      const parts: string[] = [];
      if (earth && place !== earth) parts.push(`${distanceText(length(displacement(earth.position, place.position)))} from Earth`);
      parts.push(originText(place as Place)); // it reads the origin alone
      detail.append(make('p', 'where', parts.join(' · ')));
    }
    detail.append(makeButton('go', 'Go there', () => {
      if (this.ways.busy()) return;
      this.close();
      this.ways.go(page);
    }));
    slot.querySelector('.detail')?.remove();
    slot.querySelector('.row')!.ariaExpanded = 'true';
    slot.append(detail);
    this.update(page);
  }

  /** The picture and its button of an open page, changed in place so that the keyboard stays where it is. */
  private update(page: Page): void {
    const detail = this.slots.get(page)!.querySelector('.detail');
    if (!detail) return;
    const image = this.journal.entries.get(page.id)?.picture?.image;
    if (image) {
      const old = detail.querySelector('.picture')!;
      let shown = old instanceof HTMLImageElement ? old : undefined;
      if (!shown) {
        shown = make('img', 'picture');
        shown.alt = page.title;
        shown.decoding = 'async';
        old.replaceWith(shown);
      }
      if (shown.getAttribute('src') !== image) shown.src = image;
    }
    const go = detail.querySelector<HTMLElement>('.go')!;
    let take = detail.querySelector<HTMLButtonElement>('.take');
    if (!this.ways.here(page)) {
      // Before it goes: the keyboard leaving the panel would close it.
      if (take && document.activeElement === take) go.focus();
      take?.remove();
      return;
    }
    if (!take) {
      take = makeButton('take', '', () => void this.takeNew(page));
      go.after(take);
    }
    const text = image ? 'Take a new picture' : 'Take a picture';
    if (take.textContent !== text) take.textContent = text;
    // Not disabled, which would drop the keyboard.
    take.ariaDisabled = String(this.taking.has(page));
  }

  private async takeNew(page: Page): Promise<void> {
    if (this.taking.has(page) || this.ways.busy()) return;
    this.told.textContent = '';
    this.taking.add(page);
    this.update(page);
    const taken = await this.ways.take(page);
    this.taking.delete(page);
    this.refresh();
    if (!taken) this.told.textContent = 'That picture could not be taken.';
  }

  private async save(): Promise<void> {
    await this.journal.sync(); // another tab's pages belong in the file too
    const url = URL.createObjectURL(new Blob([this.journal.text()], { type: 'application/json' }));
    const link = make('a');
    link.href = url;
    link.download = 'space-voyage-journal.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  private async load(file: File): Promise<void> {
    this.told.textContent = '';
    let added: number | undefined;
    try {
      if (file.size <= LARGEST_FILE) added = await this.journal.take(await file.text());
    } catch (error) {
      console.warn(error);
    }
    this.refresh();
    this.told.textContent = added === undefined ? DAMAGED
      : added ? `Added ${added} ${added === 1 ? 'page' : 'pages'}.` : 'Nothing new in that file.';
  }

  /** Enter and Space on a button need no code here: the browser turns them into a click. */
  private keyDown(event: KeyboardEvent): void {
    event.stopPropagation();
    // A key still held from flying, such as W or Space, must not choose anything.
    if (event.repeat && !this.pressed.has(event.code)) {
      event.preventDefault();
      return;
    }
    this.pressed.add(event.code);
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const step = event.code === 'ArrowDown' ? 1 : event.code === 'ArrowUp' ? -1 : 0;
    if (step) {
      event.preventDefault();
      this.moveBy(step);
    } else if (event.key === 'Escape' || (event.code === 'KeyJ' && !event.repeat)) {
      event.preventDefault();
      this.close();
    }
  }

  /** Up and down go round the buttons and the hints, as they stand on the page. */
  private moveBy(step: number): void {
    const ring = [...this.element.querySelectorAll<HTMLElement>('button, .hint')], now = ring.indexOf(document.activeElement as HTMLElement);
    const next = now < 0 ? (step > 0 ? 0 : ring.length - 1) : (now + step + ring.length) % ring.length;
    ring[next]?.focus();
  }
}
