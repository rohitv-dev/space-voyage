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
