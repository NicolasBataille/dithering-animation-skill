# Performance (phones included)

A dither with large pixels is a gift: the scene renders at low resolution (one dither pixel = 2 CSS px by default), then scales up without smoothing. A complete diorama holds 60 fps on a recent laptop and 30 fps on a mid-range phone within this budget.

## Diorama budget

| Item | Suggested budget | How |
|---|---|---|
| Triangles | ≤ 150,000 | `K.bake(group)` merges static scenery by material; faceted shapes (few segments) |
| Draw calls | ≤ 150 | `bake`; `K.tufts` and `K.particles` are instanced (one call for thousands of objects) |
| Animated water | ≤ 30,000 vertices | `seg` of `K.water`; a flat plane in the deep-water colour beyond it |
| Terrain | ≤ 120 × 120 segments | gentle relief: 80 × 80 is enough |
| Point lights | ≤ 6 | distant fires as `glow` (non-lighting); `K.flicker` on two or three only |
| Shadows | one 2048 map, `light.sun.area` as tight as possible | a shadow area that is too large means blurry, costly shadows |
| `update(k, t)` | < 2 ms | no allocation per frame (reuse vectors and arrays created in `build`) |

## Engine settings

- `pixelSize`: 2 (3D default); 3–4 for a page background or a slow phone. The number of rendered pixels falls with the square.
- `maxDpr` (2 by default) and `maxPixels` (2.4 Mpx) cap the resolution of non-dithered renders (halftone, CRT, braille, ASCII) on very dense screens.
- `fps: 30` for a background or a banner: half the work, motion still smooth at moderate speeds.
- `msaa`: automatic below 1.6 Mpx; `msaa: false` saves a little on phones.
- `shadows: false` for a scene without a sun (night, underwater): one render pass fewer.
- Floyd–Steinberg and Atkinson are computed on the CPU (GPU readback): keep them for stills and small sizes.
- The engine stops rendering when the scene leaves the screen (IntersectionObserver) and doesn't redraw a paused image; the browser suspends the animation of a hidden tab, and the clock resumes without a jump on return.

## 2D scenes

The CPU framebuffer (`Dither.pixels`) redraws the whole image every frame: stay under ~100,000 logical pixels (320 × 180 = 57,600). Glows (`glow`) and filled ellipses cost more than rectangles; precompute sprites and static layers in `setup` (a separate `Raster` copied pixel by pixel).

## One page, one live scene

Browsers limit the number of WebGL contexts (8 to 16) and each scene runs continuously: a gallery shows pre-rendered images or loops and opens only one live scene at a time (see `index.html`).

## Measuring

- `node scripts/preview.mjs page.html` prints the software render time (a rough guide); `node scripts/capture.mjs page.html` measures the time per frame in a real browser.
- In the browser: the Performance tab, or `renderer.info.render.triangles` and `renderer.info.render.calls` through `k.renderer` in `update`.
