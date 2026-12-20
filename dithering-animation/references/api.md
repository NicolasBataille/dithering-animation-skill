# API: dither.js and scene-kit.js

Everything is local: `engine/vendor/three.min.js` (Three.js r180, global `THREE`), `engine/dither.js` (global `Dither`), `engine/glyphs.js` (adds `Dither.glyphs`), `engine/scene-kit.js` (adds `Dither.kit`). Classic scripts, in that order, no modules: the page works from `file://`.

```html
<script src="../engine/vendor/three.min.js"></script>   <!-- optional for a dither-only 2D scene -->
<script src="../engine/dither.js"></script>
<script src="../engine/glyphs.js"></script>             <!-- only for the glyph output (Dither.glyphs) -->
<script src="../engine/scene-kit.js"></script>          <!-- only for 3D dioramas -->
```

## Dither.diorama(spec): 3D scene

| Option | Purpose | Default |
|---|---|---|
| `title` | title in the pixel font, top left | none |
| `palette` | name (see `palettes.md`), array of colours or `{colors, name, label}` | `'mediterranean'` |
| `period` | loop length (s) | 12 |
| `still` | instant shown when motion is reduced | `period * 0.3` |
| `mode` | initial render: `dither`, `halftone`, `crt`, `braille`, `blocks`, `ascii` | `dither` |
| `dither` | algorithm: `bayer8`, `bayer4`, `bayer2`, `blue`, `floyd`, `atkinson`, `none` | `bayer8` |
| `pixelSize` | size of a dither pixel in CSS px | 2 |
| `camera` | `{fov, distance, pitch, yaw, sweep, sweepCycles, push, bob, target, type:'persp'│'ortho', height}`; `false` = free camera (you place it yourself in `update` through `k.camera`) | fov 24, distance 60, pitch 38°, yaw 30°, sweep ±8° |
| `light` | `{sun:{color, intensity, dir, shadow, area, mapSize, bias}│false, hemi:{sky, ground, intensity}│false}` | sun 2.6; hemisphere 1.4 |
| `background` | background colour (otherwise the darkest colour of the palette) | |
| `sky` | gradient dome `{top, horizon, bottom, curve}` (visible if the camera sees the horizon) | |
| `fog` | `{color, near, far}` or `{color, density}` | none |
| `tilt` | scale-model blur `{focus, band, falloff, blur}` (focus 0 = top of the screen, blur in CSS px); `false` to remove it | 0.5 / 0.14 / 0.24 / 9 |
| `grade` | `{exposure, contrast, saturation, strength}` applied before dithering | 1 |
| `penalty` | penalty on distant colour pairs (lower = more dithering) | 0.3 |
| `shadows`, `msaa` | sun shadows, antialiasing | `true` |
| `fps` | frame rate cap | none |
| `speed` | playback speed | 1 |
| `seed` | seed of `k.rng` | 1 |
| `ui` | render bar (DITHER HALFTONE CRT BRAILLE BLOCKS ASCII, ALGO, palette, pause) | `true` |
| `container` | selector or host element (otherwise full screen) | |
| `backdrop` | fixed background behind the page, no interface; the pointer is tracked over the whole window | `false` |
| `pointer` | `'window'`: track the pointer over the whole window even when content covers the scene | on the scene |
| `build(k)` | builds the scene once | |
| `update(k, t, phase)` | animates: a **pure** function of `t` (0 ≤ t < period) | |

The engine places the camera (looped sweep), renders the scene, applies the tilt-shift and then the chosen render.

### The `k` context (build and update)

`THREE`, `scene`, `camera`, `sun`, `hemi`, `renderer` (browser only), `palette` (object), `pal(i)` (hex colour number i), `period`, `L` (loops, see below), `rng()`/`random()` (fixed seed), `noise2(x,y,seed)`, `fbm2(x,y,octaves,seed)`, `loopNoise(phase,seed,radius)`, `ease.{linear,inOutSine,inOutCubic,outCubic,inCubic,outBack,smoother,outQuad,outQuart,outQuint,outExpo,outCirc,brake(k)}`, `motion.{drag,flight}`, `clamp`, `lerp`, `smoothstep(a,b,x)`, `fract`, `TAU`, `kit`, `pointer {x, y, active, down, clicks}` (0..1 in the image), `scroll {y, p}`, `aspect`, `add(...objects)`, `state` (free object to pass references from `build` to `update`), `t`, `phase`, `cameraHook(camera, t)` (optional, called after the automatic camera).

## Dither.pixels(spec): 2D scene (CPU framebuffer)

Same general options (`title`, `palette`, `period`, `still`, `mode`, `dither`, `ui`, `container`, `backdrop`, `pointer`, `fps`, `seed`, `grade`), plus:

| Option | Purpose | Default |
|---|---|---|
| `size` | `[w, h]` fixed size in logical pixels (scaled up by a whole factor, letterboxed) | follows the window |
| `pixelSize` | without `size`: size of one pixel in CSS px | 3 |
| `setup(g, k)` | once (star positions, sprites…) | |
| `draw(g, t, k)` | redraws the **whole** image for instant `t` | |
| `intensity` | 0..1: pulls the image towards the darkest colour of the palette before dithering (contrast of a background); `?intensity=` in the URL overrides it; `app.setIntensity(v)` live | 1 |

`k`: `w`, `h`, `period`, `L`, `palette`, `pal(i)`, `rng`, `noise2`, `fbm2`, `loopNoise`, `ease`, `motion`, `clamp`, `lerp`, `smoothstep`, `fract`, `TAU`, `font`, `sprite`, `mix(a,b,t)`, `hex(rgb)`, `pointer`, `scroll {y, p}` (page scroll in px, and from 0 at the top to 1 at the bottom), `state`, `t`, `phase`, `ditherOffsetX/Y` (shift the dither grid with a scroll to avoid the "shower door" effect).

`Dither.pixels(spec)` and `Dither.diorama(spec)` return `{ app }` (filled once the page is ready): `app.setIntensity(v)`, `app.setMode(m)`, `app.setPalette(p)`, `app.pause()`, `app.play()`.

### Raster `g` (colours: `'#rrggbb'`, number `0xrrggbb`, `[r,g,b]` 0..1)

`clear(c)`, `px(x,y,c,a)`, `get(x,y)` → `[r,g,b]`, `rect(x,y,w,h,c,a)`, `hline(x0,x1,y,c,a)`, `vgrad([[0,c],[0.5,c],[1,c]], y0, y1, x0, x1)`, `ellipse(cx,cy,rx,ry,c,a)`, `circle(cx,cy,r,c,a)`, `ring(cx,cy,r,width,c,a)`, `glow(cx,cy,r,c,k)` (additive halo), `halo(cx,cy,core,r,c,k)` (light with a core that may pass 1, for `blend('add')`), `expose({knee,spill})` (soft shoulder after added light: overlaps burn to white), `line(x0,y0,x1,y1,c,a,width)`, `poly([x0,y0,x1,y1,…],c,a)`, `tri(…)`, `text(str,x,y,c,{scale,align:'left'│'center'│'right',shadow,outline,alpha})` (returns the width), `sprite(spr,x,y,{scale,flipX,alpha,tint,tintAmount})`, `blend('normal'│'add'│'multiply'│'screen')`. Every drawing method can be chained.

### Glyph output: `Dither.glyphs` (engine/glyphs.js)

`Dither.glyphs.layer({ramp, mode:'over'│'ink'│'add', palette, color, bg, bgGain, gain, measure:'luma'│'max', curve, dither, scale})` → a grid of character cells over the raster: `fit(g)`, `clear(c)`, `field` (Raster, one pixel per cell), `sample(raster)`, `put(cx,cy,ch,c)`, `mask` + `fillMask(fn)`, `stamp(g)`, `charAt(cx,cy)`, `cols`, `rows`, `x0`, `y0`, `cellW`, `cellH`. `Dither.glyphs.RAMPS`, `ramp(chars)`, `cellThreshold(cx,cy)`. See `glyphs.md`.

### Braking curves and flight

`Dither.ease.brake(k)(u)`: path slowed by air drag, 0 → 1. `Dither.motion.flight(t, vx, vy, drag, gravity)` → `[dx, dy]` (y down): opens fast, brakes, falls at `gravity / drag`. `Dither.motion.drag(t, k)`: distance at unit speed.

### Sprites and font

- `Dither.sprite(['..ab..', '.abba.'], {a:'#hex', b:'#hex'})`: one letter per colour, `.` or space = transparent.
- `Dither.font`: 5×7 bitmap font (capitals, digits, punctuation, accented Latin capitals, `♥ ★ ▶ ◀ ▲ ▼ ■ █ ❚ « » € × ° ·`). `font.measure(str, scale)`, `font.draw(str, x, y, scale, plot)`, `font.canvas(str, {scale, color, shadow, pad})`.
- `Dither.pixelText(selector, {scale, color, shadow})`: replaces HTML text with the pixel font (attributes `data-scale`, `data-color`, `data-shadow`, `data-pixel`); the text is kept for screen readers.

## Loops: `k.L` (also `Dither.makeLoop(period)`)

`L.sin(t, cycles, offset)`, `L.cos`, `L.saw` (0→1), `L.tri` (0→1→0), `L.wave` (0→1→0 as a cosine), `L.pingpong` (eased back-and-forth), `L.noise(t, seed, cycles)` (looping noise), `L.phase(t)`. With **whole** `cycles`, everything comes back exactly at t = period. See `loops.md`.

## 3D kit: `Dither.kit` (suggested alias `const K = Dither.kit`)

Objects face **+x**; the base is at y = 0 (`center: true` to centre). Common placement options: `x, y, z` or `pos`, `rx, ry, rz`, `s` (scale), `cast`, `receive`.

| Function | Purpose |
|---|---|
| `mat(color, {flat, vertexColors, emissive, emissiveIntensity, side, opacity, map, unique})` | flat-shaded Lambert, cached |
| `glow(color, k, {opacity})` | unlit glowing material (k > 1: brighter than white) |
| `box(w,h,d,c,o)`, `cyl(rTop,rBot,h,c,o)`, `cone(r,h,c,o)`, `sphere(r,c,o)`, `blob(r,c,{jitter,squash,detail,seed})`, `prism(w,h,d,c,o)` | primitives |
| `group(...objects)`, `place(obj,o)`, `mesh(geo,mat,o)`, `shadows(obj,cast,receive)` | assembly |
| `bake(group)` | merges static meshes by material (keep animated objects out of the group) |
| `tex.noise/bricks/planks/stripes({size, colors, scale, repeat})` | procedural textures |
| `terrain({size, seg, height(x,z), color(x,y,z,slope), colors, x, z})` | terrain with vertex colours (without `color`: grass, earth, rock by slope, `colors` = [grass, dark grass, earth, rock]); `mesh.userData.heightAt` |
| `bump(x,z,cx,cz,r,sharp)` | soft bump 1 → 0 for composing terrain |
| `water({size, seg, x, z, level, depthAt, deep, mid, shallow, spray, foam, waves, period, foamDepth, swashCycles, crest})` | animated water → `{mesh, update(t), heightAt(x,z,t)}` |
| `tree.olive/cypress/pine/round/palm/dead({h, colors, seed…})`, `bush`, `tufts({count, area, where, heightAt, colors, geometry})`, `sway(obj,t,L,amp,cycles,seed)` | vegetation |
| `column`, `temple`, `house({w,d,h,roof:'gable'│'hip'│'dome'│'flat', wall, roofColor, door, windows, lit, sideWindows, chimney})`, `bollard`, `lantern`, `steps(path, o)`, `fence(path, o)`, `boat({len, width, hull, deck, stripe, sail, square, sailColor, mast})` | architecture |
| `figure({h, body, skin, legs, robe, hair, hat, arms, carry})` → `{group, pose(phase, amount), parts}` | person |
| `quadruped({size, color, color2, legs, long, legH, horns, ears, beard, tail})` → `{group, pose, graze(k), parts}` | goat, dog, horse, fox |
| `bird({size, color, wing})` → `{group, flap(phase)}`, `fish({size, color, fin})` → `{group, swim(phase)}` | |
| `path(points, closed)` → `{at(u) → {p, tangent, yaw}, length}`, `follow(obj, path, u, heightAt, yOff)` | movement |
| `fire({size, seed, outer, mid, core, light, intensity, distance, cycles})` → `{group, update(t, L), light}` | flame |
| `smoke({count, period, cycles, rise, drift, size, color, opacity})` → `{group, update(t)}` | smoke |
| `particles({kind:'rain'│'snow'│'motes'│'fireflies'│'petals'│'leaves'│'bubbles'│'embers'│'sparks', count, period, area:[w,h,d], x, z, y0, colors, wind, cycles, size})` → `{object, update(t)}` | weather, dust |
| `clouds({count, period, span, cycles, size, colors, y, z, depth})` → `{group, update(t)}` | |
| `flicker(light, t, L, base, amount, seed, cycles)` | flickering light |

For a vehicle or an animal, set `obj.rotation.order = 'YXZ'`, then `follow` (heading) and `rotation.x/z` (roll, pitch).

## Test hooks: `window.__DK`

`ready`, `frame`, `error`, `title`, `kind`, `period`, `mode`, `modes`, `algos`, `time`, `still`, `seek(t)`, `play()`, `pause()`, `setMode(m)`, `setAlgo(a)`, `setPalette(p)`, `setIntensity(v)`, `intensity`, `grab()` → `{w, h, data}` (RGBA in base64, top row first).

## URL parameters

`?capture=1` (no interface), `ui=0|1`, `mode=crt`, `algo=blue`, `palette=night`, `t=3.5` (start instant), `intensity=0.6` (2D scenes: background contrast).

## Keyboard

`1`…`6` render modes, `A` algorithm, `P` palette, `Space` pause, `H` hide the bar.

## Without a browser (Node)

`scripts/lib/engine.mjs` loads the engine in headless mode (`DITHER_HEADLESS`): `Dither.headless.world(spec)` builds and animates a diorama (`step(t)`), `Dither.headless.pixels(spec, size).render(t)` renders a 2D scene exactly. `scripts/preview.mjs` draws posters, GIFs and contact sheets from them (approximate software 3D render; non-dithered renders emulated by `scripts/lib/modes.mjs`).
