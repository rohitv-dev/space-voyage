import { checkTable } from './debug/checkTable';
import { readOptions } from './debug/options';
import { Overlay } from './debug/overlay';
import { shots, viewFromShot } from './debug/shots';
import { startFlight } from './flight/flight';
import { flightInput } from './flight/input';
import { Voyage } from './game/Voyage';
import { createRenderer, UnsupportedError } from './render/device';
import type { Moment } from './render/Layer';
import { QualitySettings } from './render/QualitySettings';
import { Scene } from './render/Scene';
import { timeFrames } from './render/speedTest';
import { Destinations } from './ui/Destinations';
import { metresTo } from './ui/groups';
import { fadeHelp } from './ui/help';
import { Label } from './ui/Label';
import { displacement } from './space/frames';
import { length } from './space/vec3';
import { earth, sagittariusA } from './world/handcrafted';
import { loadStars } from './world/loadStars';
import { Space } from './world/space';

/** For the tools in tools/, which test the running game. */
declare global { interface Window { voyage?: unknown; voyageError?: string } }

const element = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const message = element('#message');

async function start(): Promise<void> {
  const options = readOptions(location.search);
  const { renderer, gpuName } = await createRenderer(element<HTMLCanvasElement>('canvas'));
  const space = new Space(), voyage = new Voyage(space, options.opening, options.beside);
  const [stars] = await Promise.all([loadStars(options.stars, 11), space.settle(voyage.flight.position)]);
  const scene = new Scene(renderer, space, stars);
  scene.hole.pass.truth = options.truth;
  const overlay = new Overlay(renderer, element('#overlay'), gpuName);
  for (const id of ['#help', '#label', '#destinations', '#find']) element(id).hidden = options.clean;
  const label = new Label(element('#label'));
  const destinations = new Destinations(element('#destinations'), (place) => voyage.flyTo(place));
  element('#find').addEventListener('click', () => destinations.open(voyage.places, voyage.flight.position));

  const render = (moment: Moment) => scene.render(moment,
    (name, run) => overlay.pass(name, () => { for (let i = 0; i < options.repeat; i++) run(); }));

  const quality = new QualitySettings(renderer, scene, options.quality);
  await scene.prepare();
  if (!options.quality.fixed) {
    // Time the hardest view, inside the black hole's disc, then start for real.
    const pose = startFlight(viewFromShot(shots['inside-disc']), sagittariusA);
    quality.measured(await timeFrames(renderer, (i) => render({ ...voyage.moment(i / 60, -1, true), pose })));
    scene.reset();
    overlay.reset();
  }
  const showQuality = () => { element('#quality').textContent = quality.label; };
  showQuality();
  message.hidden = true;
  fadeHelp(element('#help'));

  const readInput = flightInput(renderer.domElement);
  addEventListener('keydown', (event) => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code === 'KeyF') {
      const goal = voyage.trip ? undefined : voyage.lookedAt();
      if (goal) voyage.flyTo(goal); else voyage.stop();
    }
    if (event.code === 'Escape' && voyage.trip) voyage.stop(); // the list keeps its own Escape to itself
    if (event.code === 'KeyM') {
      event.preventDefault(); // or an "m" is typed into the box that takes the keyboard
      destinations.toggle(voyage.places, voyage.flight.position);
    }
    if (event.code === 'KeyP') element('#overlay').hidden = !element('#overlay').hidden;
    if (event.code === 'KeyG') { quality.next(); showQuality(); }
  });
  let resizing = 0;
  addEventListener('resize', () => {
    clearTimeout(resizing);
    resizing = window.setTimeout(() => { quality.fit(); showQuality(); }, 150);
  });

  let last = 0;
  const play = (now: number) => {
    // Long pauses, such as a hidden tab, must not fling the camera.
    const seconds = Math.min(0.05, (now - last) / 1000);
    if (last) quality.frame(now - last);
    last = now;
    voyage.step(readInput(seconds), seconds);
    render(voyage.moment(options.time ?? now / 1000, seconds));
    const flyingTo = voyage.trip?.goal, place = voyage.near;
    label.show({ place, flyingTo, metres: metresTo(flyingTo ?? place, voyage.flight.position), speed: length(voyage.flight.velocity) });
    overlay.endFrame(now, [
      `quality       ${quality.label}, detail ${Math.round(quality.level * 100)}%`,
      `near          ${voyage.near.name}, ${voyage.distance(voyage.near).toPrecision(4)} radii, ${voyage.flight.position.frame.name} frame`,
    ]);
  };

  // A scripted run plays a known camera move, then stops. A truth run averages many frames of its last moment.
  let played = 0, finished = false, filling = false;
  const { frames, truth, move, opening, time = 0 } = options;
  const script = () => {
    if (filling) return;
    const at = (truth ? frames - 1 : played) / 60;
    if (played++ >= (truth ? 96 : frames)) { finished = true; return; }
    voyage.flight = startFlight(move(opening, at), options.beside);
    space.update(voyage.flight.position, 1 / 60);
    // Wait for new cells, so that the pictures always repeat.
    filling = true;
    void space.full().then(() => { filling = false; render(voyage.moment(time + at, 1 / 60, true)); });
  };
  renderer.setAnimationLoop(frames ? script : play);

  window.voyage = {
    gpuName,
    report: () => overlay.report(),
    reset: () => overlay.reset(),
    finished: () => finished,
    quality: () => ({ choice: quality.choice, best: quality.best, level: quality.level, speed: quality.speed, width: renderer.domElement.width, height: renderer.domElement.height }),
    flyingThere: () => !!voyage.trip,
    flyTo: (name: string) => voyage.flyTo(voyage.places.find((place) => place.name === name)!),
    place: () => ({ near: voyage.near.name, frame: voyage.flight.position.frame.name, fromEarth: length(displacement(earth.position, voyage.flight.position)) }),
    distance: () => voyage.distance(sagittariusA),
    exposure: () => scene.finish.reading(),
    checkTable: () => checkTable(renderer, scene.lens.table),
  };
}

start().catch((error: unknown) => {
  console.error(error);
  window.voyageError = String(error);
  message.hidden = false;
  message.textContent = error instanceof UnsupportedError ? error.message : 'Something went wrong while starting. Details are in the browser console.';
});
