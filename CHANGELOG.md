# Changelog

## Unreleased

- Every example file now has an English name, still led by its number: `68-feu-artifice-ville` becomes `68-city-fireworks`, `01-sanctuaire-egeen` becomes `01-aegean-sanctuary`, and so on for 62 of the 70 (the others were already neutral: `03-kowloon-2089`, `29-bayou`, `46-plasma`, `49-gb-village`, `51-arcade-crt`, `60-truchet`, `61-reaction-diffusion`, `63-moire`). Pages, gallery posters and README loops are moved unchanged; catalog ids, `CATALOG.md`, the README, references, tests and tools follow. Old site addresses stay valid: `docs/examples/` keeps a small redirect page at each one (meta refresh to the new page, query and fragment kept), which `tools/build-site.mjs` preserves and checks.
- README credits: @leo.code.art inspired the city fireworks (68) and the ASCII swell (69).

- Glyph output (`engine/glyphs.js`, `Dither.glyphs`): brightness to characters of a ramp (five presets or your own), stamped in the pixel font into a 2D scene before dithering. Colour per cell or one ink, snapped to the palette so the strokes stay flat; modes `over`, `ink` and `add`; `put()` for given characters; a per-cell mask to mix glyphs and dithering by zone or to dissolve one into the other. `references/glyphs.md` explains both uses and the rule that only one of the two carries the motion.
- Light and motion in `dither.js`: `Raster.halo()` (a core that may pass 1 inside a soft halo) and `Raster.expose()` (soft shoulder, overlapping lights burn to white); `ease.outQuad`, `outQuart`, `outQuint`, `outExpo`, `outCirc`, `ease.brake(k)`; `Dither.motion.flight()` and `drag()` for stars and sparks slowed by air.
- Two palettes: `champagne` (night blues and champagne golds) and `tide` (one cyan ramp).
- Three examples: 68 fireworks over a river city (dithered stars and halos, city and trails in glyphs), 69 an ASCII swell seen from the side, 70 a dithered lake that comes apart into characters and back. Each draws and dithers a frame in 4 to 5 ms for a 1440 × 810 window and 6 to 8.5 ms for 1920 × 1080; a test holds them under 8.3 ms at the first size.
- The gallery cards play the scene itself, live: the example page runs in an inert frame over the card's still poster while the card is on screen, at most four at a time (two on narrow screens), unloaded off screen and while the viewer is open; reduced motion, or a scene that cannot start, keeps the poster. The precomputed WebP loops (2 to 6 frames per second, 22 MB) are gone: the site drops from 25 MB to 3 MB. `tools/gallery-loops.mjs` becomes `tools/gallery-posters.mjs`.
- The README hero is a lossless animated WebP at 30 frames per second (`assets/hero.webp`, about 1.2 MB) instead of the 50 fps GIF (3.4 MB). The GIF's frames were all distinct and its scene time continuous, but 50 fps cannot pace evenly on a screen: computed against the refresh, one frame in five stays twice as long at 60 Hz and 40 % of frames do at 120 Hz. WebP delays of 33, 33, 34 ms land on every other refresh at 60 Hz and every fourth at 120 Hz.
- `tools/motion-stats.mjs` measures how smoothly an animated GIF or WebP really plays (distinct and held frames, per-tile holds, motion per frame, dither flicker).

## 1.1.0 · 2026-12-19

- The skill is now in English: SKILL.md, references, catalog, example titles, comments and on-screen text, engine and tool messages, gallery.
- Palette names are English (`spring`, `snow`, `embers`, `mist`…). The former names are still accepted, as is `?intensite=` next to the new `?intensity=`.
- The gallery previews are animated: each card plays its scene's whole loop as an animated WebP while it is on screen, and stays on a still frame with reduced motion. `tools/gallery-loops.mjs` makes them.
- The README's top image is an animated loop of the Aegean sanctuary (`assets/hero.gif`, made by `tools/readme-media.mjs`).
- The README hero plays at 50 frames per second, the smoothest rate a GIF plays evenly, instead of 6: the whole 24 s loop, 1200 frames, with no jump where it loops.

## 1.0.0 · 2026-12-18

First public release.

- Engine (`dither.js`): six render modes (DITHER, HALFTONE, CRT, BRAILLE, half blocks, ASCII), seven dither algorithms (Bayer 8/4/2, blue noise, Floyd–Steinberg, Atkinson, none), 37 palettes, tilt-shift, a 5×7 pixel font, reduced-motion handling.
- Scene kit (`scene-kit.js`) for 3D dioramas on Three.js r180: terrain, water, vegetation, buildings, boats, articulated figures and animals, fire, smoke, particles, paths.
- 67 examples: 32 dioramas, 23 scenes, 12 site backgrounds. Gallery and catalog.
- Four templates: 3D diorama, 2D scene, page background, banner.
- Tools with no dependencies: software preview and GIF export, shader check, docs generator, browser capture through Playwright. 511 tests.
- Demo site in `docs/`, served by GitHub Pages. Repository tools: site build and sync check, link check, README media.
