import type { Position } from '../space/frames';
import type { WarpCues } from '../game/warpCues';
import type { Place } from '../world/types';
import { QUIET } from './mood';
import { readMood } from './read';
import { Sound } from './Sound';

/** Milliseconds between readings of the game. */
const EVERY = 250;

/** All that the sound may know of the game. main.ts hands it over. */
export interface Game {
  places(): readonly Place[];
  position(): Position;
  /** Metres per second. */
  speed(): number;
  /** Whether an automatic flight is under way. */
  flying(): boolean;
  /** Nothing more can be drawn. */
  stopped(): boolean;
}

/** Whether the player wants sound, and word of when that changes. */
export interface Choice {
  readonly on: boolean;
  listen(changed: () => void): void;
}

/** The game's sound. It reads the game on a timer of its own, so that it never disturbs a frame. */
export function startSound(game: Game, choice: Choice): { chime(): void; readonly warp: WarpCues } {
  const sound = new Sound();
  let mood = QUIET;
  const read = () => sound.setMood(mood = readMood(game.places(), game.position(), game.speed(), game.flying(), mood.flying));
  let timer: ReturnType<typeof setInterval> | undefined;
  /** A fault in reading ends the sound, and nothing else. */
  const safely = (run: () => void) => {
    try { run(); } catch (error) {
      console.warn('The sound stopped.', error);
      clearInterval(timer);
      timer = undefined;
      sound.stop();
    }
  };
  /** Begins or ends it, as is wanted. It is heard only once the player has clicked, tapped or pressed a key. */
  const apply = () => safely(() => {
    if (!timer) return;
    if (!choice.on || game.stopped()) return sound.stop();
    read();
    sound.start();
  });
  timer = setInterval(() => safely(() => {
    if (game.stopped()) sound.stop();
    else if (choice.on) read();
  }), EVERY);
  // A finger counts for the browser only as it lifts.
  for (const type of ['pointerdown', 'pointerup', 'touchend', 'keydown']) addEventListener(type, apply);
  choice.listen(apply);
  document.addEventListener('visibilitychange', () => sound.setHidden(document.hidden));
  // Made now, while the ship is still, also for one who has it off. The player may also have clicked while this was loading.
  if (!game.stopped()) sound.prepare();
  apply();
  if (document.hidden) sound.setHidden(true);
  return { chime: () => sound.chime(), warp: sound.warp };
}
