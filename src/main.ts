import { checkTable } from './debug/checkTable';
import { asksForAnything, readOptions } from './debug/options';
import { findRare } from './debug/rare';
import { Overlay } from './debug/overlay';
import { shots, viewFromShot, type Shot } from './debug/shots';
import { startFlight } from './flight/flight';
import { FramePacer } from './game/framePacing';
import { Jump } from './game/Jump';
import { spotStore, writeSpot } from './game/spot';
import { Voyage } from './game/Voyage';
import { WarpCover } from './game/WarpCover';
import { WarpCueing, type WarpCues } from './game/warpCues';
import type { Photo } from './photo';
import { Still } from './photo/still';
import { PlayerError } from './PlayerError';
import { createRenderer } from './render/device';
import type { Moment } from './render/Layer';
import { QualitySettings } from './render/QualitySettings';
import { Scene } from './render/Scene';
import { measuredQuasarJet, quasarJet } from './world/quasar';
import { cardDone, timeFrames } from './render/speedTest';
import { CONTROLS, Controls } from './ui/Controls';
import { Destinations } from './ui/Destinations';
import { FrameChoice } from './ui/FrameChoice';
import { metresTo } from './ui/groups';
import { Label } from './ui/Label';
import { Message } from './ui/Message';
import { SoundChoice } from './ui/SoundChoice';
import { displacement } from './space/frames';
import { length } from './space/vec3';
import { addExtras, earth, moon, sagittariusA } from './world/handcrafted';
import { nearestGalaxy, whereabouts, type NearestGalaxy } from './world/whereabouts';
import type { Destination, Place } from './world/types';
import { loadCatalogue } from './world/catalogue/load';
import { loadStars } from './world/loadStars';
import { fixedHomes } from './world/home';
import { Space } from './world/space';

/** For the tools in tools/, which test the running game. */
declare global { interface Window { voyage?: unknown; voyageError?: string } }

const element = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const message = new Message(element('#message'));

const FADE = 250; // milliseconds, as in the veil's style
const REDRAWN = 16; // frames drawn behind the veil after a jump
const SAVE_EVERY = 2000; // milliseconds
const SECOND_TEST = 500; // milliseconds that timing the second view may add to the start
const STILL = { move: [0, 0, 0], turn: [0, 0, 0], boost: false } as const;
const nextFrame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));

async function start(): Promise<void> {
  const options = readOptions(location.search);
  if (options.extras) addExtras();
  const failed = (error: unknown): never => {
    console.error(error);
    throw new PlayerError('The stars could not be made. Refresh to try again.');
  };
  // Fetched and made while the card is asked for.
  const loading = Promise.all([loadCatalogue(), loadStars(options.stars, 11).catch(failed)]);
  loading.catch(() => {}); // thrown where it is awaited, below
  let photo: Photo | undefined;
  let bookmarks: { frame(now: number): void } | undefined;
  const still = new Still();
  const { renderer, gpuName } = await createRenderer(element<HTMLCanvasElement>('canvas'), () => {
    window.voyageError = message.lost();
    photo?.close();
    // Nothing chosen from here may move the place that is saved for the refresh.
    for (const id of CONTROLS) element(id).hidden = true;
  }, options.unfiltered);
  const [catalogue, stars] = await loading;
  const space = new Space(undefined, catalogue, fixedHomes);
  const newVoyage = () => new Voyage(space, options.opening, options.beside, options.clock);
  let voyage = newVoyage();
  /** A listed place by its name, or a catalogue object. */
  const destination = (name: string) => voyage.places.find((place) => place.name === name) ?? space.catalogue!.byName(name);
  let { opening, beside } = options;
  if (options.named) {
    const entry = space.catalogue!.byName(options.named.name);
    if (!entry) throw new Error(`Unknown star or galaxy "${options.named.name}"`);
    beside = voyage.standBeside(entry, options.named.view, options.named.hole);
    opening = options.named.view(beside);
  }
  if (options.rare) {
    const found = findRare(options.rare.id, (at) => !!space.realStars?.anyWithin(at, 0.5));
    beside = voyage.standBesideImagined(found, options.rare.view);
    opening = options.rare.view(beside);
  }
  // An address with options of the game's, as every tool has, neither comes back to where the player was nor saves it.
  const asked = asksForAnything(location.search);
  const store = asked ? undefined : spotStore(() => sessionStorage);
  const saved = store?.load();
  let restored = false;
  try {
    restored = !!saved && voyage.restore(saved);
  } catch (error) {
    console.warn(error);
    voyage = newVoyage(); // the old one may be half changed
  }
  if (saved && !restored) store!.forget();
  // The cells around the start are made while the shaders are.
  const settled = voyage.settle().catch(failed);
  const scene = new Scene(renderer, space, stars, options.jet2 ? measuredQuasarJet : quasarJet);
  scene.hole.pass.truth = options.truth;
  scene.field.on = options.field;
  const overlay = new Overlay(renderer, element('#overlay'), gpuName);
  const label = new Label(element('#label'));
  const destinations = new Destinations(element('#destinations'), (place) => voyage.flyTo(place), (place) => void jump.to(place), (place) => void warpTo(place), space.catalogue);
  const panel = element('#overlay');
  const render = (moment: Moment) => scene.render(moment, (name, run) => {
    const repeated = () => { for (let i = 0; i < options.repeat; i++) run(); };
    // Timed only while the panel is shown, or if the address gives options, as the tools' do. They read the times.
    if (asked || !panel.hidden) overlay.pass(name, repeated);
    else repeated();
  });

  /** Draws a view that was not flown to: nothing of the old one may linger, and the eye starts adapted. */
  const redraw = async () => {
    scene.reset();
    for (let i = 0; i < REDRAWN; i++) {
      render(voyage.moment(options.time ?? still.seconds(performance.now() / 1000), i ? 1 / 60 : -1, true));
      await nextFrame();
    }
    // A bent sky is drawn whole in the first of them, and the screen must not come back while the card is still at it.
    await cardDone(renderer);
  };

  const quality = new QualitySettings(renderer, scene, options.quality);
  await Promise.all([settled, scene.prepare()]);
  if (!options.quality.fixed) {
    // Time the hardest views, inside the black hole's disc and low over the Moon, let the slower count, then start for real.
    const time = (shot: Shot, beside: Place, limit?: number) => {
      const pose = startFlight(viewFromShot(shot), beside);
      return timeFrames(renderer, (i) => render({ ...voyage.moment(i / 60, -1, true), pose }), limit);
    };
    const disc = await time(shots['inside-disc'], sagittariusA);
    quality.measured(Math.max(disc, await time(shots['moon-low'], moon, SECOND_TEST)));
    scene.reset();
    overlay.reset();
  }
  if (restored) await redraw();
  const showQuality = () => { element('#quality').textContent = quality.label; };
  showQuality();
  message.ready();

  const veil = element('#veil');
  const jump = new Jump({
    cover: (dark) => {
      veil.classList.toggle('on', dark);
      return new Promise((done) => setTimeout(done, FADE));
    },
    move: (goal) => voyage.jumpTo(goal),
    load: () => voyage.settle(),
    redraw,
    resume: () => {
      controls.read(0); // what was dragged meanwhile is dropped
      last = 0;
      named = around = undefined;
      overlay.pause();
    },
    report: (error) => console.warn(error),
  });
  const warp = new WarpCover();
  /** A jump, or a warp within a system, which the game treats alike. */
  const busy = () => jump.busy || voyage.warping;
  /**
   * Turns to the goal, then warps: for real within a system, and otherwise by a jump behind the tunnel. A line-up that
   * is broken off goes nowhere.
   */
  const warpTo = async (goal: Destination) => {
    if (busy()) return;
    if (await voyage.lineUp(goal) && !busy()) await (voyage.warpNear(goal) ?? jump.to(goal, warp));
  };
  const choice = new SoundChoice();
  let sound: { chime(): void; readonly warp: WarpCues } | undefined;
  /** Tells the sound of a warp in the same frame that its picture moves on. */
  const cueing = new WarpCueing();
  const cue = () => cueing.step(warp.at, voyage.nearWarp, sound?.warp);
  const frameRate = new FrameChoice(), pacer = new FramePacer();
  const controls = new Controls({
    voyage, canvas: renderer.domElement, destinations, quality, showQuality, field: scene.field, sound: choice, frameRate,
    warp: (goal) => void warpTo(goal),
    visit: { asked, restored, clean: options.clean },
    stopped: () => message.stopped, jumping: busy, photographing: () => !!photo?.open,
  });
  // Shown only now, since until here there is nothing to jump with.
  for (const id of CONTROLS) element(id).hidden = options.clean || message.stopped;
  let resizing = 0;
  addEventListener('resize', () => {
    clearTimeout(resizing);
    resizing = window.setTimeout(() => { quality.fit(); showQuality(); }, 150);
  });

  const notice = element('#notice');
  // Pictures the journal waits for. A WebGPU canvas can only be read in the task that drew it.
  const wanted: (() => void)[] = [];
  const picture = () => new Promise<ImageBitmap>((done, failed) => wanted.push(() => {
    try { void createImageBitmap(renderer.domElement).then(done, failed); } catch (error) { failed(error); }
  }));
  let last = 0;
  // What the label names, and inside an empty region the nearest galaxy, looked up twice a second.
  let named: Place | undefined, around: NearestGalaxy | undefined, lookedAround = 0;
  const name = () => (named = whereabouts(voyage.places, voyage.flight.position, named));
  const play = (now: number) => {
    // Covered by the fade nothing is drawn. Covered by the warp, the warp is.
    if (jump.held && !warp.active) return;
    // Long pauses, such as a hidden tab, must not fling the camera.
    const seconds = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
    // A warp's frames are not the scene's usual ones, and say nothing of the quality to keep.
    if (last && !photo?.open && !warp.active && !voyage.warping) quality.frame(now - last);
    last = now;
    scene.finish.warp(warp.step(seconds));
    // Nothing of the game's stays over the warp.
    document.body.classList.toggle('warping', warp.active || voyage.warping);
    if (jump.held) {
      cue();
      overlay.pause();
      scene.finish.draw();
      return;
    }
    const time = options.time ?? still.seconds(now / 1000);
    if (photo?.open) {
      // The world stands still: only the view is drawn, and nothing reads the input or the game.
      voyage.cancelLineUp();
      overlay.pause();
      render(photo.frame(voyage.moment(time, seconds)));
      photo.drawn();
      return;
    }
    const input = controls.read(seconds);
    voyage.step(busy() ? STILL : input, seconds);
    cue();
    const near = voyage.warpLook;
    if (near) scene.finish.warp(near);
    render(voyage.moment(time, seconds));
    if (wanted.length) for (const copy of wanted.splice(0)) copy();
    notice.hidden = options.clean || !space.stuck;
    controls.frame(now);
    bookmarks?.frame(now);
    const flyingTo = voyage.trip?.goal, place = name();
    if (!place.empty) around = undefined;
    else if (!around || now - lookedAround >= 500) {
      lookedAround = now;
      around = nearestGalaxy(voyage.space, voyage.places, voyage.flight.position);
    }
    label.show({ place, flyingTo, faster: voyage.faster(place), metres: metresTo(flyingTo ?? place, voyage.flight.position), speed: voyage.speed, nearest: around, drawn: scene.field.drawnRound(place) });
    overlay.endFrame(now, [
      `quality       ${quality.label}, detail ${Math.round(quality.level * 100)}%`,
      `near          ${voyage.near.name}, ${voyage.distance(voyage.near).toPrecision(4)} radii, ${voyage.flight.position.frame.name} frame`,
    ]);
  };

  // A scripted run plays a known camera move, then stops. A truth run averages many frames of its last moment.
  let played = 0, finished = false, filling = false;
  const { frames, truth, move, time = 0 } = options;
  const script = () => {
    if (filling) return;
    const at = (truth ? frames - 1 : played) / 60;
    if (played++ >= (truth ? 96 : frames)) { finished = true; return; }
    // The camera is measured from its place, so it stays beside one that has moved on.
    if (options.turning) voyage.setTime(options.clock + at);
    voyage.flight = startFlight(move(opening, at), beside);
    space.update(voyage.flight.position, 1 / 60);
    // Wait for new cells, so that the pictures always repeat.
    filling = true;
    void space.full().then(() => { filling = false; render(voyage.moment(time + at, 1 / 60, true)); });
  };
  // The player's frames are capped. A scripted run draws at every refresh.
  const paced = (now: number) => { if (pacer.due(now, frameRate.capped)) play(now); };
  if (!message.stopped) void renderer.setAnimationLoop(frames ? script : paced);
  // Sound, loaded apart as the journal is. None with the text hidden, as there is no button to quiet it.
  if (!options.clean && !message.stopped) {
    void import('./sound').then(({ startSound }) => {
      sound = startSound({
        places: () => voyage.places,
        position: () => voyage.flight.position,
        // A warp has sounds of its own, so the swell of flight is not asked for under them.
        speed: () => (photo?.open || warp.active || voyage.warping ? 0 : voyage.speed),
        flying: () => !!voyage.trip && !warp.active,
        stopped: () => message.stopped,
      }, choice);
    }).catch((error: unknown) => console.warn(error));
  }
  // Photo mode, loaded apart too. None with the text hidden, nor in a scripted run.
  if (!options.clean && !options.frames && !message.stopped) {
    void import('./photo').then(({ startPhoto }) => {
      photo = startPhoto({
        canvas: renderer.domElement,
        camera: () => voyage.flight,
        place: () => (named?.unseen ? '' : named?.name ?? ''),
        available: () => !message.stopped && !busy(),
        still, finish: scene.finish, quality,
        resume: () => void controls.read(0),
      });
    }).catch((error: unknown) => console.warn(error));
  }
  // The map of the planets, loaded apart too. None with the text hidden.
  if (!options.clean && !message.stopped) {
    void import('./systemmap').then(({ startSystemMap }) => startSystemMap({
      places: () => voyage.places,
      position: () => voyage.flight.position,
      goTo: (goal) => voyage.flyTo(goal),
      busy: () => busy() || message.stopped,
    })).catch((error: unknown) => console.warn(error));
  }
  if (store) {
    // The journal, loaded apart so that nothing about it can stop the game.
    void import('./journal').then(({ startJournal }) => startJournal({
      places: () => voyage.places,
      listed: (key, title) => {
        const found = space.catalogue!.byName(key.kind === 'star' ? `HYG ${key.key}` : title);
        return found?.catalogue.key === key.key ? found : undefined;
      },
      camera: () => voyage.flight,
      spot: () => writeSpot(voyage.spot),
      picture,
      flying: () => !!voyage.trip,
      goTo: (goal) => voyage.flyTo(goal),
      busy: () => busy() || message.stopped,
      paused: () => !!photo?.open,
      found: () => sound?.chime(),
    })).catch((error: unknown) => console.warn(error));
    // Bookmarks, loaded apart as the journal is. None with the text hidden.
    if (!options.clean && !message.stopped) {
      void import('./bookmarks').then(({ startBookmarks }) => {
        bookmarks = startBookmarks({ voyage, busy: () => busy() || message.stopped });
      }).catch((error: unknown) => console.warn(error));
    }
    const save = () => store.save(voyage.spot);
    setInterval(save, SAVE_EVERY);
    addEventListener('pagehide', save);
  }

  window.voyage = {
    gpuName,
    report: () => overlay.report(),
    reset: () => overlay.reset(),
    finished: () => finished,
    quality: () => ({ choice: quality.choice, best: quality.best, level: quality.level, speed: quality.speed, width: renderer.domElement.width, height: renderer.domElement.height }),
    flyingThere: () => !!voyage.trip,
    flyTo: (name: string) => voyage.flyTo(destination(name)!),
    jumpTo: (name: string) => jump.to(destination(name)!),
    warpTo: (name: string) => warpTo(destination(name)!),
    place: () => ({ near: voyage.near.name, named: name().name, frame: voyage.flight.position.frame.name, fromEarth: length(displacement(earth.position, voyage.flight.position)) }),
    distance: () => voyage.distance(sagittariusA),
    exposure: () => scene.finish.reading(),
    checkTable: () => checkTable(renderer, scene.lens.table),
    clock: () => voyage.clock,
  };
}

start().catch((error: unknown) => {
  console.error(error);
  if (!message.stopped) window.voyageError = String(error);
  message.failed(error);
});
