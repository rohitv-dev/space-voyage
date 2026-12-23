import { horizonRadiusMetres, INNERMOST_STABLE_ORBIT } from '../physics/orbits';
import { createFrame } from '../space/frames';
import { AU, KM, LIGHT_YEAR, MEGAPARSEC } from '../space/units';
import type { Provider } from './types';

export const universe = createFrame('universe', MEGAPARSEC, Infinity);
export const milkyWay = createFrame('galaxy', LIGHT_YEAR, 1e6, { frame: universe, offset: [0, 0, 0] });
const centre = createFrame('system', AU, 1e6, { frame: milkyWay, offset: [0, 0, 0] });
const nearHole = createFrame('local', KM, 1e12, { frame: centre, offset: [0, 0, 0] });

const SOLAR_MASSES = 4.3e6;

export const sagittariusA = {
  name: 'Sagittarius A*',
  origin: 'handcrafted',
  position: { frame: nearHole, offset: [0, 0, 0] },
  radius: horizonRadiusMetres(SOLAR_MASSES),
  closest: 1.6,
  arrival: { distance: 27, elevation: 0.2 }, // the whole disc in view, from a little above it
  blackHole: {
    solarMasses: SOLAR_MASSES,
    discInner: INNERMOST_STABLE_ORBIT,
    discOuter: 12.3,
    discThickness: 0.045,
    temperature: 0.26,
    brightness: 0.62,
    dopplerStrength: 2,
    timeScale: 80,
  },
} as const;

export const handcrafted: Provider = { places: () => [sagittariusA] };
