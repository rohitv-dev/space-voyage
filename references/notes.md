# Milestone 1 references: Sagittarius A*

Status: **approved 2026-12-23**. Collected 2026-12-23.

## Approved colour direction

- Colour is set per black hole through a disc "temperature", mapped to a compressed artistic palette (hotter looks bluer).
- Sgr A* is amber: deep red to orange, near-white only where the gas is brightest.
- Blue-white (image 3) is an early reference for hot discs such as Cygnus X-1, not for Sgr A*.
- Doppler shift uses the same temperature, so the approaching side is bluer as well as brighter.

For development only. Never import these from game code or copy them into the build.

The images are not in the repository. Get them from the source links below.

## 01-edge-on-disc.png (3840x3840)

- **Source:** https://svs.gsfc.nasa.gov/13326/ (frame at 30 s of `Black_Hole_Accretion_Disk_Sim_4k.mp4`)
- **Credit:** NASA's Goddard Space Flight Center/Jeremy Schnittman
- **Type:** simulation (non-rotating black hole)
- **Match, shape:** the main silhouette. The far side of the disc arches over the shadow, and its underside appears as a smaller arc below. A dark gap separates the disc from a hair-thin photon ring.
- **Match, brightness:** the approaching (left) side is brighter. The outer disc fades to nothing with no visible rim.
- **Do not copy:** the dotted pixels just inside the photon ring, or the hard straight cut across the lower arc.

## 02-tilted-disc.png (3840x3840)

- **Source:** https://svs.gsfc.nasa.gov/13326/ (frame at 11.5 s of the same video)
- **Credit:** NASA's Goddard Space Flight Center/Jeremy Schnittman
- **Type:** simulation (non-rotating black hole)
- **Match, fine detail:** long sheared filaments and dark lanes, with finer streaks nearer the centre and bright knots stretched along the orbit. It should never look like even rings or plain noise.
- **Match, colour:** pale peach highlights, then orange, deep red and black.
- **Do not copy:** the dotted pixels inside the photon ring.

## 03-lensed-starfield.png (3840x2160)

- **Source:** https://svs.gsfc.nasa.gov/14619/ (frame at 12 s of `1-Approaching_a_black_hole-4K.mp4`)
- **Credit:** NASA Scientific Visualization Studio; visualizer Robert Hurt (Caltech-IPAC), from the page's credits list
- **Type:** illustration. NASA says it uses a simplified optical model, not full relativistic ray tracing.
- **Match, fine detail:** background stars stretch into short arcs around the hole, and the sky stays visible in the gap between disc and shadow.
- **Match, brightness:** a white-hot inner edge with soft bloom and a strong left-to-right Doppler difference.
- **Do not copy:** its geometry (use 01, 02 and 04), the blurred foreground, or the bright glint at the lower right of the shadow.

## 04-skimming-disc.png (2560x1440)

- **Source:** https://svs.gsfc.nasa.gov/14576/ (frame at 24.5 s of `14576_BH_FlyBy_Rectilinear_8192x4096_60.mp4`)
- **Credit:** NASA's Goddard Space Flight Center/J. Schnittman and B. Powell
- **Type:** simulation (non-rotating, 4.3 million Suns, equivalent to Sgr A*)
- **Altered by us:** the original is a full-sky map. We reprojected it to a flat view, 100 degrees wide.
- **Match, shape:** the close-up finale. The disc becomes a glowing band across the view, with the photon ring curving over a huge black shadow.
- **Match, brightness:** nearly white where the gas is brightest, orange at the sides, and most of the frame dark.
- **Match, fine detail:** fine streaks along the direction of motion, and the Milky Way bent into the gap.
- **Do not copy:** the broken dashes just inside the photon ring.

## 05-galactic-centre-stars.jpg (5174x4469)

- **Source:** https://esahubble.org/images/heic1606a/
- **Credit:** NASA, ESA, and the Hubble Heritage Team (STScI/AURA). Acknowledgment: NASA, ESA, T. Do and A. Ghez (UCLA), and V. Bajaj (STScI)
- **Type:** photo (infrared, shown in assigned colours), centred on Sgr A*
- **Match, shape:** a dense star crowd that thickens towards the centre, broken by ragged dark dust.
- **Match, colour:** mostly warm white and peach stars with a few bright blue ones.
- **Match, brightness:** the spread from countless faint stars to a few bright ones. Render it darker overall than this photo, to keep frames mostly dark.
- **Do not copy:** the diffraction spikes, which come from the telescope.

## Sizes for the build (from the SVS 14576 page)

| Feature | Radius |
| --- | --- |
| Event horizon | about 12.5 million km |
| Photon ring | about 25 million km |
| Disc inner edge | about 38 million km |
| Disc outer edge | about 156 million km |

These are for NASA's model at 4.3 million Suns.

## Gap in this set

NASA's disc is thin and flat. None of these images shows how a disc with real thickness looks from inside or at grazing height, so that part will be our own design.

## Rejected

- **ESO eso2208-eht-mwa** (the real Event Horizon Telescope image of Sgr A*): too blurry to guide detail.
- **SVS 13326 `BH_labeled.jpg`** and the **SVS 14576 title stills:** text covers the image. Clean frames were used instead.
- **SVS 14619 "Black hole up close":** soft foreground, blown-out highlights and visible glitches in the disc.
- **SVS 14576 "Zoom2" video:** little more than stripes.
- **ESO eso1920a** (HAWK-I galactic centre): downloaded but not opened, because at 40303x17463 it was too heavy to decode. Hubble covers the same subject.

# Milestone 2 references: Earth to the Boötes Void

Status: **approved 2026-12-23**. Collected 2026-12-23. `overview-2.jpg` shows the set on one sheet.

## 06-earth.png (2048x2048)

- **Source:** https://epic.gsfc.nasa.gov/ (natural colour, `epic_1b_20261220073443`, 20 December 2026)
- **Credit:** NASA EPIC Team
- **Type:** photo, from the DSCOVR spacecraft
- **Match, colour:** deep navy ocean, dusty tan land and soft white cloud. Calmer than most pictures of Earth.
- **Match, shape:** the edge darkens and turns hazy blue. The atmosphere is very thin.
- **Do not copy:** the fully lit disc. Ours should show a night side too.

## 07-milky-way-inside.jpg (6000x3000)

- **Source:** https://www.eso.org/public/images/eso0932a/
- **Credit:** ESO/S. Brunier
- **Type:** photo, a full-sky panorama
- **Match, shape:** a narrow band with a central bulge, split by ragged dark dust.
- **Match, brightness:** most of the sky is nearly black. Only the centre is bright.
- **Match, colour:** cream near the centre, grey-blue further out.

## 08-spiral-outside.jpg (10027x10105)

- **Source:** https://www.eso.org/public/images/eso9845d/
- **Credit:** ESO
- **Type:** photo, of the galaxy NGC 1232
- **Match, shape:** many broken arms that split and fade, not two perfect spirals.
- **Match, colour:** warm peach core, blue-white arms.
- **Match, fine detail:** the arms are made of bright knots with thin dark dust along their inner edges.
- **Do not copy:** the strong saturation or the noisy background.

## 09-galaxy-field.jpg (4537x4630)

- **Source:** https://esawebb.org/images/webb-first-deep-field/
- **Credit:** NASA, ESA, CSA, and STScI
- **Type:** photo (infrared, shown in assigned colours)
- **Match, shape:** the mix of kinds: soft round ones, thin discs seen edge-on, and small irregular ones.
- **Match, brightness:** a few bright ones among very many faint ones, on black.
- **Match, colour:** mostly cream and white, some orange, a few pale blue.
- **Do not copy:** the star spikes, which come from the telescope, or the bent arcs, which come from a galaxy cluster's gravity.

## 10-cosmic-web.jpg (4000x3000)

- **Source:** https://www.tng-project.org/media/ (`TNG300_gas_dens_temp_375Mpc_4k.jpg`)
- **Credit:** TNG Collaboration, V. Springel
- **Type:** simulation, about 1.2 billion light-years across
- **Match, shape:** where galaxies gather: dense knots, joined by threads, around large empty voids.
- **Do not copy:** its colours, or the white background. It shows gas, and dense areas are dark. We only take the layout.

## Gaps in this set

None of these shows motion, so the streaks are our own design. No picture of the Boötes Void itself is used: the one often shared online is really the dark cloud Barnard 68.

## Rejected

- **NASA star trails from the space station** (iss073e0427643 and 54054828189): the station fills part of the view, and the stars turn in circles instead of rushing past.
- **TNG300 dark matter with insets:** labels and small pictures cover it.
- **Hubble Ultra Deep Field and M101:** the site did not answer.

# Crater references: the Moon and other rocky worlds

Collected 2026-12-23.

## 11-moon-terminator.jpg (5568x3712)

- **Source:** https://images.nasa.gov/details/art002e014055
- **Credit:** NASA
- **Type:** photo by the Artemis II crew, 6 April 2026
- **Match, shape:** deep bowls filled with shadow, soft rims, a wide range of sizes, and a flat floor with a central peak.
- **Do not copy:** the flat blue haze.

## 12-moon-whole.jpg (3000x3000)

- **Source:** https://images.nasa.gov/details/as08-14-2505
- **Credit:** NASA
- **Type:** photo, from Apollo 8, December 1968
- **Match, shape:** dark plains with few craters, and crowded bright highlands.
- **Match, brightness:** small bright fresh craters.

## 13-moon-small-craters.jpg (1400x1400)

- **Source:** https://images.nasa.gov/details/PIA14008
- **Credit:** NASA/GSFC/Arizona State University
- **Type:** photo, from the Lunar Reconnaissance Orbiter
- **Match, shape:** many small craters among few large, clustering together.
- **Match, fine detail:** soft old craters beside sharp fresh ones.

# Famous galaxies

Collected 2026-12-24. All are photos from telescopes.

| Galaxy | Source | Credit |
| --- | --- | --- |
| Sombrero | https://esahubble.org/images/opo0328a/ | NASA/ESA and The Hubble Heritage Team (STScI/AURA) |
| Andromeda | https://esahubble.org/images/heic1502b/ | NASA, ESA, Digitized Sky Survey 2 (Acknowledgement: Davide De Martin) |
| Andromeda, colour and detail | https://esahubble.org/images/heic2501a/ | NASA, ESA, B. Williams (University of Washington) |
| Whirlpool | https://esahubble.org/images/heic0506a/ | NASA, ESA, S. Beckwith (STScI), and The Hubble Heritage Team (STScI/AURA) |
| Triangulum | https://www.eso.org/public/images/eso1424a/ | ESO |
| Centaurus A | https://www.eso.org/public/images/eso1221a/ | ESO |
