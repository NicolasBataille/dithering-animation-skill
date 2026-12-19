# Changelog

## Unreleased

- The gallery cards play the scene itself, live: the example page runs in an inert frame over the card's still poster while the card is on screen, at most four at a time (two on narrow screens), unloaded off screen and while the viewer is open; reduced motion, or a scene that cannot start, keeps the poster. The precomputed WebP loops (2 to 6 frames per second, 22 MB) are gone: the site drops from 25 MB to 3 MB. `tools/gallery-loops.mjs` becomes `tools/gallery-posters.mjs`.
- The README hero is a lossless animated WebP at 60 frames per second (`assets/hero.webp`, 1.5 MB) instead of the 50 fps GIF (3.4 MB). The GIF had every frame distinct and its time continuous, but 50 fps cannot pace evenly on a screen: on 60 Hz one frame in five stayed twice as long, on 120 Hz (recent iPhones) 40 % of frames did. WebP delays of 16, 17, 17 ms land on every refresh of a 60 or 120 Hz screen.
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
