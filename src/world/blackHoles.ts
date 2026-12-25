/** What the black holes of every maker and file share. */
import { INNERMOST_STABLE_ORBIT } from '../physics/orbits';
import type { BlackHole } from './types';

/** As Sagittarius A*: its gas seems as quick whatever the mass. A disc's timeScale is (times * solarMasses) / mass. */
export const PACE = { times: 80, mass: 4.3e6 };

/** A hole with no disc: nothing is falling into it. */
export const bareHole = (solarMasses: number): BlackHole => ({
  solarMasses, discInner: INNERMOST_STABLE_ORBIT, discOuter: INNERMOST_STABLE_ORBIT, discThickness: 0,
  temperature: 0, brightness: 0, dopplerStrength: 0, timeScale: 1, bare: true,
});
