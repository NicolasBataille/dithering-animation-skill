# API : dither.js et scene-kit.js

Tout est local : `engine/vendor/three.min.js` (Three.js r180, global `THREE`), `engine/dither.js` (global `Dither`), `engine/scene-kit.js` (ajoute `Dither.kit`). Scripts classiques, dans cet ordre, sans module : la page marche en `file://`.

```html
<script src="../engine/vendor/three.min.js"></script>   <!-- facultatif pour une scène 2D en trame seule -->
<script src="../engine/dither.js"></script>
<script src="../engine/scene-kit.js"></script>          <!-- seulement pour les dioramas 3D -->
```

## Dither.diorama(spec) : scène 3D

| Option | Rôle | Défaut |
|---|---|---|
| `title` | titre en police pixel, en haut à gauche | aucun |
| `palette` | nom (voir `palettes.md`), tableau de couleurs ou `{colors, name, label}` | `'mediterranean'` |
| `period` | durée de la boucle (s) | 12 |
| `still` | instant affiché quand le mouvement est réduit | `period * 0.3` |
| `mode` | rendu initial : `dither`, `halftone`, `crt`, `braille`, `blocks`, `ascii` | `dither` |
| `dither` | algorithme : `bayer8`, `bayer4`, `bayer2`, `blue`, `floyd`, `atkinson`, `none` | `bayer8` |
| `pixelSize` | taille du pixel de trame en px CSS | 2 |
| `camera` | `{fov, distance, pitch, yaw, sweep, sweepCycles, push, bob, target, type:'persp'│'ortho', height}` ; `false` = caméra libre (on la place soi-même dans `update` via `k.camera`) | fov 24, distance 60, pitch 38°, yaw 30°, sweep ±8° |
| `light` | `{sun:{color, intensity, dir, shadow, area, mapSize, bias}│false, hemi:{sky, ground, intensity}│false}` | soleil 2,6 ; hémisphère 1,4 |
| `background` | couleur de fond (sinon la couleur la plus sombre de la palette) | |
| `sky` | dôme dégradé `{top, horizon, bottom, curve}` (visible si la caméra voit l'horizon) | |
| `fog` | `{color, near, far}` ou `{color, density}` | aucun |
| `tilt` | flou de maquette `{focus, band, falloff, blur}` (focus 0 = haut de l'écran, blur en px CSS) ; `false` pour l'enlever | 0,5 / 0,14 / 0,24 / 9 |
| `grade` | `{exposure, contrast, saturation, strength}` appliqués avant la trame | 1 |
| `penalty` | pénalité des paires éloignées (plus bas = plus de trame) | 0,3 |
| `shadows`, `msaa` | ombres du soleil, anticrénelage | `true` |
| `fps` | plafond d'images par seconde | aucun |
| `speed` | vitesse de lecture | 1 |
| `seed` | graine de `k.rng` | 1 |
| `ui` | barre de rendu (DITHER HALFTONE CRT BRAILLE BLOCS ASCII, ALGO, palette, pause) | `true` |
| `container` | sélecteur ou élément hôte (sinon plein écran) | |
| `backdrop` | fond fixe derrière la page, sans interface ; le pointeur est suivi sur toute la fenêtre | `false` |
| `pointer` | `'window'` : suivre le pointeur sur toute la fenêtre même quand du contenu recouvre la scène | sur la scène |
| `build(k)` | construit la scène une fois | |
| `update(k, t, phase)` | anime : fonction **pure** de `t` (0 ≤ t < period) | |

Le moteur place la caméra (balayage bouclé), rend la scène, applique le tilt-shift puis le rendu choisi.

### Le contexte `k` (build et update)

`THREE`, `scene`, `camera`, `sun`, `hemi`, `renderer` (navigateur seulement), `palette` (objet), `pal(i)` (couleur hex n° i), `period`, `L` (boucles, voir plus bas), `rng()`/`random()` (graine fixe), `noise2(x,y,seed)`, `fbm2(x,y,octaves,seed)`, `loopNoise(phase,seed,radius)`, `ease.{linear,inOutSine,inOutCubic,outCubic,inCubic,outBack,smoother}`, `clamp`, `lerp`, `smoothstep(a,b,x)`, `fract`, `TAU`, `kit`, `pointer {x, y, active, down, clicks}` (0..1 dans l'image), `scroll {y, p}`, `aspect`, `add(...objets)`, `state` (objet libre pour passer des références de `build` à `update`), `t`, `phase`, `cameraHook(camera, t)` (facultatif, appelé après la caméra automatique).

## Dither.pixels(spec) : scène 2D (framebuffer CPU)

Mêmes options générales (`title`, `palette`, `period`, `still`, `mode`, `dither`, `ui`, `container`, `backdrop`, `pointer`, `fps`, `seed`, `grade`), plus :

| Option | Rôle | Défaut |
|---|---|---|
| `size` | `[w, h]` taille fixe en pixels logiques (agrandie en entier, letterbox) | suit la fenêtre |
| `pixelSize` | si `size` absent : taille d'un pixel en px CSS | 3 |
| `setup(g, k)` | une fois (positions d'étoiles, sprites…) | |
| `draw(g, t, k)` | redessine **toute** l'image pour l'instant `t` | |
| `intensity` | 0..1 : rapproche l'image de la couleur la plus sombre de la palette, avant la trame (contraste d'un fond) ; `?intensite=` dans l'URL la remplace ; `app.setIntensity(v)` en direct | 1 |

`k` : `w`, `h`, `period`, `L`, `palette`, `pal(i)`, `rng`, `noise2`, `fbm2`, `loopNoise`, `ease`, `clamp`, `lerp`, `smoothstep`, `fract`, `TAU`, `font`, `sprite`, `mix(a,b,t)`, `hex(rgb)`, `pointer`, `scroll {y, p}` (défilement de la page en px, et de 0 en haut à 1 en bas), `state`, `t`, `phase`, `ditherOffsetX/Y` (décaler la grille de trame avec un défilement pour éviter l'effet « porte de douche »).

`Dither.pixels(spec)` et `Dither.diorama(spec)` renvoient `{ app }` (rempli une fois la page prête) : `app.setIntensity(v)`, `app.setMode(m)`, `app.setPalette(p)`, `app.pause()`, `app.play()`.

### Raster `g` (couleurs : `'#rrggbb'`, nombre `0xrrggbb`, `[r,g,b]` 0..1)

`clear(c)`, `px(x,y,c,a)`, `get(x,y)` → `[r,g,b]`, `rect(x,y,w,h,c,a)`, `hline(x0,x1,y,c,a)`, `vgrad([[0,c],[0.5,c],[1,c]], y0, y1, x0, x1)`, `ellipse(cx,cy,rx,ry,c,a)`, `circle(cx,cy,r,c,a)`, `ring(cx,cy,r,width,c,a)`, `glow(cx,cy,r,c,k)` (halo additif), `line(x0,y0,x1,y1,c,a,width)`, `poly([x0,y0,x1,y1,…],c,a)`, `tri(…)`, `text(str,x,y,c,{scale,align:'left'│'center'│'right',shadow,outline,alpha})` (renvoie la largeur), `sprite(spr,x,y,{scale,flipX,alpha,tint,tintAmount})`, `blend('normal'│'add'│'multiply'│'screen')`. Toutes les méthodes de dessin se chaînent.

### Sprites et police

- `Dither.sprite(['..ab..', '.abba.'], {a:'#hex', b:'#hex'})` : une lettre par couleur, `.` ou espace = transparent.
- `Dither.font` : police bitmap 5×7 (majuscules, chiffres, ponctuation, accents français, `♥ ★ ▶ ◀ ▲ ▼ ■ █ ❚ « » € × ° ·`). `font.measure(str, scale)`, `font.draw(str, x, y, scale, plot)`, `font.canvas(str, {scale, color, shadow, pad})`.
- `Dither.pixelText(selecteur, {scale, color, shadow})` : remplace le texte HTML par la police pixel (attributs `data-scale`, `data-color`, `data-shadow`, `data-pixel`), texte conservé pour les lecteurs d'écran.

## Boucles : `k.L` (aussi `Dither.makeLoop(period)`)

`L.sin(t, cycles, offset)`, `L.cos`, `L.saw` (0→1), `L.tri` (0→1→0), `L.wave` (0→1→0 en cosinus), `L.pingpong` (aller-retour adouci), `L.noise(t, seed, cycles)` (bruit qui boucle), `L.phase(t)`. Avec des `cycles` **entiers**, tout revient exactement à t = period. Voir `loops.md`.

## Kit 3D : `Dither.kit` (alias conseillé `const K = Dither.kit`)

Les objets regardent vers **+x** ; la base est à y = 0 (`center: true` pour centrer). Options de placement communes : `x, y, z` ou `pos`, `rx, ry, rz`, `s` (échelle), `cast`, `receive`.

| Fonction | Rôle |
|---|---|
| `mat(color, {flat, vertexColors, emissive, emissiveIntensity, side, opacity, map, unique})` | Lambert à facettes, en cache |
| `glow(color, k, {opacity})` | matériau lumineux non éclairé (k > 1 : plus clair que blanc) |
| `box(w,h,d,c,o)`, `cyl(rTop,rBot,h,c,o)`, `cone(r,h,c,o)`, `sphere(r,c,o)`, `blob(r,c,{jitter,squash,detail,seed})`, `prism(w,h,d,c,o)` | primitives |
| `group(...objets)`, `place(obj,o)`, `mesh(geo,mat,o)`, `shadows(obj,cast,receive)` | assemblage |
| `bake(groupe)` | fusionne les maillages statiques par matériau (garder les objets animés hors du groupe) |
| `tex.noise/bricks/planks/stripes({size, colors, scale, repeat})` | textures procédurales |
| `terrain({size, seg, height(x,z), color(x,y,z,pente), colors, x, z})` | relief à couleurs par sommet (sans `color` : herbe, terre, roche selon la pente, `colors` = [herbe, herbe sombre, terre, roche]) ; `mesh.userData.heightAt` |
| `bump(x,z,cx,cz,r,sharp)` | bosse douce 1 → 0 pour composer des reliefs |
| `water({size, seg, x, z, level, depthAt, deep, mid, shallow, spray, foam, waves, period, foamDepth, swashCycles, crest})` | eau animée → `{mesh, update(t), heightAt(x,z,t)}` |
| `tree.olive/cypress/pine/round/palm/dead({h, colors, seed…})`, `bush`, `tufts({count, area, where, heightAt, colors, geometry})`, `sway(obj,t,L,amp,cycles,seed)` | végétation |
| `column`, `temple`, `house({w,d,h,roof:'gable'│'hip'│'dome'│'flat', wall, roofColor, door, windows, lit, sideWindows, chimney})`, `bollard`, `lantern`, `steps(chemin, o)`, `fence(chemin, o)`, `boat({len, width, hull, deck, stripe, sail, square, sailColor, mast})` | architecture |
| `figure({h, body, skin, legs, robe, hair, hat, arms, carry})` → `{group, pose(phase, amount), parts}` | personnage |
| `quadruped({size, color, color2, legs, long, legH, horns, ears, beard, tail})` → `{group, pose, graze(k), parts}` | chèvre, chien, cheval, renard |
| `bird({size, color, wing})` → `{group, flap(phase)}`, `fish({size, color, fin})` → `{group, swim(phase)}` | |
| `path(points, closed)` → `{at(u) → {p, tangent, yaw}, length}`, `follow(obj, chemin, u, heightAt, yOff)` | déplacements |
| `fire({size, seed, outer, mid, core, light, intensity, distance, cycles})` → `{group, update(t, L), light}` | flamme |
| `smoke({count, period, cycles, rise, drift, size, color, opacity})` → `{group, update(t)}` | fumée |
| `particles({kind:'rain'│'snow'│'motes'│'fireflies'│'petals'│'leaves'│'bubbles'│'embers'│'sparks', count, period, area:[w,h,d], x, z, y0, colors, wind, cycles, size})` → `{object, update(t)}` | météo, poussières |
| `clouds({count, period, span, cycles, size, colors, y, z, depth})` → `{group, update(t)}` | |
| `flicker(light, t, L, base, amount, seed, cycles)` | lumière qui vacille |

Pour un véhicule ou un animal, `obj.rotation.order = 'YXZ'` puis `follow` (cap) et `rotation.x/z` (roulis, tangage).

## Crochets de test : `window.__DK`

`ready`, `frame`, `error`, `title`, `kind`, `period`, `mode`, `modes`, `algos`, `time`, `still`, `seek(t)`, `play()`, `pause()`, `setMode(m)`, `setAlgo(a)`, `setPalette(p)`, `setIntensity(v)`, `intensity`, `grab()` → `{w, h, data}` (RGBA en base64, ligne du haut d'abord).

## Paramètres d'URL

`?capture=1` (sans interface), `ui=0|1`, `mode=crt`, `algo=blue`, `palette=night`, `t=3.5` (instant de départ), `intensite=0.6` (scènes 2D : contraste du fond).

## Clavier

`1`…`6` rendus, `A` algorithme, `P` palette, `Espace` pause, `H` masquer la barre.

## Sans navigateur (Node)

`scripts/lib/engine.mjs` charge le moteur en mode sans tête (`DITHER_HEADLESS`) : `Dither.headless.world(spec)` construit et anime un diorama (`step(t)`), `Dither.headless.pixels(spec, size).render(t)` rend une scène 2D exacte. `scripts/preview.mjs` en tire affiches, GIF et planches (rendu 3D logiciel approché ; rendus non tramés émulés par `scripts/lib/modes.mjs`).
