<p align="center">
  <a href="https://nicolasbataille.github.io/dithering-animation-skill/"><img src="assets/hero.webp" width="960" alt="A small Greek island with a temple, rendered in a Bayer dither and seen from above like a scale model: waves break on the shore and a sailing boat goes by"></a>
</p>

# dithering-animation

An agent skill that makes dithered animations: tilt-shift 3D dioramas, pixel-art scenes and quiet site backgrounds, each one a single HTML page that loops without a seam.

```sh
npx skills add NicolasBataille/dithering-animation-skill
```

**[Live gallery](https://nicolasbataille.github.io/dithering-animation-skill/)**, all 70 scenes running in the browser · [Example catalog](dithering-animation/CATALOG.md) · [SKILL.md](dithering-animation/SKILL.md)

The pages open from `file://` and call nothing external. The skill ships with its engine, four templates, 70 worked examples and the tools an agent needs to check its own output.

## Install

`npx skills add` installs the skill for Claude Code, Codex, Cursor, Gemini CLI, Copilot and the other agents the [skills](https://github.com/vercel-labs/skills) installer knows. It asks which agents and whether to install for this project or for every project.

**As a Claude Code plugin.** The repository is also a plugin marketplace:

```sh
claude plugin marketplace add NicolasBataille/dithering-animation-skill
claude plugin install dithering-animation@dithering-animation-skill
```

or, inside a session, `/plugin marketplace add NicolasBataille/dithering-animation-skill` and then `/plugin install dithering-animation@dithering-animation-skill`.

**By hand.** The skill is the `dithering-animation/` folder. Nothing to build.

```sh
git clone https://github.com/NicolasBataille/dithering-animation-skill.git
cp -R dithering-animation-skill/dithering-animation ~/.claude/skills/        # every project
cp -R dithering-animation-skill/dithering-animation .claude/skills/          # this project only
```

Claude Code picks it up at the next session and loads it when a request mentions dithering, pixel art, ASCII, a CRT look, a diorama or a retro background. You can also call it by name: `/dithering-animation`.

**Claude apps.** Zip the folder (`dithering-animation/` at the root of the archive) and upload it from the Skills section of the settings.

**Other agents.** Put the folder in your repository and point the agent at it, for example in `AGENTS.md`:

```md
For dithered animation, animated pixel art or dioramas, follow skills/dithering-animation/SKILL.md.
```

If the skill is useful to you, a star on the repository helps other people find it.

## Use

Ask for a scene in a sentence. Place, period, season, time of day and mood are what the skill works from:

> A fishing harbour in fog at dawn, 1950s New England. Small boats leaving, gulls, a man in oilskins. Twenty-second loop.

The agent copies a template, picks a palette and builds the scene. A diorama is plain JavaScript on top of the engine:

```html
<script src="../engine/vendor/three.min.js"></script>
<script src="../engine/dither.js"></script>
<script src="../engine/scene-kit.js"></script>
<script>
const K = Dither.kit;
Dither.diorama({
  title: 'Hill walk', palette: 'spring', period: 20,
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
    const s = k.state, u = k.L.saw(t, 1);       // one lap per period
    K.follow(s.walker.group, s.ring, u, s.H);   // stays on the ground, faces its path
    s.walker.pose(u * 24, 1);                   // 24 steps per lap, so the feet don't slide
  },
});
</script>
```

Everything is a function of `t` and periodic, so the loop closes exactly and any frame can be rendered on its own. In the page, keys `1` to `6` switch the render mode, `A` the algorithm, `P` the palette, `Space` pauses.

## Gallery

<table>
<tr>
<td><a href="https://nicolasbataille.github.io/dithering-animation-skill/examples/16-winter-castle.html"><img src="assets/loops/16-winter-castle.gif" width="400" alt="A snowed-in castle on a floating block of earth, smoke rising from the chimneys"></a><br><sub>16 · winter castle · 3D, Bayer 8</sub></td>
<td><a href="https://nicolasbataille.github.io/dithering-animation-skill/examples/38-koi-pond.html"><img src="assets/loops/38-koi-pond.gif" width="400" alt="Koi circling in a pond under lily pads and cherry blossom"></a><br><sub>38 · koi pond · 2D</sub></td>
</tr>
<tr>
<td><a href="https://nicolasbataille.github.io/dithering-animation-skill/examples/41-jrpg-battle.html"><img src="assets/loops/41-jrpg-battle.gif" width="400" alt="A turn-based battle screen with an ice dragon and three heroes"></a><br><sub>41 · turn-based battle · 2D, pixel font</sub></td>
<td><a href="https://nicolasbataille.github.io/dithering-animation-skill/examples/48-gb-platformer.html"><img src="assets/loops/48-gb-platformer.gif" width="400" alt="A four-shade green platformer level"></a><br><sub>48 · handheld platformer · 4 colours</sub></td>
</tr>
<tr>
<td><a href="https://nicolasbataille.github.io/dithering-animation-skill/examples/56-flow-field.html"><img src="assets/loops/56-flow-field.gif" width="400" alt="Fine dark strokes drifting along a flow field on off-white paper"></a><br><sub>56 · flow field · site background</sub></td>
<td><a href="https://nicolasbataille.github.io/dithering-animation-skill/examples/57-polyhedra.html"><img src="assets/loops/57-polyhedra.gif" width="400" alt="A slowly turning polyhedron inside a gold wireframe"></a><br><sub>57 · polyhedra · site background</sub></td>
</tr>
</table>

The other 64 are in the [live gallery](https://nicolasbataille.github.io/dithering-animation-skill/), where every preview plays its scene's loop: 32 dioramas (a Cycladic sanctuary, Kowloon in 2089, a lighthouse in a storm, a Sámi camp under the aurora…), weather, water and fire, game screens, CRT, braille, ASCII and glyph scenes.

## What it knows

**Dithering.** Bayer 8×8, 4×4 and 2×2, blue noise (void-and-cluster, 64×64), Floyd–Steinberg and Atkinson. Colour pairs are matched in OKLab, with a hue guard that keeps opposite hues from being mixed into mud. Ordered dithers are stable over time: a still pixel keeps its colour, only what moves changes. Error diffusion is kept for stills, where its crawl doesn't show.

**Render modes**, switchable while the page runs: DITHER, HALFTONE (CMYK on cream paper), CRT, BRAILLE, half-block characters and ASCII.

**Palettes.** 39 of them, from 2-colour Macintosh and the four greens of an old handheld to PICO-8, CGA and scene palettes such as fog, embers or the Nile.

<img src="dithering-animation/references/palettes.png" width="654" alt="The 39 palettes as rows of colour swatches">

**Glyphs.** A second output turns brightness into characters of a ramp (` .~:+xo8@`), stamped in the pixel font into the scene before dithering, so it runs at 60 fps and loops like the rest. A mask per cell mixes the two: a dithered setting with a subject in text, or the reverse, or a scene that comes apart into characters and back. Additive light with a soft shoulder (overlapping lights burn to white) and braking curves for bursts and sparks come with it.

<p>
<img src="docs/captures/68-city-fireworks.png" width="240" alt="Gold fireworks with white cores over a river city drawn in small dark characters">
<img src="docs/captures/69-ascii-swell.png" width="240" alt="A night sea seen from the side, drawn in cyan characters, dense on the crests">
<img src="docs/captures/70-dither-to-ascii.png" width="240" alt="A dithered mountain lake half turned into coloured characters behind a ragged front">
</p>

**Dioramas.** Three.js r180 with a scale-model camera, tilt-shift blur and a kit of terrain, animated water with foam, trees, houses, temples, boats, articulated people and animals, birds, fish, fire, smoke, rain, snow and fireflies. The composition guide covers twenty layouts (island, street, cutaway, cliff, crater…).

**Site backgrounds.** Twelve abstract loops meant to sit behind text: flow field, polyhedra, dot torus, metaballs, Truchet tiles, reaction–diffusion, a cyclic automaton, moiré, wireframe ridges, a Lorenz attractor, a harmonograph and a mesh gradient. Most of them react to scroll or the pointer. They run at 30 fps and take an intensity setting so the text in front stays readable. Simulations are computed once and replayed by phase, so they loop too.

<p>
<img src="docs/captures/60-truchet.png" width="240" alt="Truchet tiles in brown on cream">
<img src="docs/captures/61-reaction-diffusion.png" width="240" alt="Turquoise reaction–diffusion pattern on navy">
<img src="docs/captures/59-metaballs.png" width="240" alt="Orange metaballs with contour lines on purple">
<img src="docs/captures/64-wireframe-ridges.png" width="240" alt="White wireframe ridges under a moon">
</p>

**Accessibility.** `prefers-reduced-motion` freezes the page on a chosen frame and adds a play button. Text drawn in the pixel font is mirrored for screen readers.

## Checking the output

The tools need Node 20 or later and nothing else. Run them from `dithering-animation/`:

```sh
node --test tests/*.test.mjs                         # engine, glyphs, all 70 examples (purity, loop closure, motion), gallery
node scripts/preview.mjs examples/38-koi-pond.html --gif   # poster, GIF and motion check, no browser
node scripts/preview.mjs examples/03-kowloon-2089.html --modes all   # the six render modes side by side
node scripts/check-shaders.mjs                       # compiles the engine's shaders (glslangValidator, or OpenGL on macOS)
node scripts/capture.mjs examples/03-kowloon-2089.html --gif         # real browser through Playwright: console errors, frame rate
```

The preview renders 2D scenes exactly and approximates the 3D ones with a software rasteriser. The browser capture is the reference before shipping a page.

## Repository

```
dithering-animation/     the skill: copy this folder
  SKILL.md               instructions the agent follows
  references/            API, composition, loops, algorithms, glyphs, palettes, performance, accessibility, pitfalls
  engine/                dither.js, glyphs.js, scene-kit.js, vendored three.min.js
  templates/             3D diorama, 2D scene, page background, banner
  examples/              70 pages and catalog.js
  index.html             the gallery
  scripts/               preview, capture, shader check, docs generator
  tests/                 node --test suites
docs/                    the demo site served by GitHub Pages (generated, plus the gallery posters and redirects from renamed pages)
assets/                  images for this README
.claude-plugin/          plugin and marketplace manifests for Claude Code (also read by npx skills)
social-preview.png       1280 × 640 social card, from a real render of the Aegean sanctuary
tools/                   site build, gallery loops, link check, README media, their tests
```

## Credits

- [ascii-diorama](https://github.com/JDhruv14/ascii-diorama) by JDhruv14 (MIT): tilt-shift miniatures drawn in coloured glyphs, the main inspiration.
- [@leo.code.art](https://www.instagram.com/leo.code.art/) inspired the city fireworks (68) and the ASCII swell (69).
- [Three.js](https://threejs.org/) r180, MIT, bundled as a classic script so pages work from `file://`. Its licence is in `dithering-animation/engine/vendor/`.
- Bryce Bayer (ordered dither, 1973), Robert Floyd and Louis Steinberg (1976), Bill Atkinson (MacPaint), Robert Ulichney (blue noise) and Björn Ottosson (OKLab).
- The pixel font is a 5×7 bitmap drawn for the engine.

## License

[MIT](LICENSE) © 2026 Nicolas Bataille
