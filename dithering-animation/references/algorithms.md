# Dither algorithms and render modes

The engine renders the scene in continuous colour (linear HDR), applies the tilt-shift and the grading, then one of six render modes. The DITHER mode brings each pixel back to the palette with one of seven algorithms. Everything can be switched while running: keys `1`–`6` (render mode) and `A` (algorithm), or `?mode=` and `?algo=` in the URL.

## Algorithms (DITHER mode)

| Algorithm | How it works | Look | For |
|---|---|---|---|
| `bayer8` (default) | ordered threshold, 8×8 matrix: 64 levels | fine, regular pattern, soft gradients | animation, dioramas, anything that moves |
| `bayer4` | 4×4 matrix: 16 levels | stronger crosshatch, a "machine" look | 1 bit, 4 colours, Game Boy, outright retro |
| `bayer2` | 2×2 matrix: 4 levels | coarse checkerboard | very low resolutions, poster effect |
| `blue` | threshold on a 64×64 blue-noise texture (built at start-up, void-and-cluster method) | organic grain with no repeating pattern | night, fog, fairy tale, natural materials |
| `floyd` | Floyd–Steinberg error diffusion in serpentine order (85 % of the error, fewer stray pixels) | the most faithful for a still image | posters, still captures |
| `atkinson` | diffusion to six neighbours, passing on only 6/8 of the error | contrasty, clean whites and blacks, Macintosh look | 1 bit, engraving, stills |
| `none` | nearest palette colour, no dithering | flat areas | checking a palette, "flat" style |

Ordered thresholds (Bayer, blue noise) are **stable over time**: a still pixel keeps its colour, only what moves changes. Error diffusion redistributes the whole image on every frame and makes the pattern crawl: keep it for stills (the engine computes it on the CPU).

### Colour matching (OKLab)

For each colour, the engine picks the nearest palette colour and a **partner** the colour leans towards, then the mixing ratio; the threshold (Bayer or blue noise) decides pixel by pixel. Distances are measured in OKLab (perceptual), with chroma weighted ×1.6 to prefer shades of the same hue.

- **Contrast penalty** (`penalty`, 0.3): a high-contrast pair is used only if the mix really calls for it; lower = more dithering, higher = more flat areas.
- **Hue guard**: a saturated colour is never dithered with a hue more than ~70° away; two opposite hues (blue and ochre, red and green) never form a pair. This is what prevents muddy greys.
- **Fade**: between two shades of the same hue, dithering starts from a few dots (continuous gradients); between distant colours it needs a real mix (no isolated dots).
- **Exact flat colours**: a colour taken exactly from the palette (pixel art drawn with `k.pal(i)`) stays flat, without a single dot of its neighbour.

The same rule runs in GLSL (browser) and in JavaScript (a 32,768-entry table for the CPU): both paths give the same image.

## Render modes

| Mode | Key | How it works | Settings (`spec`) |
|---|---|---|---|
| DITHER | `1` | dithered to the palette, large sharp pixels (`pixelSize` CSS px, 2 by default in 3D, 3 in 2D) | `dither`, `pixelSize`, `palette`, `penalty` |
| HALFTONE | `2` | four rotated CMYK screens (C 15°, M 75°, Y 0°, K 45°), dots whose area follows the ink, on grainy cream paper | `halftoneCell` |
| CRT | `3` | Gaussian beam per line (thicker on light areas), RGB triad mask, bloom, curvature, vignette, slight flicker | `crtPixel` |
| BRAILLE | `4` | 2×4 braille characters: each dot lights up from luminance and the dither threshold, palette colour, dark background | `braillePitch` |
| BLOCKS | `5` | half blocks (▀▄): two vertical pixels per cell, palette colours | `block` |
| ASCII | `6` | glyphs chosen by luminance, coloured from the palette | (automatic cell size) |

The ASCII mode converts the whole finished image. To choose which parts become characters, mix them with dithering or animate a scene into text and back, use the glyph layer instead (`glyphs.md`).

All modes start from the same tilt-shifted image: a scene designed for DITHER stays readable in the others. Very dark dioramas benefit from raising `grade.exposure` for the BRAILLE and ASCII modes.

## Tilt-shift

Depth-of-field blur simulated in screen space: a sharp horizontal band (`focus`, `band`), a transition (`falloff`), and a 28-sample disc blur (golden angle) whose radius grows with the distance from the band (`blur`, in CSS px). Applied before dithering: the dither pattern itself stays sharp, only the image blurs. This is what gives the "scale model" look.

## Grading

`grade: { exposure, contrast, saturation, strength }`, applied before dithering: exposure, soft highlight compression (above 0.8, in 3D), conversion to sRGB, contrast, saturation. `strength` < 1 softens the dithering (less mixing).
