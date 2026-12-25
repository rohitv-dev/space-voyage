/** Photo mode: the moment is held, the player may turn, zoom and expose, and save the frame without the interface. */
import type { Moment } from '../render/Layer';
import type { Pose } from '../render/view';
import { onPress } from '../ui/press';
import { fileName, stepped, stopsText, turned, zoomed } from './framing';
import './photo.css';
import type { Still } from './still';

/** Pixels of drag that an arrow key turns by in a second: 1 radian, as in flight. */
const ARROWS = 400;
const KEY_ZOOM = 1.1; // a press of + or -
const WHEEL_ZOOM = 0.001; // per pixel turned
const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h4l2-3h4l2 3h4v11H4zM12 10a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7"/></svg>';

/** All that photo mode may know of the game, and the few things it may change. main.ts hands it over. */
export interface Game {
  readonly canvas: HTMLCanvasElement;
  camera(): Pose;
  /** The name of where the player is, for the file. */
  place(): string;
  /** Not stopped and not in a jump. */
  available(): boolean;
  readonly still: Still;
  /** post/Finish: held stops the eye adapting, compensation is a factor on the exposure. */
  readonly finish: { held: boolean; readonly compensation: { value: number } };
  /** Full detail of the chosen quality, until given back. */
  readonly quality: { setFull(full: boolean): void };
  /** Drops what was dragged before. */
  resume(): void;
}

export interface Photo {
  readonly open: boolean;
  close(): void;
  /** The moment to draw while open, seen as the player has it. */
  frame(moment: Moment): Moment;
  /** Call it in the task that drew the frame, as a WebGPU canvas can only be read then. */
  drawn(): void;
}

export function startPhoto(game: Game): Photo {
  const root = document.createElement('div');
  root.id = 'photo';
  root.hidden = true;
  root.tabIndex = -1;
  root.role = 'dialog';
  root.ariaLabel = 'Photo mode';
  root.innerHTML = `<div class="panel">
<p class="hint">Drag or arrows: look · wheel, pinch or + −: zoom · [ ]: exposure · T or Esc: close</p>
<div class="buttons"><button type="button" class="darker" aria-label="Darker">−</button><output aria-label="Exposure"></output><button type="button" class="brighter" aria-label="Brighter">+</button><button type="button" class="save">Save</button><button type="button" class="close">Close</button></div>
<p class="told" role="status"></p>
</div>`;
  document.body.append(root);
  const part = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;

  let view: Pose | undefined;
  let first = 50, stops = 0, wanted = false, saving = false;
  let before: HTMLElement | undefined;
  const arrows = new Set<string>();
  /** Fingers or the mouse that are down on the view. */
  const pointers = new Map<number, { x: number; y: number }>();

  const expose = (to: number) => {
    stops = to;
    game.finish.compensation.value = 2 ** stops;
    part('output').textContent = stopsText(stops);
  };
  const zoom = (by: number) => { if (view) view = zoomed(view, by, first); };

  /** Moves the keyboard without the panels hearing that it moved, which would close them. */
  const quietly = (move: () => void) => {
    // Only focusout and focusin: on blur the bar lets go of a held Forward.
    const swallow = (event: Event) => event.stopImmediatePropagation();
    addEventListener('focusout', swallow, true);
    addEventListener('focusin', swallow, true);
    move();
    removeEventListener('focusout', swallow, true);
    removeEventListener('focusin', swallow, true);
  };

  const open = () => {
    if (view || !game.available()) return;
    view = game.camera();
    first = view.fov;
    expose(0);
    part('.told').textContent = '';
    game.still.held = game.finish.held = true;
    game.quality.setFull(true);
    before = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : undefined;
    root.hidden = false;
    quietly(() => root.focus({ preventScroll: true }));
    document.body.classList.add('photo');
  };

  const close = () => {
    if (!view) return;
    view = undefined;
    wanted = false;
    arrows.clear();
    pointers.clear();
    game.still.held = game.finish.held = false;
    game.finish.compensation.value = 1;
    game.quality.setFull(false);
    game.resume();
    document.body.classList.remove('photo');
    if (before) before.focus({ preventScroll: true }); else (document.activeElement as HTMLElement | null)?.blur();
    root.hidden = true;
  };

  // Nothing of the game hears a key while open. Releases still pass, so that it lets go of what was held.
  addEventListener('keydown', (event) => {
    if (!view) return;
    event.stopImmediatePropagation();
    const { code, key, ctrlKey, metaKey, altKey, repeat } = event;
    if (ctrlKey || metaKey || altKey) return; // the browser's
    if (code.startsWith('Arrow')) arrows.add(code);
    // By their place before the letters: a German keyboard has "+" on the right bracket's.
    else if (code === 'BracketLeft') expose(stepped(stops, -1));
    else if (code === 'BracketRight') expose(stepped(stops, 1));
    else if (key === '+' || key === '=') zoom(1 / KEY_ZOOM);
    else if (key === '-' || key === '_') zoom(KEY_ZOOM);
    else if (code === 'Escape' || (code === 'KeyT' && !repeat)) close();
    else return; // Tab, and Enter or Space on a button, do as always
    event.preventDefault();
  }, true);
  addEventListener('keyup', (event) => arrows.delete(event.code));
  addEventListener('blur', () => { arrows.clear(); pointers.clear(); });
  // As the journal's key.
  addEventListener('keydown', (event) => {
    if (event.code !== 'KeyT' || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    open();
  });

  root.addEventListener('pointerdown', (event) => {
    if ((event.target as Element).closest('.panel') || (event.pointerType === 'mouse' && event.button !== 0)) return;
    event.preventDefault(); // the keyboard stays where it is
    root.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  });
  root.addEventListener('pointermove', (event) => {
    const old = pointers.get(event.pointerId);
    if (!old || !view) return;
    const now = { x: event.clientX, y: event.clientY };
    const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
    pointers.set(event.pointerId, now);
    if (!other) view = turned(view, now.x - old.x, old.y - now.y);
    else zoom(Math.hypot(old.x - other.x, old.y - other.y) / Math.max(1, Math.hypot(now.x - other.x, now.y - other.y)));
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    root.addEventListener(type, (event) => pointers.delete(event.pointerId));
  }
  root.addEventListener('contextmenu', (event) => event.preventDefault());
  root.addEventListener('wheel', (event) => {
    event.preventDefault(); // a trackpad's pinch would zoom the page
    const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : 1);
    zoom(Math.exp(pixels * WHEEL_ZOOM * (event.ctrlKey ? 10 : 1)));
  }, { passive: false });

  onPress(part('.darker'), () => expose(stepped(stops, -1)));
  onPress(part('.brighter'), () => expose(stepped(stops, 1)));
  onPress(part('.save'), () => { if (!saving) wanted = true; });
  onPress(part('.close'), close);

  const save = async (picture: Promise<ImageBitmap>, name: string) => {
    saving = true;
    part('.told').textContent = 'Saving…';
    try {
      const bitmap = await picture;
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      canvas.getContext('2d', { alpha: false })!.drawImage(bitmap, 0, 0);
      bitmap.close();
      const url = URL.createObjectURL(await canvas.convertToBlob({ type: 'image/png' }));
      Object.assign(document.createElement('a'), { href: url, download: name }).click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      part('.told').textContent = `Saved, ${canvas.width} × ${canvas.height}`;
    } catch (error) {
      console.warn(error);
      part('.told').textContent = 'The picture could not be saved.';
    }
    saving = false;
  };

  // In the game's bar, made as its own buttons are.
  const help = document.querySelector('#bar .help');
  if (help) {
    const button = document.createElement('button');
    button.type = 'button';
    button.ariaLabel = 'Photo';
    button.ariaKeyShortcuts = 'T';
    button.innerHTML = `${ICON}<span><span class="word">Photo</span> <kbd>(T)</kbd></span>`;
    onPress(button, open);
    help.before(button);
  }

  return {
    get open() { return !!view; },
    close,
    frame(moment) {
      const held = (positive: string, negative: string) => Number(arrows.has(positive)) - Number(arrows.has(negative));
      const by = ARROWS * Math.max(0, moment.step);
      if (arrows.size) view = turned(view!, held('ArrowRight', 'ArrowLeft') * by, held('ArrowUp', 'ArrowDown') * by);
      return { ...moment, pose: view! };
    },
    drawn() {
      if (!wanted) return;
      wanted = false;
      void save(createImageBitmap(game.canvas), fileName(game.place(), new Date()));
    },
  };
}
