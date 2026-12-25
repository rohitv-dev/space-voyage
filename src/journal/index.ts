import { Journal } from './journal';
import './journal.css';
import { pages } from './pages';
import { Panel } from './Panel';
import { shrink } from './picture';
import { arrivals, isOf, reached, Watch, within } from './reach';
import { openStore } from './store';
import type { Game, Page } from './types';

const EVERY = 250; // milliseconds
const PATIENCE = 5000; // milliseconds to wait for a picture: a jump holds the frames

/** The discovery journal. It only reads the game, on a timer of its own, so that it never disturbs a frame. */
export function startJournal(game: Game): void {
  const journal = new Journal(openStore(), pages);
  const placeOf = (page: Page) => game.places().find((place) => isOf(page, place))
    ?? (typeof page.of === 'string' ? undefined : game.listed(page.of, page.title));
  const aspect = () => innerWidth / innerHeight;
  /** Whether the page's place is reached right now. pictured: and shows in what a picture keeps. */
  const here = (page: Page, pictured = false) => {
    if (game.busy()) return false;
    const camera = game.camera();
    return game.places().some((place) => isOf(page, place) && reached(page, place, camera, aspect(), pictured));
  };

  /** The next frame, unless it is too long in coming. */
  const frame = () => new Promise<ImageBitmap>((done, failed) => {
    let late = false;
    const timer = setTimeout(() => { late = true; failed(new Error('No picture came')); }, PATIENCE);
    game.picture().then((bitmap) => {
      clearTimeout(timer);
      if (late) bitmap.close(); else done(bitmap);
    }, (error: unknown) => {
      clearTimeout(timer);
      failed(error);
    });
  });

  let warned = false;
  const photograph = async (page: Page, chosen: boolean): Promise<boolean> => {
    try {
      // The player's own picture may show whatever they like beside it.
      if (!here(page, !chosen)) return false;
      const bitmap = await frame();
      // It may have been left meanwhile.
      if (!here(page, !chosen)) {
        bitmap.close();
        return false;
      }
      const spot = game.spot();
      journal.illustrate(page.id, spot, await shrink(bitmap), chosen ? Date.now() : undefined);
      panel.refresh();
      return true;
    } catch (error) {
      if (!warned) console.warn(error);
      warned = true;
      return false;
    }
  };
  /** One picture after another. */
  let taking: Promise<unknown> = Promise.resolve();
  /** chosen: the player asked for it. */
  const take = (page: Page, chosen: boolean) => {
    const taken = taking.then(() => photograph(page, chosen));
    taking = taken;
    return taken;
  };

  const panel: Panel = new Panel(journal, {
    here: (page) => here(page),
    take: (page) => take(page, true),
    placeOf,
    earth: () => game.places().find((place) => !place.catalogue && place.name === 'Earth'),
    busy: () => game.busy(),
    go: (page) => {
      const goal = placeOf(page);
      if (goal) game.goTo(goal);
    },
  });
  addEventListener('keydown', (event) => {
    if (event.code !== 'KeyJ' || event.repeat || event.ctrlKey || event.metaKey || event.altKey || game.busy()) return;
    event.preventDefault();
    panel.toggle();
  });

  const watch = new Watch(), arrived = arrivals();
  let looked = performance.now();
  /** The game was busy since the last look, as it is all through a jump. */
  let jumped = false;
  void journal.load().then(() => {
    panel.refresh();
    const timer = setInterval(() => {
      try {
        if (game.paused?.()) {
          looked = performance.now();
          return;
        }
        // Also once the game has stopped, when nothing may be chosen any more.
        if (game.busy()) {
          jumped = true;
          panel.close();
          panel.hush();
        }
        if (document.hidden || game.busy()) return;
        const places = game.places(), camera = game.camera();
        const close: string[] = [], near: string[] = [];
        for (const page of journal.pages) {
          if (journal.entries.has(page.id)) continue;
          const around = places.filter((one) => isOf(page, one) && within(page, one, camera));
          if (around.length) close.push(page.id);
          if (around.some((one) => reached(page, one, camera, aspect()))) near.push(page.id);
        }
        const now = performance.now(), seconds = (now - looked) / 1000;
        looked = now;
        // Nothing fills in an automatic flight: its goal does as soon as it ends. Where a jump ends is certain, so what
        // is reached there fills at once, before the player has moved on.
        const found = watch.look(arrived(close, near), seconds, game.flying(), jumped)
          .filter((id) => journal.find(id, game.spot()))
          .map((id) => journal.pages.find((one) => one.id === id)!);
        jumped = false;
        if (found.length) {
          panel.announce(found.map((page) => page.title));
          game.found?.();
        }
        // The picture is of this moment, or there is none until the player takes one.
        for (const page of found) void take(page, false); // the tick does not wait for it
        if (panel.isOpen) panel.refresh();
      } catch (error) {
        console.warn(error);
        clearInterval(timer);
      }
    }, EVERY);
  });
}
