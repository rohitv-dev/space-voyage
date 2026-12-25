import type { Position } from '../space/frames';
import type { Place } from '../world/types';
import { systemHere, systemsOf } from './model';
import { Panel } from './Panel';
import './systemmap.css';

const EVERY = 250; // milliseconds

export interface Game {
  places(): readonly Place[];
  position(): Position;
  goTo(place: Place): void;
  /** A jump is going on, or nothing more can be drawn. */
  busy(): boolean;
}

/** The map of the planets around the ship. It only reads the game, on a timer of its own, so that it never disturbs a frame. */
export function startSystemMap(game: Game): void {
  const panel = new Panel({ busy: () => game.busy(), go: (place) => game.goTo(place) });
  addEventListener('keydown', (event) => {
    if (event.code !== 'KeyN' || event.repeat || event.ctrlKey || event.metaKey || event.altKey || game.busy()) return;
    event.preventDefault();
    panel.toggle();
  });

  let current: string | undefined;
  const timer = setInterval(() => {
    try {
      // Also once the game has stopped, when nothing may be chosen any more.
      if (game.busy()) return panel.close();
      if (document.hidden) return;
      const position = game.position();
      const system = systemHere(systemsOf(game.places()), position, current);
      current = system?.star.name;
      panel.show(system, position);
    } catch (error) {
      console.warn(error);
      clearInterval(timer);
    }
  }, EVERY);
}
