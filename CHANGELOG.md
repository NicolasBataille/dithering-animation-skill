# Changelog

## 1.0.0 · 2026-12-18

First public release.

- Engine (`dither.js`): six render modes (DITHER, HALFTONE, CRT, BRAILLE, half blocks, ASCII), seven dither algorithms (Bayer 8/4/2, blue noise, Floyd–Steinberg, Atkinson, none), 37 palettes, tilt-shift, a 5×7 pixel font, reduced-motion handling.
- Scene kit (`scene-kit.js`) for 3D dioramas on Three.js r180: terrain, water, vegetation, buildings, boats, articulated figures and animals, fire, smoke, particles, paths.
- 67 examples: 32 dioramas, 23 scenes, 12 site backgrounds. Gallery and catalog.
- Four templates: 3D diorama, 2D scene, page background, banner.
- Tools with no dependencies: software preview and GIF export, shader check, docs generator, browser capture through Playwright. 511 tests.
- Demo site in `docs/`, served by GitHub Pages. Repository tools: site build and sync check, link check, README media.
