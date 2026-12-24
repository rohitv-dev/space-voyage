// Measured distances in megaparsecs, by OpenNGC name. They are used in place of the redshift.
// "checked: false": typed in without the paper at hand, still to be compared with it.
const list = (source, distances, more) => Object.entries(distances).map(([name, mpc]) => [name, { mpc, source, ...more }]);
const unchecked = { checked: false };

export const DISTANCES = Object.fromEntries([
  ...list('Pietrzynski et al. 2019, Nature 567, 200', { 'ESO056-115': 0.0496 }),
  ...list('Graczyk et al. 2020, ApJ 904, 13', { NGC0292: 0.0624 }),
  // M87 is the centre of the Virgo cluster, so it has the cluster's distance with no depth.
  ...list('Mei et al. 2007, ApJ 655, 144', { NGC4486: 16.5 }),
  ...list('McConnachie 2012, AJ 144, 4', { NGC6822: 0.459 }),
  ...list('McConnachie et al. 2005, MNRAS 356, 979', {
    NGC0185: 0.63, IC1613: 0.686, IC0010: 0.750, NGC0221: 0.763, NGC0147: 0.776, NGC0224: 0.778, NGC0205: 0.82, NGC0598: 0.84,
  }),
  ...list('Karachentsev et al. 2004, AJ 127, 2031; 2005, AJ 129, 178; and later papers', {
    NGC3109: 1.35, IC5152: 1.74, NGC0300: 1.86, NGC0055: 2.00, IC3104: 2.27, IC4662: 2.44, NGC4190: 2.82, NGC4214: 2.94,
    NGC4163: 2.96, NGC1560: 2.99, NGC2403: 3.04, NGC0404: 3.08, NGC3741: 3.13, NGC2366: 3.19, NGC1569: 3.19, IC0342: 3.28,
    NGC0247: 3.4, NGC5102: 3.40, NGC5237: 3.40, NGC5206: 3.47, NGC0253: 3.49, NGC3034: 3.53, NGC5253: 3.53, NGC2976: 3.56,
    NGC4945: 3.59, NGC6789: 3.6, NGC3031: 3.6, NGC5128: 3.68,
  }),
  ...list('Freedman et al. 2001, ApJ 553, 47', {
    NGC0925: 9.16, NGC1365: 17.95, NGC1425: 21.88, NGC2090: 11.75, NGC2541: 11.22, NGC3198: 13.80, NGC3319: 13.30,
    NGC3351: 10.00, NGC3368: 10.52, NGC3621: 6.64, NGC3627: 10.05, NGC4321: 15.21, NGC4414: 17.70, NGC4535: 15.78,
    NGC4536: 14.93, NGC4548: 16.22, NGC4639: 21.98, NGC4725: 12.36, NGC5457: 6.70, NGC7331: 14.72,
  }),
  ...list('McQuinn et al. 2016, ApJ 826, 21', { NGC5194: 8.58 }),
  ...list('McQuinn et al. 2016, ApJ 826, 21 (M51, whose companion this is)', { NGC5195: 8.58 }),
  ...list('McQuinn et al. 2016, AJ 152, 144', { NGC4594: 9.55 }),
  ...list('McQuinn et al. 2017, AJ 154, 51', { NGC5055: 8.87, NGC0628: 9.77 }),
  ...list('Reid et al. 2019, ApJ 886, L27', { NGC4258: 7.58 }),
  ...list('Tully et al. 2013, AJ 146, 86', { NGC5236: 4.66, NGC4736: 4.59, NGC4826: 4.41, NGC6946: 6.8 }, unchecked),
  ...list('McConnachie 2012, AJ 144, 4; Karachentsev et al.', {
    'ESO356-004': 0.147, 'ESO351-030': 0.086, UGC05470: 0.254, PGC088608: 0.086, PGC000143: 0.933, PGC029653: 1.43,
    UGC05373: 1.43, UGC04305: 3.39, 'ESO097-013': 4.2,
  }, unchecked),
]);

/**
 * Inclinations in degrees where the outline misleads: a bulge, halo or thick starburst makes these discs look rounder than
 * they are. "positionAngle" replaces the outline's major axis, in degrees from north through east.
 */
export const INCLINATIONS = {
  NGC0224: { degrees: 77, source: 'de Vaucouleurs 1958, ApJ 128, 465', checked: false },
  NGC4594: { degrees: 84, source: 'Emsellem et al. 1996, A&A 312, 777', checked: false },
  // The companion draws the outline out; the gas turns about this axis.
  NGC5194: { degrees: 22, positionAngle: 173, source: 'Colombo et al. 2014, ApJ 784, 4', checked: true },
  NGC3034: { degrees: 80, source: 'Lynds & Sandage 1963, ApJ 137, 1005, as used by Westmoquette et al. 2007, ApJ 671, 358', checked: true },
  // Centaurus A: the mean of its warped dust disc from 90 to 200 arcseconds, not the outline of its halo.
  NGC5128: { degrees: 80, positionAngle: 120, source: 'Quillen et al. 2010, PASA, Table 1 (Espada, Quillen 2006, Oosterloo)', checked: true },
};

/**
 * The side of the disc nearer to us, roughly along the minor axis, in degrees from north through east.
 * For other galaxies it is picked at random.
 */
export const NEAR_SIDES = {
  NGC0224: { degrees: 315, source: 'Iye & Richter 1985, A&A 144, 471, as given by Iye et al. 2019, ApJ 886, 133', checked: true },
  NGC0598: { degrees: 290, source: 'Cioni et al. 2008, A&A 487, 131', checked: true },
  NGC3034: { degrees: 335, source: 'Westmoquette et al. 2007, ApJ 671, 358', checked: true },
  NGC5128: { degrees: 30, source: 'Quillen et al. 2010, PASA, Table 1 (Espada, Quillen 2006, Oosterloo)', checked: true },
  NGC4594: { degrees: 180, source: 'NASA, Hubble: seen from 6 degrees north of its plane; ESO photo eso0007a', checked: true },
  NGC5194: { degrees: 80, source: 'Tully 1974, ApJS 27, 437, as used by Bradley et al. 2004, ApJ 603, 463', checked: true },
};
