import { MeshBasicNodeMaterial, QuadMesh, type Node } from 'three/webgpu';
import { texture, wgslFn } from 'three/tsl';
import { buildTable } from './physics/table';
import { Overlay } from './debug/overlay';
import { shots, viewFromShot, type ShotName } from './debug/shots';
import { flightInput } from './flight/input';
import { flightView, startFlight, stepFlight } from './flight/flight';
import { BlackHolePass } from './render/blackhole/BlackHolePass';
import { createRenderer, UnsupportedError } from './render/device';
import { length } from './space/vec3';
import { sagittariusA } from './world/handcrafted';

declare global { interface Window { voyage?: unknown; voyageError?: string } }

/** Filmic curve applied to each channel alone, so orange stays orange. Curve fit by K. Narkowicz. */
const filmic = wgslFn(/* wgsl */ `
fn filmic(c: vec3f) -> vec3f { return clamp(c * (2.51 * c + 0.03) / (c * (2.43 * c + 0.59) + 0.14), vec3f(0.0), vec3f(1.0)); }`);

const message = document.querySelector<HTMLElement>('#message')!;

async function start(): Promise<void> {
  const query = new URLSearchParams(location.search);
  const { renderer, gpuName } = await createRenderer(document.querySelector('canvas')!);
  const width = Number(query.get('width') ?? innerWidth), height = Number(query.get('height') ?? innerHeight);
  renderer.setPixelRatio(1);
  renderer.setSize(width, height);

  const scale = Number(query.get('scale') ?? 0.5);
  const hole = new BlackHolePass(renderer, Math.round(width * scale), Math.round(height * scale), query.has('flat'));
  hole.maxSteps.value = Number(query.get('steps') ?? 48);
  const material = new MeshBasicNodeMaterial();
  material.colorNode = filmic({ c: texture(hole.output).rgb }) as unknown as Node<'vec3'>;
  const screen = new QuadMesh(material);

  document.querySelector<HTMLElement>('#overlay')!.hidden = query.has('clean');
  const overlay = new Overlay(renderer, document.querySelector('#overlay')!, gpuName);
  const shot = (query.get('shot') ?? 'tilted') as ShotName;
  const override = Object.fromEntries(
    ['distance', 'elevation', 'yaw', 'pitch', 'fov'].filter((k) => query.has(k)).map((k) => [k, Number(query.get(k))]),
  );
  let flight = startFlight(viewFromShot({ ...shots[shot], ...override }), sagittariusA);
  const readInput = flightInput(renderer.domElement);
  document.querySelector<HTMLElement>('#help')!.hidden = query.has('clean');
  let last = 0;
  const frozen = query.get('time');
  const repeat = Number(query.get('repeat') ?? 1);

  await renderer.compileAsync(screen, screen.camera);
  message.hidden = true;
  renderer.setAnimationLoop((now: number) => {
    // Long pauses, such as a hidden tab, must not fling the camera.
    const seconds = Math.min(0.05, (now - last) / 1000);
    flight = stepFlight(flight, readInput(seconds), seconds, sagittariusA);
    last = now;
    const view = flightView(flight, sagittariusA);
    // Benchmarks repeat the pass so the card runs at full clock speed, then divide by the count.
    overlay.pass('black hole', () => {
      for (let i = 0; i < repeat; i++) hole.render(sagittariusA.blackHole, view, frozen ? Number(frozen) : now / 1000);
    });
    overlay.pass('screen', () => screen.render(renderer));
    overlay.endFrame(now, `distance      ${length(view.position).toFixed(2)} horizon radii, ${flight.position.frame.name} frame`);
  });

  window.voyage = {
    gpuName,
    report: () => overlay.report(),
    reset: () => overlay.reset(),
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
