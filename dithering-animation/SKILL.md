---
name: dithering-animation
description: Makes dithered animations that loop without a seam, as standalone HTML pages: living tilt-shift 3D dioramas in the style of a scale model (village, harbour, temple, island, forest…), animated 2D pixel-art scenes, page backgrounds and banners, abstract procedural site backgrounds (flow field, polyhedra, metaballs, Truchet tiles, reaction–diffusion, cellular automata, moiré, attractors, mesh gradients), with Bayer, blue noise, Game Boy, PICO-8, halftone, CRT, braille and ASCII renders. Use it whenever someone asks for a dithered animation, animated pixel art, a miniature or diorama, a retro background, an 8- or 16-bit scene, or a "dithering" look.
---

# Dithered animation

Make a polished dithered animation quickly: a living tilt-shift 3D diorama (like a scale model), a 2D pixel-art scene, a page background or a banner. Everything fits in standalone HTML pages that loop without a seam, work from `file://` and call nothing external.

Use for: dithering, Bayer, animated pixel art, diorama, tilt-shift miniature, Game Boy, PICO-8, halftone, CRT, braille or ASCII renders, retro animated backgrounds.

## Start in three minutes

1. Copy a template from `templates/` next to `engine/` (or keep the `../engine/…` paths):

   | Template | For |
   |---|---|
   | `diorama-3d.html` | a living 3D scale model (terrain, water, houses, people) |
   | `scene-2d.html` | a pixel-art scene drawn frame by frame (CPU framebuffer) |
   | `page-background.html` | a fixed animated background behind an HTML page (headings in the pixel font) |
   | `banner.html` | an animated strip inside a container |

2. Write the sentence of the place: place, period, scale, season, time of day, mood. It guides everything else.
3. Pick the palette (`references/palettes.md`) and, for a diorama, the composition archetype (`references/diorama.md`).
4. Build in `build(k)` (3D) or `setup(g, k)` (2D), animate in `update(k, t)` or `draw(g, t, k)`.
5. Check: `node scripts/preview.mjs my-page.html` (poster, contact sheet and motion, no browser), then `node scripts/capture.mjs my-page.html` in a real browser.

```html
<script src="../engine/vendor/three.min.js"></script>
<script src="../engine/dither.js"></script>
<script src="../engine/scene-kit.js"></script>
<script>
const K = Dither.kit;
Dither.diorama({
  title: 'My diorama', palette: 'spring', period: 20,
  camera: { fov: 24, distance: 60, pitch: 38, yaw: 30, sweep: 7, target: [0, 2, 0] },
  tilt: { focus: 0.45, band: 0.16, falloff: 0.25, blur: 8 },
  build(k) {
    const H = (x, z) => 6 * K.bump(x, z, 0, 0, 22, 1.2);
    k.add(K.terrain({ size: [60, 60], seg: [80, 80], height: H }));
    const walker = K.figure({ h: 1.6, body: '#c0392b' });
    walker.group.rotation.order = 'YXZ';
    k.add(walker.group);
    k.state = { H, walker, ring: K.path([[8, 0], [0, 8], [-8, 0], [0, -8]], true) };
  },
  update(k, t) {
    const s = k.state, u = k.L.saw(t, 1);         // one lap per period: a perfect loop
    K.follow(s.walker.group, s.ring, u, s.H);     // on the ground, facing its path
    s.walker.pose(u * 24, 1);                     // 24 steps per lap: no sliding feet
  },
});
</script>
```

## Rules that make the quality

1. **Everything is a function of `t`**, and periodic: whole cycles (`k.L.sin(t, 3)`), closed paths or back-and-forth, no accumulated state, no `Math.random()` in the animation (`k.rng()` in `build`/`setup`). The loop replays without a seam and the capture can jump in time.
2. **Colours come from the palette** (or sit between two neighbouring shades of one ramp); a rare accent colour leads the eye. Keep the hemisphere light almost neutral, and the fog in the hue family of what it covers.
3. **One sharp subject**: `tilt.focus` on it, blur at the top and bottom, the subject across 20 to 40 % of the width, scenery that runs off the frame.
4. **At least four small signs of life of different kinds** (element, plant, animal, person, machine, light), each at its own pace, and readable (6 to 10 pixels, a colour that stands out).
5. **Gentle motion**: `ease.inOutSine`, pauses, varying speeds, steps counted from the distance, heading that follows the path.
6. **Bayer or blue noise for animation**, Floyd–Steinberg and Atkinson for stills (their pattern crawls from one frame to the next).
7. **Text in the pixel font** (`Dither.pixelText()` or `g.text()`), never a thin font over pixel art; nothing external (no CDN, no web font).
8. **Accessibility is handled by the engine**: `prefers-reduced-motion` freezes the image at the `still` instant with a play button; the text stays readable by screen readers.

## Site backgrounds

For a background behind text (hero, section, home page), start from examples 56 to 67 and `references/backgrounds.md`. In short: `backdrop: true` (whole page) or `container` + `ui: false` (one section), a slow 20 to 40 s loop, `pixelSize` 3–4, `fps: 30`, `intensity` (or `?intensity=`) to lower the contrast, `k.scroll` and `k.pointer` to react, simulations computed once in `setup` and then animated by a phase.

## The engine in brief

- `engine/dither.js` (global `Dither`): `Dither.diorama(spec)` for 3D, `Dither.pixels(spec)` for 2D. Render modes switchable while running: DITHER, HALFTONE (CMYK on cream), CRT, BRAILLE, BLOCKS (half blocks), ASCII; algorithms Bayer 8/4/2, blue noise, Floyd–Steinberg, Atkinson; 37 palettes; tilt-shift; render bar, keys `1`–`6`, `A`, `P`, `Space`.
- `engine/scene-kit.js` (`Dither.kit`): terrain, animated water with foam, trees, houses, temples, boats, articulated people and quadrupeds, birds, fish, fire, smoke, particles (rain, snow, fireflies, petals…), clouds, paths, `bake` to merge the scenery.
- `engine/vendor/three.min.js`: Three.js r180 (MIT), local.

Details: `references/api.md`.

## References

| File | Contents |
|---|---|
| `references/api.md` | every option, the `k` context, the 2D raster, the kit, the test hooks |
| `references/diorama.md` | composing a diorama: scale-model camera, archetypes, light, signs of life, scale |
| `references/loops.md` | perfect loops and gentle motion |
| `references/algorithms.md` | Bayer, blue noise, error diffusion, halftone, CRT, braille, ASCII: when and how |
| `references/palettes.md` | the 37 palettes, what they suit, making your own |
| `references/performance.md` | mobile budget, dither pixel size, `bake`, frame rate |
| `references/accessibility.md` | reduced motion, accessible text, contrast, photosensitivity |
| `references/backgrounds.md` | procedural site backgrounds: placement, intensity, scroll, pointer, simulations animated as a pure function of time |
| `references/pitfalls.md` | common symptoms and fixes |

## Examples

`examples/`: 67 standalone pages, including 32 dioramas that all differ (place, period, scale, season, mood, composition), 23 scenes of weather, water, fire, characters, interface, type, generative art, Game Boy, halftone, CRT, braille, ASCII and interaction, and 12 abstract site backgrounds (56 to 67, one of them a real page with a heading, text and buttons in front of its background). `index.html` shows them as a gallery; `CATALOG.md` describes them. Starting from the closest example is often the fastest route.

## Check

```sh
node scripts/preview.mjs examples/xx.html --gif           # poster, GIF, motion measure (no browser)
node scripts/preview.mjs examples/xx.html --modes all     # sheet of the six render modes (DITHER, HALFTONE, CRT…)
node scripts/preview.mjs examples/xx.html --times 1,4.5,9  # sheet of chosen instants: read through the sequence
node scripts/preview.mjs examples/xx.html --points "0,5,0" --at 6   # where a point lands on screen
node --test tests/                                         # engine, examples, simulated browser path
node scripts/capture.mjs examples/xx.html --gif            # real browser: console errors, real time, motion, images
node scripts/check-shaders.mjs                             # compiles the shaders (macOS or glslangValidator)
```

The browserless preview renders 2D exactly and approximates 3D with a software renderer (same scenes, Lambert, shadows, fog, additive blending); HALFTONE, CRT, BRAILLE, BLOCKS and ASCII are emulated. It does not compile the WebGL shaders and does not see the console: the capture in a real browser (`scripts/capture.mjs`) remains the reference before shipping.
