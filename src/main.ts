import { checkTable } from './debug/checkTable';
import { readOptions } from './debug/options';
import { Overlay } from './debug/overlay';
import { shots, viewFromShot } from './debug/shots';
import { flightView, startFlight, stepFlight } from './flight/flight';
import { stepFlyTo } from './flight/flyTo';
import { flightInput } from './flight/input';
import { createRenderer, UnsupportedError } from './render/device';
import { QualitySettings } from './render/QualitySettings';
import { Scene } from './render/Scene';
import { timeFrames } from './render/speedTest';
import type { View } from './render/view';
import { length } from './space/vec3';
import { sagittariusA } from './world/handcrafted';
import { loadStars } from './world/loadStars';

/** For the tools in tools/, which test the running game. */
declare global { interface Window { voyage?: unknown; voyageError?: string } }

const element = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const message = element('#message');

async function start(): Promise<void> {
  const options = readOptions(location.search);
  const { renderer, gpuName } = await createRenderer(element<HTMLCanvasElement>('canvas'));
  const scene = new Scene(renderer, await loadStars(options.stars, 11));
  scene.hole.truth = options.truth;
  const overlay = new Overlay(renderer, element('#overlay'), gpuName);
  element('#help').hidden = options.clean;

  const render = (view: View, seconds: number, step: number) => scene.render(sagittariusA.blackHole, view, seconds, step,
    (name, run) => overlay.pass(name, () => { for (let i = 0; i < options.repeat; i++) run(); }));

  const quality = new QualitySettings(renderer, scene, options.quality);
  await scene.prepare();
  if (!options.quality.fixed) {
    // Time the hardest view, inside the disc, then start for real.
    const hard = viewFromShot(shots['inside-disc']);
    quality.measured(await timeFrames(renderer, (i) => render(hard, i / 60, -1)));
    overlay.reset();
  }
  const showQuality = () => { element('#quality').textContent = quality.label; };
  showQuality();
  message.hidden = true;

  let flight = startFlight(options.opening, sagittariusA);
  let flyingThere = false;
  const readInput = flightInput(renderer.domElement);
  addEventListener('keydown', (event) => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code === 'KeyF') flyingThere = !flyingThere;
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
    const input = readInput(seconds);
    // Any steering takes back control.
    if (input.move.some(Boolean) || input.turn.some(Boolean)) flyingThere = false;
    if (flyingThere) {
      const step = stepFlyTo(flight, seconds, sagittariusA);
      flight = step.flight;
      flyingThere = !step.arrived;
    } else flight = stepFlight(flight, input, seconds, sagittariusA);
    const view = flightView(flight, sagittariusA);
    render(view, options.time ?? now / 1000, seconds);
    overlay.endFrame(now, [
      `quality       ${quality.label}, detail ${Math.round(quality.level * 100)}%`,
      `distance      ${length(view.position).toFixed(2)} horizon radii, ${flight.position.frame.name} frame`,
    ]);
  };

  // A scripted run plays a known camera move, then stops. A truth run averages many frames of its last moment.
  let played = 0, finished = false;
  const { frames, truth, move, opening, time = 0 } = options;
  const script = () => {
    const at = (truth ? frames - 1 : played) / 60;
    if (played++ < (truth ? 96 : frames)) render(move(opening, at), time + at, -1);
    else finished = true;
  };
  renderer.setAnimationLoop(frames ? script : play);

  window.voyage = {
    gpuName,
    report: () => overlay.report(),
    reset: () => overlay.reset(),
    finished: () => finished,
    quality: () => ({ choice: quality.choice, best: quality.best, level: quality.level, speed: quality.speed, width: renderer.domElement.width, height: renderer.domElement.height }),
    flyingThere: () => flyingThere,
    distance: () => length(flightView(flight, sagittariusA).position),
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
