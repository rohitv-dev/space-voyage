# Licence of the catalogue files

`stars.bin`, `star-names.json`, `galaxies.bin` and `galaxy-names.json` are converted from the two works below.
The converted files are licensed under the
[Creative Commons Attribution-ShareAlike 4.0 International licence](https://creativecommons.org/licenses/by-sa/4.0/)
(CC BY-SA 4.0). This applies to these data files, not to the rest of the game.

## Sources

- **HYG database, version 4.2**, by David Nash (astronexus): <https://codeberg.org/astronexus/hyg>. CC BY-SA 4.0.
  The folder of older files there also carries CC BY-SA 2.5.
- **OpenNGC**, by Mattia Verga: <https://github.com/mattiaverga/OpenNGC>. CC BY-SA 4.0.

## Changes made

Stars (`tools/catalogue/stars.mjs`):

- The Sun is left out. Positions are turned from parsecs to light-years, and only some fields are kept.
- Where no distance is known, stars brighter than magnitude 6.5 are placed by the typical brightness of their
  spectral type, at most 5,000 light-years away, and marked as uncertain. Fainter ones are left out.
- Beta Phoenicis is placed at 56.7 parsecs, from the note in SIMBAD that the HYG 4.4 read-me quotes.
- Missing colours are filled in from the spectral type.
- The spectral type is kept as a one-byte code of its class. Exact types are kept for O and B stars (Ia0 as
  Ia); cooler ones only as early or late, with their luminosity class. Of a pair the first star's type counts,
  of a range of classes the least luminous, and what is unclear is marked unknown.
- Stars within 0.05 light-years of a brighter one are merged into it; their names and HIP and HD numbers
  become its names.
- Names are written out in several forms, and a few well-known second names are added.

Galaxies (`tools/catalogue/galaxies.mjs`):

- Only single galaxies are kept, and of those only ones with a size, a brightness and a usable distance.
- Distances come from published measurements, from membership of the Virgo or Fornax cluster (with a made-up
  depth within the cluster), or else from the redshift (Hubble constant 70 km/s/Mpc). IC 3418, for which the
  source gives a wrong velocity, is counted in the Virgo cluster.
- Absolute magnitudes and radii are computed from those distances. A few missing blue magnitudes are estimated
  from the visual ones.
- The direction of each disc's pole is worked out from its outline. Which side is nearer, and a few missing
  position angles, are made up. For a few famous galaxies the nearer side, the inclination or the position angle
  are taken from the literature.
- Missing types are filled in, names are made readable, and a few well-known names are added.

## Acknowledgements passed on from OpenNGC

- This research has made use of the NASA/IPAC Extragalactic Database (NED), which is operated by the Jet
  Propulsion Laboratory, California Institute of Technology, under contract with the National Aeronautics and
  Space Administration. <http://ned.ipac.caltech.edu/>
- We acknowledge the usage of the HyperLeda database. <http://leda.univ-lyon1.fr>
- This research has made use of the SIMBAD database, operated at CDS, Strasbourg, France.
  <http://simbad.u-strasbg.fr/simbad/>
- Databases of HEASARC, the High Energy Astrophysics Science Archive Research Center (messier, mwsc, lbn,
  plnebulae, lmcextobj and smcclustrs). <http://heasarc.gsfc.nasa.gov/>
- Harold Corwin's NGC/IC Positions and Notes. <http://haroldcorwin.net/ngcic/index.html>

## Papers for the distances

- Blakeslee et al. 2009, ApJ 694, 556 (Fornax cluster)
- Freedman et al. 2001, ApJ 553, 47
- Graczyk et al. 2020, ApJ 904, 13
- Karachentsev et al. 2004, AJ 127, 2031; 2005, AJ 129, 178; and later papers
- McConnachie et al. 2005, MNRAS 356, 979
- McConnachie 2012, AJ 144, 4
- McQuinn et al. 2016, ApJ 826, 21; 2016, AJ 152, 144; 2017, AJ 154, 51
- Mei et al. 2007, ApJ 655, 144 (Virgo cluster)
- Pietrzynski et al. 2019, Nature 567, 200
- Reid et al. 2019, ApJ 886, L27
- Tully et al. 2013, AJ 146, 86

Inclinations: de Vaucouleurs 1958, ApJ 128, 465; Emsellem et al. 1996, A&A 312, 777; Colombo et al. 2014, ApJ 784, 4
(also M51's position angle); Lynds & Sandage 1963, ApJ 137, 1005. Centaurus
A's dust disc (inclination, position angle and nearer side): Quillen et al. 2010, PASA, table 1.
Nearer sides: Iye & Richter 1985, A&A 144, 471; Cioni et al. 2008, A&A 487, 131; Westmoquette et al. 2007, ApJ 671,
358; NASA and ESO pictures of the Sombrero; Tully 1974, ApJS 27, 437.
