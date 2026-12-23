#!/bin/sh
# Puts captured shots beside their references. Usage: sh tools/compare.sh [capture folder]
d="captures/${1:-latest}"; r=references; t="$d/parts"; mkdir -p "$t"
magick "$r/01-edge-on-disc.png" -gravity center -crop 3840x2160+0+0 +repage -resize 960x540 "$t/r1.png" &
magick "$r/02-tilted-disc.png" -gravity center -crop 3840x2160+0+0 +repage -resize 960x540 "$t/r2.png" &
magick "$r/03-lensed-starfield.png" -resize 960x540 "$t/r3.png" &
magick "$r/04-skimming-disc.png" -resize 960x540 "$t/r4.png" &
for s in edge-on tilted lensed-stars skimming; do magick "$d/$s.png" -resize 960x540 "$t/$s.png" & done
wait
magick montage "$t/r1.png" "$t/edge-on.png" "$t/r2.png" "$t/tilted.png" "$t/r3.png" "$t/lensed-stars.png" "$t/r4.png" "$t/skimming.png" \
  -tile 2x4 -geometry +4+4 -background gray "$d/compare.jpg"
