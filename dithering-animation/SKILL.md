---
name: dithering-animation
description: Makes seamless looping dithered animations as standalone HTML pages with no dependencies (canvas, WebGL shaders, Three.js). Covers tilt-shift 3D dioramas that look like a scale model (village, harbour, island, temple, forest), 2D pixel-art scenes, animated website backgrounds and hero banners, and generative art (flow fields, metaballs, Truchet tiles, reaction-diffusion, cellular automata, attractors, mesh gradients). Renders Bayer and blue-noise ordered dithering, Floyd-Steinberg, Atkinson, 1-bit, Game Boy, PICO-8, CGA, halftone, CRT scanlines, braille and ASCII art, and glyph or text-mode scenes that mix dithering and ASCII. Use it whenever someone asks for dithering, a dithered, retro or lo-fi look, animated pixel art, an 8-bit or 16-bit scene, ASCII or glyph animation, a CRT effect, a miniature or diorama, or an animated or generative background for a website.
---

# Dithered animation

Make a polished dithered animation quickly: a living tilt-shift 3D diorama (like a scale model), a 2D pixel-art scene, a page background or a banner. Everything fits in standalone HTML pages that loop without a seam, work from `file://` and call nothing external.

Use for: dithering, Bayer, animated pixel art, diorama, tilt-shift miniature, Game Boy, PICO-8, halftone, CRT, braille or ASCII renders, glyph scenes, dithering and ASCII mixed, retro animated backgrounds.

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

## Glyphs, and mixing them with dithering

`engine/glyphs.js` (after `dither.js`) adds a glyph output to 2D scenes: draw a small image with one pixel per character cell, and `Dither.glyphs.layer({ ramp, palette, mode })` stamps the characters of a ramp into the raster, before dithering. Start from example 69 (glyphs only), 68 (mixed by zone) or 70 (transition), and read `references/glyphs.md`.

- **Two uses.** By zone: a per-cell mask puts the calm setting in one output and the subject or the light in the other (a dithered sky with text clouds; a city in dark glyphs under dithered fireworks). In transition: `sample(g)` reads the dithered scene into cells and a moving mask turns it into text, then back.
- **The rule: only one of the two carries the motion, and both share the palette.** The other holds still or only follows it (trails behind dithered stars, a front changing what is already there). Two moving textures in two colour sets read as mush.
- **Fine raster**: `pixelSize: 2` (or 1), a grid that follows the window, never a large fixed `size`.
- **Light**: `g.blend('add').halo(...)` then `g.expose()`, so overlapping light burns to white. **Bursts and sparks**: `Dither.motion.flight(age, vx, vy, drag, gravity)` and `Dither.ease.brake(k)`: they open fast and brake, they are not spread linearly. A trail is the same particle at earlier ages, never a fading buffer.

## The engine in brief

- `engine/dither.js` (global `Dither`): `Dither.diorama(spec)` for 3D, `Dither.pixels(spec)` for 2D. Render modes switchable while running: DITHER, HALFTONE (CMYK on cream), CRT, BRAILLE, BLOCKS (half blocks), ASCII; algorithms Bayer 8/4/2, blue noise, Floyd–Steinberg, Atkinson; 39 palettes; tilt-shift; render bar, keys `1`–`6`, `A`, `P`, `Space`.
- `engine/glyphs.js` (`Dither.glyphs`): glyph output for 2D scenes, ramps, per-cell masks for zones and transitions.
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
| `references/glyphs.md` | the glyph output, ramps, mixing with dithering by zone or in transition, additive light, braking curves |
| `references/palettes.md` | the 39 palettes, what they suit, making your own |
| `references/performance.md` | mobile budget, dither pixel size, `bake`, frame rate |
| `references/accessibility.md` | reduced motion, accessible text, contrast, photosensitivity |
| `references/backgrounds.md` | procedural site backgrounds: placement, intensity, scroll, pointer, simulations animated as a pure function of time |
| `references/pitfalls.md` | common symptoms and fixes |

## Examples

`examples/`: 70 standalone pages, including 32 dioramas that all differ (place, period, scale, season, mood, composition), 23 scenes of weather, water, fire, characters, interface, type, generative art, Game Boy, halftone, CRT, braille, ASCII and interaction, 12 abstract site backgrounds (56 to 67, one of them a real page with a heading, text and buttons in front of its background) and 3 glyph scenes (68 to 70: fireworks over a city mixing dithering and glyphs, an ASCII swell, a dithered scene turning into text and back). `index.html` shows them as a gallery; `CATALOG.md` describes them. Starting from the closest example is often the fastest route.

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
