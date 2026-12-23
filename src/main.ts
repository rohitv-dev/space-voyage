import { buildTable } from './physics/table';
import { moves, type MoveName } from './debug/autopilot';
import { Overlay } from './debug/overlay';
import { shots, viewFromShot, type ShotName } from './debug/shots';
import { flightInput } from './flight/input';
import { stepFlyTo } from './flight/flyTo';
import { flightView, startFlight, stepFlight } from './flight/flight';
import { BlackHolePass } from './render/blackhole/BlackHolePass';
import { Finish } from './render/post/Finish';
import { chooseTier, detail, drawSize, QualityControl, tierNames, tiers, type Tier, type TierName } from './render/quality';
import { timeFrames } from './render/speedTest';
import { createRenderer, UnsupportedError } from './render/device';
import { loadStars } from './world/loadStars';
import type { View } from './render/view';
import { length } from './space/vec3';
import { sagittariusA } from './world/handcrafted';

declare global { interface Window { voyage?: unknown; voyageError?: string } }

const message = document.querySelector<HTMLElement>('#message')!;
const quality = document.querySelector<HTMLElement>('#quality')!;

type Choice = 'auto' | TierName;
const QUALITY_KEY = 'space-voyage-quality';
function savedQuality(): Choice {
  try {
    const saved = localStorage.getItem(QUALITY_KEY);
    return tierNames.find((name) => name === saved) ?? 'auto';
  } catch { return 'auto'; } // storage can be blocked
}
function saveQuality(choice: Choice): void {
  try { localStorage.setItem(QUALITY_KEY, choice); } catch { /* it just is not remembered */ }
}

async function start(): Promise<void> {
  const query = new URLSearchParams(location.search);
  const { renderer, gpuName } = await createRenderer(document.querySelector('canvas')!);
  const hole = new BlackHolePass(renderer, await loadStars(Number(query.get('stars') ?? 400000), 11));
  const finish = new Finish(renderer);
  hole.truth = query.has('truth');

  document.querySelector<HTMLElement>('#overlay')!.hidden = query.has('clean');
  document.querySelector<HTMLElement>('#help')!.hidden = query.has('clean');
  const overlay = new Overlay(renderer, document.querySelector('#overlay')!, gpuName);
  const shot = (query.get('shot') ?? 'speck') as ShotName;
  const override = Object.fromEntries(
    ['distance', 'elevation', 'yaw', 'pitch', 'fov'].filter((k) => query.has(k)).map((k) => [k, Number(query.get(k))]),
  );
  const opening = viewFromShot({ ...shots[shot], ...override });
  let flight = startFlight(opening, sagittariusA);
  const readInput = flightInput(renderer.domElement);

  // Benchmarks repeat a pass so the card runs at full clock speed, then divide by the count.
  const repeat = Number(query.get('repeat') ?? 1);
  const pass = (name: string, run: () => void) => overlay.pass(name, () => { for (let i = 0; i < repeat; i++) run(); });
  let cut = true;
  const render = (view: View, seconds: number, step: number) => {
    hole.update(sagittariusA.blackHole, view, seconds);
    pass('stars', () => { hole.stars.place(); hole.stars.draw(); });
    pass('disc', () => hole.trace());
    pass('past frames', () => hole.accumulate());
    pass('ring and sky', () => {
      renderer.setRenderTarget(finish.target);
      hole.draw();
      renderer.setRenderTarget(null);
    });
    pass('finish', () => { finish.measure(cut ? -1 : step); finish.draw(); });
    cut = false;
  };

  // Test pictures and benchmarks must not depend on this machine's speed, so they fix the quality.
  const fixed = ['clean', 'repeat', 'frames', 'scale', 'steps'].some((name) => query.has(name));
  let choice = fixed ? 'high' : savedQuality();
  let speed = 0; // ms per million pixels, from the start-up test
  let best: TierName = 'high'; // what this card can manage
  let tier: Tier = tiers.high;
  let control = new QualityControl();
  const applyDetail = () => {
    const { share, steps } = detail(tier, control.level);
    hole.setDetail(Number(query.get('scale') ?? share), Number(query.get('steps') ?? steps));
  };
  const sharpness = () => (fixed ? 1 : devicePixelRatio); // display scaling: screen pixels per window pixel
  const applySize = () => {
    const width = Number(query.get('width') ?? innerWidth), height = Number(query.get('height') ?? innerHeight);
    tier = tiers[choice === 'auto' ? best : choice];
    const size = drawSize(tier, width * sharpness(), height * sharpness());
    renderer.setSize(size.width, size.height, false);
    renderer.domElement.style.width = `${width}px`;
    renderer.domElement.style.height = `${height}px`;
    hole.resize(size.width, size.height, Number(query.get('scale') ?? tier.disc[0]), size.width / width);
    finish.resize(size.width, size.height);
    applyDetail();
    cut = true;
    quality.textContent = choice === 'auto' ? `automatic (${best})` : choice;
  };
  renderer.setPixelRatio(1);
  applySize();
  await hole.prepare();
  await finish.prepare();
  if (!fixed) {
    // Time the hardest view, inside the disc, then start for real.
    const hard = viewFromShot(shots['inside-disc']);
    const ms = await timeFrames(renderer, (i) => render(hard, i / 60, -1));
    const { width, height } = renderer.domElement;
    speed = (ms * 1e6) / (width * height);
    best = chooseTier(speed, innerWidth * sharpness(), innerHeight * sharpness());
    overlay.reset();
    applySize();
  }
  message.hidden = true;

  let flyingThere = false;
  addEventListener('keydown', (event) => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code === 'KeyF') flyingThere = !flyingThere;
    if (event.code === 'KeyG' && !fixed) {
      const order = ['auto', ...tierNames] as const;
      choice = order[(order.indexOf(choice) + 1) % order.length];
      saveQuality(choice);
      control = new QualityControl();
      applySize();
    }
  });
  let resizing = 0;
  addEventListener('resize', () => {
    clearTimeout(resizing);
    resizing = window.setTimeout(() => {
      best = fixed ? best : chooseTier(speed, innerWidth * sharpness(), innerHeight * sharpness());
      applySize();
    }, 150);
  });

  // Scripted run: "frames" steps of a known camera move, then stop. "truth" renders only the final moment, perfectly.
  const frames = Number(query.get('frames') ?? 0);
  const move = moves[(query.get('move') ?? 'still') as MoveName];
  const startTime = Number(query.get('time') ?? 0);
  let last = 0, index = 0, finished = false;
  renderer.setAnimationLoop((now: number) => {
    if (frames) {
      const at = (hole.truth ? frames - 1 : index) / 60;
      if (index < (hole.truth ? 96 : frames)) render(move(opening, at), startTime + at, -1);
      else finished = true;
      index++;
      return;
    }
    // Long pauses, such as a hidden tab, must not fling the camera.
    const seconds = Math.min(0.05, (now - last) / 1000);
    if (!fixed && last && control.frame(now - last)) applyDetail();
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
    render(view, query.has('time') ? startTime : now / 1000, seconds);
    overlay.endFrame(now, `quality       ${quality.textContent}, detail ${Math.round(control.level * 100)}%\ndistance      ${length(view.position).toFixed(2)} horizon radii, ${flight.position.frame.name} frame`);
  });

  window.voyage = {
    gpuName,
    report: () => overlay.report(),
    finished: () => finished,
    quality: () => ({ choice, best, level: control.level, speed, width: renderer.domElement.width, height: renderer.domElement.height }),
    flyingThere: () => flyingThere,
    reset: () => overlay.reset(),
    exposure: () => finish.reading(),
    distance: () => length(flightView(flight, sagittariusA).position),
    /** Largest differences between the GPU table and the exact CPU one, per channel. */
    checkTable: async () => {
      const exact = buildTable(256);
      const { width: w, height: h } = hole.table;
      const gpu = await readTable(renderer, hole, w, h);
      const worst = { angle: 0, end: 0, u: 0, uAt: '', bad: 0 };
      for (let i = 0; i < w * h; i++) {
        worst.angle = Math.max(worst.angle, Math.abs(gpu[i * 4] - exact.phi[i]));
        worst.end = Math.max(worst.end, Math.abs(gpu[i * 4 + 1] - exact.end[i]));
        const du = Math.abs(gpu[i * 4 + 2] - exact.u[i]);
        if (du > 1e-3) worst.bad++;
        if (du > worst.u) { worst.u = du; worst.uAt = `x=${i % w} y=${(i / w) | 0} gpu=${gpu[i * 4 + 2]} exact=${exact.u[i]}`; }
      }
      return worst;
    },
  };
}

async function readTable(renderer: Awaited<ReturnType<typeof createRenderer>>['renderer'], hole: BlackHolePass, w: number, h: number) {
  const backend = renderer.backend as unknown as {
    copyTextureToBuffer(t: unknown, x: number, y: number, w: number, h: number, face: number): Promise<Float32Array>;
  };
  return backend.copyTextureToBuffer(hole.table, 0, 0, w, h, 0);
}

start().catch((error: unknown) => {
  console.error(error);
  window.voyageError = String(error);
  message.hidden = false;
  message.textContent = error instanceof UnsupportedError ? error.message : 'Something went wrong while starting. Details are in the browser console.';
});
