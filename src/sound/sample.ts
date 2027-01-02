/**
 * The listening sample (sample.html): not part of the game. tools/sound-sample.mjs makes one file of the two.
 */
import { IMPACT, STRETCH, TUNNEL } from '../flight/warpJump';
import { createFrame } from '../space/frames';
import { LIGHT_YEAR } from '../space/units';
import { neutronStars } from '../world/neutronStars';
import type { Mood, Scale } from './mood';
import { Sound } from './Sound';

// Only the turns are wanted, so where they stand from does not matter.
const stars = neutronStars({ frame: createFrame('sample', LIGHT_YEAR, 1), offset: [0, 0, 0] });
const turnOf = (name: string) => stars.find((place) => place.name === name)!.neutronStar.turn;

interface Spot { readonly name: string; readonly near: Mood['near']; readonly turn?: number }
const SPOTS: Record<string, Spot> = {
  vela: { name: 'Vela pulsar', near: 'neutronStar', turn: turnOf('Vela pulsar') },
  crab: { name: 'Crab pulsar', near: 'neutronStar', turn: turnOf('Crab pulsar') },
  magnetar: { name: 'the magnetar', near: 'neutronStar', turn: turnOf('XTE J1810-197') },
  hole: { name: 'the black hole, slow deep breaths', near: 'blackHole' },
};
/** Seconds: speeding up, cruising, slowing. */
const UP = 6, CRUISE = 4, DOWN = 6;

const sound = new Sound();
let music: HTMLButtonElement | null = null, spot: HTMLButtonElement | null = null;
/** When the flight began, in milliseconds; 0 if none. */
let flight = 0;

const $ = <T extends HTMLElement>(selector: string) => document.querySelector(selector) as T;
const all = (selector: string) => [...document.querySelectorAll<HTMLButtonElement>(selector)];

function apply(): void {
  const t = (performance.now() - flight) / 1000;
  if (flight && t > UP + CRUISE + DOWN) flight = 0;
  const speed = flight ? Math.max(0, Math.min(t / UP, 1, (UP + CRUISE + DOWN - t) / DOWN)) : 0;
  const at = spot && SPOTS[spot.dataset.place!];
  sound.setMood({
    scale: (music?.dataset.music ?? 'stars') as Scale, near: at?.near ?? 'none', closeness: at ? 1 : 0,
    turn: at?.turn, speed, flying: flight > 0,
  });
  for (const button of all('button[data-music], button[data-place]')) {
    button.setAttribute('aria-pressed', String(button === music || button === spot));
  }
  $('#flight').setAttribute('aria-pressed', String(flight > 0));
  const heard = [
    music && `${music.firstChild!.textContent!.trim().toLowerCase()} music`,
    flight && 'a flight',
    at?.turn ? `${at.name}, one pulse every ${at.turn < 1 ? `${(at.turn * 1000).toFixed(0)} ms` : `${at.turn.toFixed(1)} s`}` : at?.name,
  ].filter(Boolean);
  $('#now').textContent = heard.length ? `Playing: ${heard.join('; ')}.` : 'Nothing is playing.';
}

/** Every tap may be the first. */
function tapped(): void {
  // Music that ends goes first, so that it does not change on the way out; music that begins goes after the mood.
  if (!music) sound.playMusic(false);
  apply();
  if (music) sound.playMusic(true);
  sound.start();
}

for (const button of all('button[data-music]')) {
  button.onclick = () => { music = music === button ? null : button; tapped(); };
}
for (const button of all('button[data-place]')) {
  const turn = SPOTS[button.dataset.place!].turn;
  if (turn) {
    button.querySelector('small')!.textContent = turn < 1 ? `${Math.round(1 / turn)} pulses a second` : `a pulse every ${turn} seconds`;
  }
  button.onclick = () => { spot = spot === button ? null : button; tapped(); };
}
$('#chime').onclick = () => {
  tapped();
  sound.chime();
};
let warping: number[] = [];
$('#warp').onclick = () => {
  tapped();
  warping.forEach(clearTimeout);
  sound.warp.end();
  // A moment for the sound to wake, then the cues as the game gives them.
  const cue = (seconds: number, run: () => void) => window.setTimeout(run, 200 + seconds * 1000);
  warping = [cue(0, () => sound.warp.enter(false)), cue(STRETCH, () => sound.warp.tunnel()), cue(STRETCH + TUNNEL, () => sound.warp.arrive(IMPACT))];
};
$('#flight').onclick = () => { flight = flight ? 0 : performance.now(); tapped(); };
$('#stop').onclick = () => {
  music = spot = null;
  flight = 0;
  warping.forEach(clearTimeout);
  sound.stop();
  apply();
};
$<HTMLInputElement>('#music').oninput = (e) => sound.setMusicVolume(Number((e.target as HTMLInputElement).value) / 100);
$<HTMLInputElement>('#effects').oninput = (e) => sound.setEffectsVolume(Number((e.target as HTMLInputElement).value) / 100);
setInterval(() => { if (flight) apply(); }, 100);
document.addEventListener('visibilitychange', () => sound.setHidden(document.hidden));
addEventListener('pointerdown', () => sound.wake());
addEventListener('touchend', () => sound.wake());
