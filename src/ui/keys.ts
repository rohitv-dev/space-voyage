/** What each key does. Flying and looking are in flight/input.ts, and the list has its own keys. */
export const KEYS = {
  KeyF: 'flyOrStop', KeyB: 'blackHole', KeyX: 'light', KeyL: 'field', Escape: 'escape', KeyM: 'destinations', KeyP: 'performance', KeyG: 'quality', KeyH: 'help', KeyV: 'sound', KeyR: 'warp',
} as const;
/**
 * Keys known by what they type, not where they are, so that - and + are the keys that say so on every layout. = is
 * the + key without Shift, and _ the - key with it.
 */
const TYPED = { '-': 'lightSlower', _: 'lightSlower', '+': 'lightFaster', '=': 'lightFaster' } as const;
export type KeyAction = (typeof KEYS)[keyof typeof KEYS] | (typeof TYPED)[keyof typeof TYPED];

/** The letter keys above also answer to their letter where a layout has it elsewhere, as M on AZERTY. */
const LETTERS = new Map<string, KeyAction>(Object.entries(KEYS).filter(([code]) => code.startsWith('Key')).map(([code, action]) => [code.slice(3).toLowerCase(), action]));
/** Heard by where they are, whatever they type: flying (flight/input.ts), and the keys J, T, N and K of the panels. */
const PLACED = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyC', 'KeyJ', 'KeyT', 'KeyN', 'KeyK']);

type Key = Pick<KeyboardEvent, 'code' | 'repeat' | 'ctrlKey' | 'metaKey' | 'altKey'> & { readonly key?: string };

export function keyAction({ code, key = '', repeat, ctrlKey, metaKey, altKey }: Key): KeyAction | undefined {
  if (repeat || ctrlKey || metaKey || altKey) return undefined;
  // Where the key is comes first: on Dvorak the B key types x, and must still be B.
  if (Object.hasOwn(KEYS, code)) return KEYS[code as keyof typeof KEYS];
  const lettered = PLACED.has(code) ? undefined : LETTERS.get(key.toLowerCase());
  if (lettered) return lettered;
  return Object.hasOwn(TYPED, key) ? TYPED[key as keyof typeof TYPED] : undefined;
}

/**
 * A key pressed for the browser or the system, not the game: Tab, a bare modifier, any shortcut, or a screenshot.
 * AltGraph is named, as it need not come with Ctrl or Alt.
 */
export function browsersKey({ key, ctrlKey, metaKey, altKey }: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey'>): boolean {
  return ctrlKey || metaKey || altKey || ['Tab', 'Control', 'Alt', 'AltGraph', 'Meta', 'PrintScreen'].includes(key);
}

export function listenForKeys(actions: Record<KeyAction, () => void>): void {
  addEventListener('keydown', (event) => {
    const action = keyAction(event);
    if (!action) return;
    if (action === 'destinations') event.preventDefault(); // or an "m" is typed into the box that takes the keyboard
    actions[action]();
  });
}
