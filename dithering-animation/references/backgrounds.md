# Procedural site backgrounds

A site background is seen from a distance, behind text someone is reading. It has to be calm, legible and light, and it has to know how to stay quiet. Examples 56 to 67 (the "Abstract / site backgrounds" category of the gallery) are ready-to-copy models.

## Where to put the animation

| Use | Setting | Example |
|---|---|---|
| Whole-page background | `backdrop: true`: fixed behind the content, no interface; the pointer is tracked over the whole window | `67-page-gradient-maille.html`, `templates/page-background.html` |
| Hero or section | `container: '#hero'`, `ui: false`; add `pointer: 'window'` if content covers the scene | `templates/banner.html` |
| Demo page | full screen (default) | 56 to 66 |

With `container`, the engine stops rendering the scene when it leaves the screen (IntersectionObserver). A `backdrop` always covers the window: it runs as long as the tab is visible.

## What the engine gives backgrounds

- **Intensity**: `intensity: 0.7` (0 to 1) pulls the whole image towards the darkest colour of the palette, before dithering: the contrast drops without leaving the palette. Adjustable without touching the code with `?intensity=0.6` in the URL, or live with `Dither.pixels(spec).app.setIntensity(v)` (the slider in example 67).
- **Scroll**: `k.scroll.y` (px) and `k.scroll.p` (0 at the top of the page, 1 at the bottom). Read it in `draw` to change the time of day, the colours, or to shift layers in parallax.
- **Pointer**: `k.pointer.{x, y, active}` (0..1). Always handle `active === false`: the animation must be complete without a mouse (phone, capture, reduced motion).
- **Reduced motion**: the image freezes at the `still` instant; choose a composed instant, not an in-between.

## Rules for a good background

1. **Slow motion**: 20 to 40 s loops, one or two turns or cycles per loop, nothing that blinks or jumps.
2. **Low contrast where people read**: subject moved to one side (`cx = W * 0.6`), or softened edges, or reduced intensity; text cards placed on top have a solid or nearly solid background.
3. **Blends between neighbouring colours**: mix a *position along a path of palette colours* (pink → peach → cream → lilac → blues), not two distant RGB colours. Orange + lilac dithers into a crawling grain; the path dithers between two neighbours (example 67).
4. **Sharp, never blurred**: thin lines antialiased over one pixel (a softened square wave, `clamp(cos(a) * k)`), curves sampled per pixel, no image blur. Whole-number upscaling: `pixelSize` 3 or 4.
5. **Light**: under 10 ms per frame at 1920 × 1080 on a laptop (measure with `scripts/preview.mjs --view 1920x1080`), `fps: 30`, `pixelSize: 4` for heavy per-pixel work.

## Pure procedural, a function of time

The engine requires a pure `draw(g, t, k)`: same `t`, same image. Simulations (reaction–diffusion, automata, attractors) therefore don't advance frame by frame; they are computed **once in `setup`**, then animated by a periodic quantity:

| Technique | What is precomputed | What moves with `t` | Example |
|---|---|---|---|
| Streamlines | evenly spaced lines of an angle field (seeds on a grid, stopping near a neighbour) | ink travelling along each line once per loop, faded at both ends | 56 |
| Software 3D | vertices, faces | rotations by whole turns, face sorting, per-face shading | 57, 58 |
| Implicit field (metaballs, SDF) | nothing | centres on Lissajous curves with whole frequencies; shading from the gradient | 59 |
| Tiling (Truchet, Wang) | nothing | each tile turns as a wave passes; a tile symmetric under a half turn closes the loop | 60 |
| Reaction–diffusion (Gray–Scott) | the final field on a torus (0.4 s) | a threshold breathing in a wave, a turning raking light, one tile of drift per loop | 61 |
| Cyclic automaton | the phase of each cell once the periodic regime is reached | the phase turns: a continuous wave front, smoothed between cells | 62 |
| Interference, moiré | nothing | drifting centres, rings flowing by a whole number per loop | 63 |
| Wireframe terrain | nothing | periodic sine terrain along the direction of travel; one period forward per loop; a floating horizon hides the ridges | 64 |
| Strange attractor | one long trajectory (4th-order Runge–Kutta) | evenly spaced comets advancing by one interval per loop, faded at both ends | 65 |
| Parametric curves (harmonograph, Lissajous) | nothing | a phase makes one turn per loop | 66 |
| Mesh gradient | nothing | colour points on Lissajous curves; scroll and pointer | 67 |

Recompute whatever depends on the size (streamlines, static backgrounds) when `k.w` or `k.h` changes, keyed on `w + 'x' + h`: the window gets resized, the image has to follow.

## Pitfalls specific to backgrounds

| Symptom | Cause | Fix |
|---|---|---|
| Dither crawling in coloured grain | a mix of two distant hues missing from the palette | interpolate a position along a path of neighbouring colours |
| Moiré or rings that "shimmer" | a grating finer than 8 dither pixels | period ≥ `H / 12`, softened square waves rather than dithered sines |
| A sharp band in the middle of a gradient | a gradient passing exactly through a palette colour over a wide area | a radial or diagonal gradient, or add a ripple |
| Text unreadable in places | a light subject behind the text | move the subject, lower `intensity`, a solid text card |
| `NaN` value or index outside a ramp | a tiny negative rounding (`-1e-14`) in a colour computation | clamp before `pow` and before indexing a ramp (`Math.max(0, …)`) |
| Page struggling on a phone | per-pixel work at 640 × 360 | `pixelSize: 4`, `fps: 30`, precompute in `setup` |
