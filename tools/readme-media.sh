#!/bin/sh
# Rebuilds the README images and the gallery thumbnails from the software preview.
# Needs Node 18+ and ffmpeg. Run from the repository root.
set -eu

SKILL=dithering-animation
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

# Paletted PNG/GIF, nearest-neighbour scaling: the dither pattern stays sharp.
pal='split[a][b];[a]palettegen=max_colors=256:stats_mode=full[p];[b][p]paletteuse=dither=none'

# Thumbnails for the site gallery, 480x270.
(cd "$SKILL" && node scripts/preview.mjs --no-sheet --out "$TMP/posters")
mkdir -p assets/thumbs
for f in "$TMP"/posters/[0-9]*.png; do
  ffmpeg -v error -y -i "$f" -vf "scale=480:270:flags=neighbor,$pal" "assets/thumbs/$(basename "$f")"
done

# Hero (960x540) and social card (1280x640).
ffmpeg -v error -y -i "$TMP/posters/01-sanctuaire-egeen.png" -vf "$pal" assets/hero.png
(cd "$SKILL" && node scripts/preview.mjs examples/01-sanctuaire-egeen.html --view 1280x640 --no-sheet --out "$TMP/social")
ffmpeg -v error -y -i "$TMP/social/01-sanctuaire-egeen.png" -vf "$pal" assets/social.png

# Loops shown in the README, 480 px wide, 10 fps.
LOOPS="16-chateau-hiver 38-bassin-koi 41-combat-jrpg 48-gb-plateforme 56-champ-de-flux 57-polyedres"
mkdir -p assets/loops
for n in $LOOPS; do
  (cd "$SKILL" && node scripts/preview.mjs "examples/$n.html" --gif --fps 10 --no-sheet --out "$TMP/gifs")
  ffmpeg -v error -y -i "$TMP/gifs/$n.gif" \
    -vf "scale=480:-1:flags=neighbor,split[a][b];[a]palettegen=max_colors=128:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle" \
    -loop 0 "assets/loops/$n.gif"
done
