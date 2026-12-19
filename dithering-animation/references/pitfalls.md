# Pitfalls and fixes

| Symptom | Cause | Fix |
|---|---|---|
| Muddy grey, blue + ochre dither | a desaturated colour (fog, blend, coloured shadow) missing from the palette: the dither mixes two complementaries | the engine refuses opposite-hue pairs (hue guard); pick fog and blends in the same hue family; add a grey to the palette if the scene needs one |
| Ochre roof speckled with green dots, blue and ochre marble | hemisphere light or fog too blue: blue light on a warm material gives an olive or a grey the palette doesn't have | near-neutral hemisphere (`#dce6ec`, the default); fog far enough not to touch the subject; warm shadows with a brown hemisphere ground |
| Hard steps in a gradient (sea, sky) | a gradient between two distant palette colours, or a water plane that is too short | the engine blends the dither between neighbouring shades of one hue: take the gradient colours from one ramp of the palette |
| Band of a foreign colour at the top of the image | fog towards an off-palette colour, or the edge of a water plane in view | fog = a palette colour close to the sky or the water; water large enough, with a flat plane underneath |
| Dither "crawling" in animation | error diffusion (Floyd, Atkinson): each frame redistributes the error differently | Bayer or blue noise for animation; Floyd/Atkinson for stills |
| "Shower door" effect (the pattern stays put while the image scrolls) | a screen-space dither over a scroll | scroll by whole pixels and shift the grid (`k.ditherOffsetX/Y`), or accept it: it is how period games looked |
| Frozen image | `update` depends on state or a variable unrelated to `t` | compute everything from `t` |
| Jump at the seam | non-whole frequency, `Math.random()` in `update`, open route | whole cycles, `k.rng` in `build`, back-and-forth |
| Stiff animation | linear interpolation, everything on the same beat | `ease.inOutSine`, pauses, coprime rhythms |
| Blurred subject | `tilt.focus` in the wrong place | project the subject, set `focus` to its height on screen |
| Invisible signs of life | too small, or the colour of the background | 6–10 px minimum, a contrasting colour (white on grass, red on stone) |
| Dull render | light too weak or a dark palette | sun 2.4–3, hemisphere 1.2–1.6 (physical lights in Three r180); `grade.exposure` |
| Crushed whites | flames and lamps far above 1 | the engine compresses gently above 0.8; keep `glow(c, k)` with k ≤ 2.5 |
| Blurry pixels on screen | non-whole scaling or smoothing | the engine aligns the size to device pixels and forces `image-rendering: pixelated`; don't resize the canvas in CSS |
| Thin text over pixel art | a thin system font | `Dither.pixelText()` or a bold monospace font |
| Heavy page on phones | too many vertices, wide shadows, needless 60 fps | `bake`, `fps: 30` for a background, `pixelSize` 3–4, `maxDpr` |
| Several WebGL scenes on one page | browsers limit the number of contexts | one live scene at a time (gallery: pre-rendered previews, scene opened on click) |
| External resource | CDN, web font | everything is local: `engine/vendor/three.min.js`, built-in bitmap font |
| Dull grey water, glass, mist or aurora | a lit material (Lambert) on a surface that should glow: shadow and angle put it out | an unlit material (`K.glow`, `MeshBasicMaterial`, vertex colours); the light is painted in, not computed |
| Glowing curtains hiding each other (aurora, halos, rays) | normal blending: each veil covers the one before | `blending: THREE.AdditiveBlending`, `depthWrite: false`, `fog: false`; the CPU preview adds them too |
| Character impossible to find on the sheet | a dark figure in front of dark foliage, or green on grass | clothing that stands out (violet, yellow, terracotta, white); put it on a light background (path, water, paving) |
| Flat patches of colour (fields, yards, roofs) | 0.1-thick boxes with a saturated texture: no volume, no shadow | paint the terrain (vertex colours, rows, noise), add volumes (sheaves, hedges, low walls), roofs in a colour that stands out from the ground |
| Scene dark and unreadable as a thumbnail | only the flames give light, hemisphere too weak | hemisphere ≥ 1, point lights near the subjects, windows and lanterns as `K.glow`; aim for the 480 × 270 thumbnail |
| Visible switch at the seam | an element appearing or disappearing at t = 0 | switches away from phase 0; recycled objects at scale 0 at both ends; offset blinking (`k.L.saw(t, n, 0.25)`) |
| "No errors" in the preview, an error in the page | the CPU preview doesn't compile shaders and has no console | `node scripts/check-shaders.mjs`, then `node scripts/capture.mjs page.html` in a real browser |
