import { describe, expect, it, vi } from 'vitest';
import { flightInput } from '../src/flight/input';
import { guarded } from '../src/ui/actions';
import { Hints, type Moment } from '../src/ui/hints';
import { browsersKey, keyAction } from '../src/ui/keys';
import { placeWords, type Rect } from '../src/ui/placing';
import { Gestures, type Click, type Sample } from '../src/ui/pointer';
import { Seen } from '../src/ui/seen';
import { Speed } from '../src/ui/speed';
import { mayWelcome } from '../src/ui/Start';

/** A pointer that remembers where it was, so that each event says how far it moved. */
function pointer() {
  const gestures = new Gestures();
  let last = [0, 0];
  const event = (buttons: number, x: number, y: number, time = 0): Sample => {
    const sample = { buttons, clientX: x, clientY: y, movementX: x - last[0], movementY: y - last[1], timeStamp: time };
    last = [x, y];
    return sample;
  };
  return {
    gestures,
    down: (buttons: number, x: number, y: number, time = 0) => {
      last = [x, y];
      gestures.down(event(buttons, x, y, time));
    },
    move: (buttons: number, x: number, y: number, time = 0): Click | undefined => gestures.update(event(buttons, x, y, time)),
  };
}

describe('the mouse', () => {
  it('tells a click from a drag, and loses no movement', () => {
    const mouse = pointer();
    mouse.down(1, 100, 100);
    mouse.move(1, 103, 104);
    expect(mouse.gestures.take()).toEqual([0, 0]);
    expect(mouse.move(0, 103, 104, 9000)).toBe('click'); // however long it took

    mouse.down(1, 100, 100);
    mouse.move(1, 104, 100);
    mouse.move(1, 107, 101);
    expect(mouse.gestures.take()).toEqual([7, 1]);
    mouse.move(1, 100, 100);
    expect(mouse.gestures.take()).toEqual([-7, -1]);
    expect(mouse.move(0, 100, 100)).toBeUndefined(); // back where it began, still a drag
  });

  it('knows a double click', () => {
    const mouse = pointer();
    const click = (x: number, time: number) => { mouse.down(1, x, 0, time); return mouse.move(0, x, 0, time); };
    expect([click(0, 1000), click(8, 1300), click(8, 1400)]).toEqual(['click', 'double', 'click']);
    expect(click(8, 1900)).toBe('click'); // too late
    expect(click(30, 2000)).toBe('click'); // too far
  });

  it('forgets the first click after anything else', () => {
    const mouse = pointer();
    const click = (time: number) => { mouse.down(1, 0, 0, time); return mouse.move(0, 0, 0, time); };
    expect(click(0)).toBe('click');
    mouse.gestures.lost(); // as after every release
    expect(click(50)).toBe('double');
    const between = [
      () => { mouse.down(1, 0, 0); mouse.move(1, 20, 0); mouse.move(0, 20, 0); },
      () => { mouse.down(2, 0, 0); mouse.move(0, 0, 0); },
      () => mouse.gestures.cancel(),
      () => { mouse.down(1, 0, 0); mouse.gestures.lost(); },
    ];
    between.forEach((other, i) => {
      const time = 1000 * (i + 1);
      expect(click(time)).toBe('click');
      other();
      expect(click(time + 100)).toBe('click');
    });
  });

  it('flies and looks while the right button is held, and leaves nothing stuck', () => {
    const mouse = pointer();
    mouse.down(2, 0, 0);
    expect(mouse.gestures.forward).toBe(true);
    mouse.move(2, 1, 0);
    expect(mouse.gestures.take()).toEqual([1, 0]);
    mouse.move(3, 1, 0); // the other button too
    mouse.move(1, 2, 0); // and the right one let go first
    expect(mouse.gestures.forward).toBe(false);
    expect(mouse.move(0, 2, 0)).toBeUndefined();
    expect(mouse.gestures.pressed).toBe(false);

    mouse.down(1, 0, 0);
    mouse.move(1, 3, 0);
    mouse.gestures.take();
    mouse.move(3, 3, 0); // pressed during a press: what was held back is looked round by
    expect(mouse.gestures.take()).toEqual([3, 0]);
    mouse.move(1, 3, 0);
    expect(mouse.move(0, 3, 0)).toBeUndefined();
    expect(mouse.gestures.pressed).toBe(false);
  });

  it('does nothing with a press that was taken away', () => {
    const mouse = pointer();
    mouse.down(1, 0, 0);
    mouse.gestures.cancel();
    expect(mouse.move(1, 20, 0)).toBeUndefined();
    expect(mouse.move(0, 20, 0)).toBeUndefined();
    expect(mouse.gestures.take()).toEqual([0, 0]);
    mouse.down(2, 0, 0);
    mouse.gestures.cancel();
    mouse.move(2, 5, 0);
    expect(mouse.gestures.forward).toBe(false);
  });
});

describe('the pace', () => {
  it('steps once per notch of the wheel, at most once per event', () => {
    const speed = new Speed();
    speed.wheel(-60, 0);
    expect(speed.name).toBe('Normal');
    speed.wheel(-40, 0);
    expect(speed.name).toBe('Fast');
    speed.wheel(1000, 0);
    expect(speed.name).toBe('Normal');
    speed.wheel(1, 0); // nothing is left over from the large turn
    expect(speed.name).toBe('Normal');
    for (let i = 0; i < 3; i++) speed.wheel(1, 1); // lines
    expect(speed.name).toBe('Slow');
    speed.wheel(-1, 2); // a page
    expect(speed.name).toBe('Normal');
  });

  it('stops at the ends', () => {
    const speed = new Speed();
    speed.step(-9);
    expect([speed.pace, speed.slowest]).toEqual([0.1, true]);
    speed.step(9);
    expect([speed.pace, speed.fastest]).toEqual([3, true]);
  });
});

describe('the words beside an object', () => {
  const window = { width: 1000, height: 600 }, words = { width: 100, height: 50 };
  const at = (x: number, y: number, avoid: Rect[] = []) => placeWords({ x, y, radius: 12 }, words, window, avoid);
  const bar = { left: 300, top: 520, right: 700, bottom: 590 };

  it('stand right of the ring, else left, inside the window', () => {
    expect(at(500, 300)).toEqual({ x: 520, y: 275 });
    expect(at(950, 300)).toEqual({ x: 830, y: 275 });
    expect(at(500, 2)).toEqual({ x: 520, y: 8 });
    expect(at(500, 599)).toEqual({ x: 520, y: 542 });
  });

  it('move clear of what is there', () => {
    expect(at(450, 540, [bar])).toEqual({ x: 470, y: 462 });
    const list = { left: 640, top: 24, right: 976, bottom: 500 }, place = at(700, 300, [bar, list]);
    expect(place.x + words.width).toBeLessThanOrEqual(list.left);
    expect(place.y).toBe(275);
  });
});

describe('keys', () => {
  const key = (code: string, held: object = {}) => keyAction({ code, repeat: false, ctrlKey: false, metaKey: false, altKey: false, ...held });

  it('leaves repeats and the browser\'s own shortcuts alone', () => {
    expect(['KeyF', 'KeyB', 'KeyL', 'Escape', 'KeyM', 'KeyP', 'KeyG', 'KeyH', 'KeyR', 'KeyW'].map((code) => key(code)))
      .toEqual(['flyOrStop', 'blackHole', 'field', 'escape', 'destinations', 'performance', 'quality', 'help', 'warp', undefined]);
    for (const held of ['repeat', 'ctrlKey', 'metaKey', 'altKey']) expect(key('KeyF', { [held]: true })).toBeUndefined();
  });

  it('know a key meant for the browser or the system', () => {
    const own = (name: string, held: object = {}) => browsersKey({ key: name, ctrlKey: false, metaKey: false, altKey: false, ...held });
    for (const name of ['Tab', 'Control', 'Alt', 'AltGraph', 'Meta', 'PrintScreen']) expect(own(name)).toBe(true);
    for (const held of ['ctrlKey', 'metaKey', 'altKey']) expect(own('-', { [held]: true })).toBe(true);
    for (const name of ['f', 'w', ' ', 'Enter', 'Escape', 'ArrowUp']) expect(own(name)).toBe(false);
  });

  it('answer to the letter typed, but not where the key flies or opens a panel', () => {
    expect(key('Semicolon', { key: 'm' })).toBe('destinations'); // AZERTY
    expect(key('KeyM', { key: ',' })).toBe('destinations'); // by place too
    expect(key('KeyB', { key: 'x' })).toBe('blackHole'); // Dvorak: the place comes first
    for (const code of ['KeyE', 'KeyN']) expect(key(code, { key: 'f' })).toBeUndefined();
  });

  it('do nothing while the game cannot take them', () => {
    let ready = false, done = 0;
    const actions = guarded(() => ready, { fly: () => { done++; } });
    actions.fly();
    ready = true;
    actions.fly();
    expect(done).toBe(1);
  });
});

describe('the arrow keys', () => {
  it('look the way a drag does, except in a box or the help', () => {
    const listeners: Record<string, (event: object) => void> = {};
    vi.stubGlobal('addEventListener', (type: string, listener: (event: object) => void) => { listeners[type] = listener; });
    let drag: [number, number] = [0, 0];
    const read = flightInput([{ forward: false, take: () => drag }]);
    vi.unstubAllGlobals();
    let prevented = 0;
    const press = (code: string, inside = '') => listeners.keydown({
      code, preventDefault: () => { prevented++; }, target: { closest: (selector: string) => selector.split(', ').includes(inside) || null },
    });

    for (const [code, x, y] of [['ArrowLeft', -1, 0], ['ArrowRight', 1, 0], ['ArrowUp', 0, -1], ['ArrowDown', 0, 1]] as const) {
      drag = [x, y];
      const dragged = read(0).turn.map(Math.sign);
      drag = [0, 0];
      press(code);
      const { turn, byArrows } = read(0.5);
      expect(turn.map(Math.sign)).toEqual(dragged);
      expect([Math.hypot(...turn), byArrows]).toEqual([0.5, true]);
      listeners.keyup({ code });
    }
    expect(prevented).toBe(4); // the page does not scroll

    press('ArrowDown', 'input');
    press('ArrowDown', '#help');
    expect([read(1).byArrows, prevented]).toEqual([false, 4]);
  });
});

/** Storage in memory, which holds `text` at first. */
function memory(text: string | null = null) {
  return { getItem: () => text, setItem: (_: string, value: string) => { text = value; } };
}

describe('what has been seen', () => {
  it('is kept for the next visit', () => {
    const storage = memory();
    new Seen(() => storage).add('look');
    expect(new Seen(() => storage).has('look')).toBe(true);
  });

  it('works in memory with storage blocked, full or holding nonsense', () => {
    const blocked = () => { throw new Error('blocked'); };
    const full = { getItem: () => null, setItem: blocked };
    for (const storage of [blocked, () => full, () => memory('{'), () => memory('{"look":1}'), () => memory('[1,null]')]) {
      const seen = new Seen(storage);
      expect(seen.has('look')).toBe(false);
      seen.add('look');
      expect(seen.has('look')).toBe(true);
    }
  });
});

describe('the first choice', () => {
  it('is offered only to a new player with a plain address', () => {
    const plain = { asked: false, restored: false, clean: false }, seen = new Seen(() => memory());
    expect(mayWelcome(plain, seen)).toBe(true);
    for (const other of ['asked', 'restored', 'clean']) expect(mayWelcome({ ...plain, [other]: true }, seen)).toBe(false);
    seen.add('start');
    expect(mayWelcome(plain, seen)).toBe(false);
  });
});

describe('the hints', () => {
  const still: Moment = { blocked: false, trip: false, turned: 0, selected: false, flying: false, covered: false };
  function player(seen = new Seen(() => memory())) {
    const hints = new Hints(seen);
    let now = 0, text = '';
    /** Plays for some seconds, and returns the hint up at the end. */
    const play = (seconds: number, state: Partial<Moment> = {}) => {
      for (let i = 0; i < seconds * 20; i++) text = hints.frame(now += 50, { ...still, ...state });
      return text;
    };
    return { play, seen };
  }

  it('come one at a time, in order, with a pause between', () => {
    const { play, seen } = player();
    expect(play(0.05)).toBe('Drag to look around');
    play(0.05, { turned: 60 });
    expect(seen.has('look')).toBe(false);
    expect(play(0.05, { turned: 60 })).toBe('');
    expect(play(1)).toBe('');
    expect(play(1)).toBe('Click a star or planet to go there');
    play(0.05, { selected: true });
    expect(play(2)).toBe('Hold Forward to fly where you look');
    play(0.8, { flying: true });
    expect(seen.has('fly')).toBe(false);
    play(0.3, { flying: true });
    expect(play(30)).toBe('');
  });

  it('count what was done before they were shown', () => {
    const { play } = player();
    play(1.1, { blocked: true, flying: true, turned: 10, selected: true });
    expect(play(5)).toBe('');
  });

  it('tell of Stop during a flight, until read or the flight ends', () => {
    const read = player();
    expect(read.play(0.05, { trip: true })).toBe('Press Stop whenever you like');
    read.play(7.5, { trip: true });
    expect(read.seen.has('stop')).toBe(false);
    read.play(1, { trip: true });
    expect(read.seen.has('stop')).toBe(true);
    const ended = player();
    ended.play(1, { trip: true });
    ended.play(0.05);
    expect(ended.seen.has('stop')).toBe(true);
  });

  it('stand still while other words cover them', () => {
    const { play, seen } = player();
    play(5, { trip: true });
    play(30, { trip: true, covered: true });
    expect(seen.has('stop')).toBe(false);
    expect(play(4, { trip: true })).toBe(''); // read by now
    expect(seen.has('stop')).toBe(true);
    expect(play(2)).toBe('Drag to look around');
    play(30, { covered: true });
    expect(play(1)).toBe('Drag to look around');
  });

  it('give up on one not followed until the next visit', () => {
    const storage = memory(), { play } = player(new Seen(() => storage));
    expect(play(19)).toBe('Drag to look around');
    play(5, { blocked: true }); // does not count
    expect(play(0.5)).toBe('Drag to look around');
    expect(play(1)).toBe(''); // 20 s in all
    expect(play(2)).toBe('Click a star or planet to go there');
    expect(player(new Seen(() => storage)).play(0.05)).toBe('Drag to look around');
  });
});
