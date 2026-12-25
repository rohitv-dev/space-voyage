import { wgsl } from 'three/tsl';

/** What every form of nebula is made with (nebula.wgsl.ts). */
export const parts = wgsl(/* wgsl */ `
// What a form has at a point. glow: light given off for each size crossed. dust: what is taken of the light behind, for
// each size. gap: how far on there is surely nothing, 0 or less inside it. fine: the step to take in it, or near it.
struct NebulaGas { glow: vec3f, dust: f32, gap: f32, fine: f32 }

fn nebNothing() -> NebulaGas { return NebulaGas(vec3f(0.0), 0.0, 1e3, 0.05); }

// Lays one part of a form into the gas. away: how far this point is outside the part.
fn nebAdd(gas: ptr<function, NebulaGas>, glow: vec3f, dust: f32, away: f32, fine: f32) {
  if (away > 0.0) {
    if (away < (*gas).gap) { (*gas).gap = away; (*gas).fine = min((*gas).fine, fine); }
    return;
  }
  (*gas).fine = select(fine, min((*gas).fine, fine), (*gas).gap <= 0.0);
  (*gas).gap = 0.0;
  (*gas).glow += glow;
  (*gas).dust += dust;
}

// A thin thread where noise passes its middle, the thinner the sharper.
fn nebThread(value: f32, sharp: f32) -> f32 {
  let ridge = max(1.0 - sharp * abs(value - 0.5), 0.0);
  return ridge * ridge;
}

// How far detail of this size shows: gone before it is smaller than a pixel, so that nothing shimmers.
fn nebSeen(size: f32, footprint: f32) -> f32 { return 1.0 - smoothstep(0.35 * size, size, footprint); }`);
