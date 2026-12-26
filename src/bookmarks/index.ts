/** Bookmarks: the button on the visited place, a mark on each kept one, and their list. */
import type { Voyage } from '../game/Voyage';
import { displacement, type Position } from '../space/frames';
import { length } from '../space/vec3';
import { avoid as covered } from '../ui/Controls';
import { Mark } from '../ui/Markers';
import type { Rect } from '../ui/placing';
import { onPress } from '../ui/press';
import { distanceText } from '../ui/words';
import type { Place } from '../world/types';
import { whereabouts } from '../world/whereabouts';
import './bookmarks.css';
import { bookmarkKey, bookmarkOf, Bookmarks, keyOf, MOST, positionOf, type Bookmark } from './store';

/** The button is offered within so many arrival distances of the place named, or among a galaxy's stars. */
const AT = 3, AMONG = 1.2;
/** Radians: what looks this large needs no mark. */
const LARGE = 0.1;
const PAUSE = 125; // milliseconds between measurings and the slower updates
const SAID_STAYS = 6000; // milliseconds
export const FULL = `${MOST} places are bookmarked already. Remove one to keep another.`;

export interface Game {
  readonly voyage: Voyage;
  /** A jump is going on, or nothing more can be drawn. */
  busy(): boolean;
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

function makeButton(className: string, text: string, onClick?: () => void): HTMLButtonElement {
  const button = make('button', className, text);
  button.type = 'button';
  if (onClick) button.addEventListener('click', onClick);
  return button;
}

const write = (element: Element, text: string) => { if (element.textContent !== text) element.textContent = text; };

/** What is drawn for one bookmark. */
interface Marked {
  readonly root: HTMLElement;
  readonly mark: Mark;
  readonly fly: HTMLButtonElement;
}

export function startBookmarks(game: Game): { frame(now: number): void } {
  const { voyage } = game;
  const bookmarks = new Bookmarks(() => localStorage);
  const sights = document.querySelector<HTMLElement>('#sights')!;

  const bar = make('div');
  bar.id = 'bookmarks-bar';
  const toggle = makeButton('toggle', 'Bookmark');
  const opener = makeButton('list', 'Bookmarks ');
  opener.append(make('kbd', '', 'K'));
  opener.ariaKeyShortcuts = 'K';
  const said = make('p');
  said.role = 'status';
  toggle.hidden = opener.hidden = true;
  bar.append(toggle, opener, said);

  const panel = make('section');
  panel.id = 'bookmarks';
  panel.ariaLabel = 'Bookmarks';
  panel.tabIndex = -1;
  const rows = make('div', 'rows'), note = make('p', 'note');
  panel.append(make('h2', '', 'Bookmarks'), rows, note);
  document.body.append(bar, panel);

  let timer: ReturnType<typeof setTimeout> | undefined;
  const say = (text: string) => {
    said.textContent = text;
    clearTimeout(timer);
    timer = setTimeout(() => { said.textContent = ''; }, SAID_STAYS);
  };

  const marks = new Map<string, Marked>();
  let selected: string | undefined;
  /** The place that a bookmark is now, if it is one. Not made if it is not. */
  const liveOf = (bookmark: Bookmark) => voyage.places.find((place) =>
    place.name === bookmark.spot.near && keyOf(place.name, voyage.madeFrom(place)) === bookmarkKey(bookmark));
  const metres = (at: Position, radius: number, closest: number) => {
    const distance = length(displacement(voyage.flight.position, at));
    return closest > 0 ? Math.max(0, distance - radius) : distance;
  };

  const flyTo = (bookmark: Bookmark) => {
    if (game.busy()) return;
    const goal = liveOf(bookmark) ?? voyage.placeOf(bookmark.spot);
    if (!goal) return say('That place cannot be found any more.');
    selected = undefined;
    close();
    voyage.flyTo(goal);
  };

  const isOpen = () => panel.classList.contains('open');
  const close = () => {
    if (!isOpen()) return;
    panel.classList.remove('open');
    // Give the keyboard back to flight.
    if (panel.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  };
  const fill = () => {
    const at = [...rows.querySelectorAll('button')].indexOf(document.activeElement as HTMLButtonElement);
    // Before the rows go: the keyboard leaving the panel would close it.
    if (at >= 0) panel.focus();
    rows.replaceChildren(...bookmarks.list.map((bookmark) => {
      const row = make('div', 'row');
      const go = makeButton('go', '', () => flyTo(bookmark));
      go.append(make('span', 'name', bookmark.spot.near), make('span', 'distance'));
      const remove = makeButton('remove', 'Remove', () => {
        bookmarks.remove(bookmarkKey(bookmark));
        fill();
      });
      remove.ariaLabel = `Remove ${bookmark.spot.near}`;
      row.append(go, remove);
      return row;
    }));
    note.textContent = !bookmarks.list.length ? 'Nothing is kept yet. Press Bookmark at a place to keep it.'
      : bookmarks.kept ? '' : 'This browser is not keeping the bookmarks. They last until the page is closed.';
    distances();
    // Back to where the keyboard was, among what is left.
    if (at >= 0) rows.querySelectorAll('button')[at]?.focus();
  };
  const distances = () => {
    const shown = rows.querySelectorAll('.distance');
    bookmarks.list.forEach((bookmark, index) => {
      const live = liveOf(bookmark), { radius, closest } = live ?? bookmark;
      if (shown[index]) write(shown[index], distanceText(metres(live?.position ?? positionOf(bookmark), radius, closest)));
    });
  };
  const open = () => {
    // Never over the other panels, which are not this one's to close.
    if (isOpen() || game.busy() || document.querySelector('#help:not([hidden]), #destinations.open, #system-map.open')) return;
    bookmarks.load();
    fill();
    panel.classList.add('open');
    panel.focus();
  };

  /** The visited place, which the button is about. */
  let here: Place | undefined, named: Place | undefined;
  onPress(toggle, () => {
    if (!here || game.busy()) return;
    const bookmark = bookmarkOf(voyage, here), key = bookmarkKey(bookmark);
    let full = false;
    if (bookmarks.has(key)) bookmarks.remove(key);
    else full = !bookmarks.add(bookmark);
    if (full) say(FULL);
    else if (!bookmarks.kept) say('This browser is not keeping the bookmarks.');
    looked = -Infinity;
  });
  onPress(opener, open);

  panel.addEventListener('keydown', (event) => {
    event.stopPropagation();
    // A key still held from flying must not choose anything.
    if (event.repeat) return event.preventDefault();
    if (event.key === 'Escape' || event.code === 'KeyK') {
      event.preventDefault();
      close();
    }
  });
  panel.addEventListener('focusout', (event) => {
    if (!panel.contains(event.relatedTarget as Node | null) && document.hasFocus()) close();
  });
  addEventListener('focusin', (event) => { if (!panel.contains(event.target as Node)) close(); });
  addEventListener('keydown', (event) => {
    if (event.code === 'Escape') selected = undefined;
    if (event.code !== 'KeyK' || event.repeat || event.ctrlKey || event.metaKey || event.altKey || game.busy()) return;
    event.preventDefault();
    open();
  });
  document.querySelector('canvas')!.addEventListener('pointerdown', () => {
    selected = undefined;
    close();
  });

  const markFor = (key: string): Marked => {
    let marked = marks.get(key);
    if (marked) return marked;
    const root = make('div', 'bookmark');
    const fly = makeButton('fly', 'Fly there');
    marked = { root, mark: new Mark(root, 'under', fly), fly };
    const chosen = () => bookmarks.list.find((one) => bookmarkKey(one) === key);
    onPress(fly, () => { const one = chosen(); if (one) flyTo(one); });
    root.addEventListener('click', (event) => { if (event.target !== fly) selected = key; });
    root.addEventListener('dblclick', (event) => {
      const one = chosen();
      if (one && event.target !== fly) flyTo(one);
    });
    sights.append(root);
    marks.set(key, marked);
    return marked;
  };

  let looked = -Infinity, measured = -Infinity, trip: object | undefined;
  let rects: readonly Rect[] = [];
  const update = (now: number) => {
    const off = game.busy();
    if (off) close();
    if (off || (voyage.trip && voyage.trip !== trip)) selected = undefined;
    trip = voyage.trip;

    if (now - looked >= PAUSE) {
      looked = now;
      const at = voyage.flight.position;
      named = whereabouts(voyage.places, at, named);
      const reach = named.radius * Math.max(AT * named.arrival.distance, AMONG);
      here = !off && !voyage.trip && !named.empty && length(displacement(at, named.position)) <= reach ? named : undefined;
      toggle.hidden = !here;
      if (here) {
        const kept = bookmarks.has(keyOf(here.name, voyage.madeFrom(here)));
        write(toggle, kept ? 'Bookmarked' : 'Bookmark');
        toggle.ariaPressed = String(kept);
        toggle.title = kept ? 'Remove this bookmark' : 'Keep this place';
      }
      opener.hidden = off || !bookmarks.list.length;
      bar.hidden = off;
      if (isOpen()) distances();
    }

    const avoid = () => {
      if (now - measured >= PAUSE) {
        measured = now;
        const home = document.querySelector('#home-mark:not([hidden])');
        rects = [...covered(), ...(home ? [home.getBoundingClientRect()] : [])];
      }
      return rects;
    };
    // What was clicked in the view has words of its own.
    const picked = sights.querySelector(':scope > .words.chosen:not([hidden]) .name')?.textContent;
    const placed: Rect[] = [], kept = new Set<string>();
    for (const bookmark of off ? [] : bookmarks.list) {
      const key = bookmarkKey(bookmark), live = liveOf(bookmark), name = bookmark.spot.near;
      const { radius, closest } = live ?? bookmark, position = live?.position ?? positionOf(bookmark);
      const distance = length(displacement(voyage.flight.position, position));
      const { root, mark, fly } = markFor(key);
      kept.add(key);
      if (name === picked || distance * LARGE < radius) {
        mark.hide();
        continue;
      }
      const chosen = key === selected;
      root.classList.toggle('chosen', chosen);
      fly.hidden = !chosen;
      mark.at = undefined;
      // No radius: a small ring, as round a point.
      mark.show({ name, position, radius: 0 }, distanceText(metres(position, radius, closest)), { x: 0, y: 0 }, voyage.flight,
        () => [...avoid(), ...placed], now);
      if (mark.at) placed.push(mark.at);
    }
    for (const [key, { root }] of marks) {
      if (kept.has(key)) continue;
      root.remove();
      marks.delete(key);
    }
  };

  let failed = false;
  return {
    frame(now) {
      if (failed) return;
      // It must never stop the game's frames.
      try {
        update(now);
      } catch (error) {
        failed = true;
        bar.remove();
        panel.remove();
        for (const { root } of marks.values()) root.remove();
        console.warn(error);
      }
    },
  };
}
