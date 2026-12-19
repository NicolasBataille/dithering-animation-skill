# Composing a living diorama

A good diorama reads like a scale model on a table: a sharp subject in the middle, blurred edges, clean colours, and small signs of life moving gently everywhere.

## 1. The place in one sentence

Write it first: place, period, scale, season, time of day, mood. "A Breton fishing harbour, 1950s, spring dawn, calm fog." Every later choice (palette, light, signs of life) should serve that sentence. No two dioramas in one collection share the same sentence.

## 2. Scale-model camera

- Long-lens perspective (`fov` 20–28) seen from above (`pitch` 34–45°): the eye of a visitor leaning over the model. Orthographic (`type: 'ortho'`, `height`) for an isometric game view.
- A `sweep` of 5 to 9°: the camera breathes, which is enough to make the image feel alive. Beyond 12°, the viewer gets seasick.
- Frame by checking projections: a world point projected with `Vector3.project(camera)` should land between 0.1 and 0.9 of the screen. Main subject towards the upper third or the centre, foreground at the bottom.
- Always leave some off-screen world: the terrain runs past the frame, the sea carries on beyond it (a flat plane in the deep-water colour, lower than the wave troughs).
- Check without a browser: `node scripts/preview.mjs example.html --points "x,y,z;x,y,z" --at 6` gives the screen position (0..1) of each point at 6 s.

### Composition archetypes

In a collection, variety comes first from the silhouette and the layout, before the place or the palette. Pick one archetype per diorama and don't use the same one more than two or three times.

| Archetype | Staging | Suggested camera |
|---|---|---|
| island | a mound surrounded by water, subject on top | pitch 38–42, fov 24 |
| floating island | a hanging rock seen from below, sky all around, clouds underneath | pitch 18–28, `sky` |
| plinth | a model on a plinth with cut edges (a layered slice of ground), plain background | pitch 30–38, dark background |
| overhead | a near-vertical view: patterns of roofs, ice or fields; short shadows | pitch 65–80 |
| low angle | a low camera, the subject rising into the sky | pitch 8–15, high `target`, `sky` |
| horizon | a gradient sky over the top third, silhouettes on the horizon | pitch 12–22, `sky` |
| grazing | level with the water or the ground, depth comes from the fog | pitch 15–25, `fog` |
| street | perspective along a street or canal, facades on both sides | `yaw` along the street, pitch 25–35 |
| tower | a vertical subject: the eye drops down its height, the ground far below | pitch 50–70, fov 28–34 |
| cutaway | a building or mountain cut clean, the inside lit by point lights | pitch 15–30, facing the cut |
| underwater | no ground for reference, a rippling surface above, light shafts | fog `density`, pitch 10–25 |
| valley | a river or fjord running diagonally into the distance, high ground on both sides | pitch 25–35 |
| diagonal | a linear subject (railway, rampart, quay) across the diagonal of the frame | `yaw` 35–55 |
| bay | a horseshoe bay, the sea coming in from one edge of the frame | pitch 35–45 |
| undergrowth | a camera under the trees, foreground trunks framing the view | pitch 15–25, close trunks |
| carpet | a pattern that fills the whole frame (terraces, plots), no horizon | pitch 45–60 |
| crater | a bowl, hard shadows, black sky | pitch 35–50, no fog |
| cliff | a vertical wall facing the camera, the subject clinging to the rock | pitch 5–20, `yaw` facing the wall |
| summit | a peak rising out of a sea of clouds | pitch 25–35, low clouds |
| iso | an orthographic camera, isometric game view | `type: 'ortho'`, `height` |

## 3. Tilt-shift

- `tilt.focus` on the subject (0 = top of the screen). Sharp band `band` 0.13–0.18, transition `falloff` 0.22–0.28, `blur` 7–10 CSS px.
- The blur must reach the top AND the bottom: that is what gives the miniature scale. Without a sharp subject, the effect just looks like a failed picture.

## 4. Light and depth

- A low sun (`dir` y ≈ 0.6–1, x and z ≈ 0.5) for long shadows that lift each object off the ground. Shadows on.
- Hemisphere: cold sky, warm ground. At night: a low hemisphere (0.3–0.6), a faint blue moon-sun, and warm point lights (fires, `lit` windows, lanterns) doing all the work.
- Depth: fog in the colour of the sky or the water, chosen **in the same hue family** as what it covers (otherwise the dither produces muddy greys, see `pitfalls.md`).
- Value contrast: a light subject on a dark background or the reverse. Check the poster in greyscale.

## 5. Colours

- Take the scene's colours **from the palette** (or halfway between two neighbouring palette colours). The light modulates; the dither mixes two neighbours.
- A rare accent colour (red, gold) to lead the eye: posts, lanterns, sails, roofs.
- Vary the ground with noise (`fbm2`) and slope; avoid large flat areas.

## 6. Signs of life (at least four, of different kinds)

| Kind | Examples |
|---|---|
| Elements | waves and foam, rain, snow, drifting fog, clouds, smoke, flames, embers, leaves |
| Plants | swaying trees (`sway`), grass, flowers opening |
| Animals | a grazing goat, a dog, a cat on a roof, gulls, fish, fireflies, butterflies |
| People | pilgrim, fisherman, merchant, children, sentry, smith |
| Machines | windmill, train, paddle wheel, lift, crane, balloon, neon signs |
| Lights | windows coming on, lighthouse, paper lanterns, neon, lightning |

- Each sign of life has its own pace (different whole cycles: 1, 2, 3, 5…), never all in sync.
- Motion is gentle: `ease.inOutSine`, pauses, acceleration. A walker stops, turns round, sets off again. A goat slows down to graze.
- Steps follow the distance covered (`pose(u * stepCount)` with a whole number of steps per lap): no sliding feet.

## 7. Scale and legibility

- At a 2 px dither pixel and a `distance` of 60–90, a person 1.5 units tall is 6–10 pixels: the right size for a detail "to discover". The main subject takes 20–40 % of the width.
- Group details (a market is tight stalls, not isolated items everywhere).
- Recognisable silhouettes: slender cypresses, gable roofs, triangular sails.

## 8. Performance

- `K.bake(group)` for all the static scenery; `tufts` (instanced) for grass and flowers.
- Water: `seg` × `seg` ≤ 30,000 vertices; terrain ≤ 120 × 120.
- Shadows: `light.sun.area` just large enough for the scene.

## 9. Check

1. `node scripts/preview.mjs examples/xx.html`: poster and contact sheet without a browser (approximate 3D render).
2. Look at the poster: sharp subject? clean colours? visible signs of life? consistent off-screen world?
3. `node scripts/capture.mjs examples/xx.html --gif` in a real browser: console errors, animation, frames, GIF.
