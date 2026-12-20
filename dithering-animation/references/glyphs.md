# Glyphs, and mixing them with dithering

`engine/glyphs.js` (load it after `dither.js`) turns brightness into characters. It works inside a 2D scene (`Dither.pixels`): you fill a small image with one pixel per character cell, and the layer stamps the characters of a ramp into the scene raster in the 5×7 pixel font, before dithering. The output is a raster like any other, so it plays at 60 fps, loops, previews without a browser and passes the same tests as the other examples.

This is not the ASCII render mode (key `6`). That mode turns the whole finished image into text on the GPU. The glyph layer is part of the scene: you decide which cells become characters, which stay dithered, and when.

Examples: `68-feu-artifice-ville` (mixing by zone), `69-vagues-ascii` (glyphs only), `70-tramage-ascii` (transition).

## The layer

```js
setup(g, k) {
  k.state.text = Dither.glyphs.layer({ ramp: 'waves', palette: 'tide', mode: 'over', bg: '#000203' });
},
draw(g, t, k) {
  const L = k.state.text.fit(g);       // whole cells, centred; cheap when the size has not changed
  L.clear();                           // black field: no character anywhere
  L.field.circle(L.cols / 2, L.rows / 2, 8, '#62e8e0');   // draw at cell resolution, with the Raster API
  L.stamp(g);                          // characters into the scene raster
}
```

| Option | Purpose | Default |
|---|---|---|
| `ramp` | preset name or the characters themselves, from empty to dense | `'classic'` |
| `mode` | `'over'`: cell background and ink, hides what is under the cell; `'ink'`: ink only, the dithered image shows between the strokes; `'add'`: ink added as light (then `g.expose()`) | `'over'` |
| `palette` | ink and background are snapped to its nearest colour, so they stay flat once dithered | none |
| `color` | `'cell'` (the field's colour) or one colour for a monochrome output | `'cell'` |
| `bg` | background of a stamped cell in `over` mode: a colour, `'cell'` (the field's colour × `bgGain`) or `null` | `null` |
| `gain` | ink brightness multiplier | 1 |
| `measure` | `'luma'` (perceived brightness) or `'max'` (brightest channel: a saturated hue still reaches the densest glyph) | `'luma'` |
| `curve` | exponent on the brightness before the ramp (above 1: lighter characters) | 1 |
| `dither` | ordered dither between neighbouring steps of the ramp (no bands on gradients) | `false` |
| `scale` | font pixel size in raster pixels (cell = 6 × 8 × scale) | 1 |

Methods: `fit(g)`, `clear(c)`, `sample(raster)` (average a raster over each cell), `put(cx, cy, ch, colour)` (a given character, whatever the brightness: a cable `/`, a fuse `!`), `fillMask(fn(cx, cy, u, v))`, `stamp(g)` (returns the number of cells stamped), `charAt(cx, cy)`. Properties: `cols`, `rows`, `cellW`, `cellH`, `x0`, `y0` (top-left of the grid in raster pixels), `field` (a `Raster` of `cols × rows`), `mask` (`Float32Array`, one value per cell).

Preset ramps (`Dither.glyphs.RAMPS`), each step with at least as much ink as the one before:

| Name | Characters | For |
|---|---|---|
| `classic` | ` .-:+=*%@#` | general images, a dithered scene seen as text |
| `waves` | ` .~:+xo8@` | water, cloud, anything soft and round |
| `sparks` | ` .:+*#` | trails, sparks, stars |
| `dots` | ` .·:o%@` | quiet backgrounds |
| `blocks` | ` .:░▒▓█` | shade blocks, closer to dithering |

A custom ramp is any string of characters the font has; an unknown character throws.

## Size and speed

- Glyphs need a fine raster: `pixelSize: 2` (a character is 12 × 16 CSS px) or `1`. At 3 and above they get coarse.
- Let the grid follow the window (no fixed `size`): a large fixed image shown in a small gallery card is scaled down and the characters turn to mush.
- One cell costs one pixel of the field: 120 × 50 cells is 6 000 pixels to compute, which leaves room for real work per cell (a ray march per column in example 69). The dithering of the full raster is the main cost. A whole frame of each of the three examples takes 4 to 5 ms for a 1440 × 810 window (a 720 × 405 raster) and 6 to 8.5 ms for 1920 × 1080, in Node; `tests/glyphs.test.mjs` measures them at the first size and fails above 8.3 ms, half of a 60 fps frame. Beyond that, on a slow machine, cap the frame rate with `fps: 30`.

## Mixing glyphs and dithering

Two uses, depending on the style.

**By zone.** The mask decides, cell by cell, which part is text. Calm setting in one, subject or light in the other:

- dithered setting, glyph subject: a dithered landscape with a character in text, a dithered sky with text clouds;
- glyph setting, dithered light: example 68, where the city and the bridge are small dark characters and the bursts are dithered stars with halos. The trails are glyphs too, but they only follow the stars.

**In transition.** `sample(g)` reads the dithered scene into the field, and a mask that moves across the frame decomposes it into characters, then recomposes it (example 70). A mask value between 0 and 1 dissolves cell by cell in an ordered pattern, so a soft front gives a clean grain rather than noise. Brighten the field on the front itself so the eye sees the line move.

**The rule.** Only one of the two carries the motion, and both share the palette. If the dithered part and the text part both move, with their own colours, the eye has two textures to read at once and the image turns to mush. Choose which one moves; the other holds still or follows it (trails behind stars, a front that changes what is already there). Give the glyph layer the scene palette: its ink is snapped to it, so a character and the dither next to it are the same colours.

## Light, halos and braking

For scenes of light (fireworks, sparks, neon), from `dither.js`:

- `g.blend('add').halo(x, y, core, radius, colour, k)`: a bright core that may go past 1 inside a soft halo. Lights add up where they overlap.
- `g.expose({ knee, spill })`: soft shoulder after the additive pass. Values under `knee` (0.8) stay as they are; brighter ones roll off towards 1 and spill into the other channels, so two overlapping lights burn to white instead of clipping to a flat orange.
- `Dither.ease.outQuad`, `outQuart`, `outQuint`, `outExpo`, `outCirc`, and `Dither.ease.brake(k)` (the path of a body slowed by air, rescaled to end at 1): for anything thrown that slows down. A fuse that climbs and slows near the top is `outQuad`; a burst that opens fast and brakes is `brake(4)` to `brake(9)`.
- `Dither.motion.flight(t, vx, vy, drag, gravity)` → `[dx, dy]`: a star of a burst as a pure function of its age. It opens fast, brakes, then falls at the terminal speed `gravity / drag`. `Dither.motion.drag(t, k)`: distance at unit speed.

Write a burst as a cue, not as a linear spread: the fuse climbs and slows, a flash (`halo` with `exp(-age * 8)`), the stars open and brake, gravity takes over, the colour goes from white to the hue, the stars twinkle at the end; on some shells a few stars burst again, one after another. Place each cue on the loop and take its age as `(t - launch)` modulo the period: the loop closes by itself.

## Pitfalls

- **Glyphs on black fail the legibility check** (one colour over 85 % of the image): even `@` inks only about a third of its cell. Put a faint dithered gradient under an `ink` layer, or use `bg: 'cell'`.
- **No trail buffer.** A trail is the same star drawn at earlier ages, never last frame faded: the animation must stay a function of `t`.
- **Ink between two palette colours gets stippled** by the dithering and the character breaks up. Keep `palette` on the layer (the default snaps the ink in `over` and `ink` modes).
- **The ASCII render mode** (key `6`) still applies on top of everything; it is a separate effect.
