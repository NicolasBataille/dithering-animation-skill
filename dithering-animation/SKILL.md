---
name: dithering-animation
description: Produit vite des animations en dithering (tramage) qui bouclent sans raccord, en pages HTML autonomes : dioramas 3D vivants en tilt-shift façon maquette (village, port, temple, île, forêt…), scènes pixel art 2D animées, fonds de page et bannières, fonds de site abstraits et procéduraux (champ de flux, polyèdres, métaballes, Truchet, réaction-diffusion, automates, moiré, attracteurs, gradients maillés), rendus Bayer, bruit bleu, Game Boy, PICO-8, halftone, CRT, braille, ASCII. À utiliser dès qu'on demande une animation tramée, du pixel art animé, une miniature ou un diorama, un fond rétro, une scène 8 ou 16 bits, ou un rendu « dithering ».
---

# Animations en dithering

Produire vite une animation tramée soignée : diorama 3D vivant en tilt-shift (façon maquette), scène 2D en pixel art, fond de page ou bannière. Tout tient dans des pages HTML autonomes qui bouclent sans raccord, marchent en `file://` et n'appellent rien d'externe.

À utiliser pour : dithering, tramage, Bayer, pixel art animé, diorama, miniature tilt-shift, rendu Game Boy, PICO-8, halftone, CRT, braille, ASCII, fond animé rétro.

## Démarrer en 3 minutes

1. Copier un gabarit de `templates/` à côté de `engine/` (ou garder les chemins `../engine/…`) :

   | Gabarit | Pour |
   |---|---|
   | `diorama-3d.html` | maquette 3D vivante (relief, eau, maisons, personnages) |
   | `scene-2d.html` | scène pixel art dessinée image par image (framebuffer CPU) |
   | `page-background.html` | fond animé fixe derrière une page HTML (titres en police pixel) |
   | `banner.html` | bandeau animé dans un conteneur |

2. Écrire la phrase du lieu : lieu, époque, échelle, saison, heure, humeur. Elle guide tout le reste.
3. Choisir la palette (`references/palettes.md`) et, pour un diorama, l'archétype de composition (`references/diorama.md`).
4. Construire dans `build(k)` (3D) ou `setup(g, k)` (2D), animer dans `update(k, t)` ou `draw(g, t, k)`.
5. Vérifier : `node scripts/preview.mjs ma-page.html` (affiche, planche et mouvement sans navigateur), puis `node scripts/capture.mjs ma-page.html` dans un vrai navigateur.

```html
<script src="../engine/vendor/three.min.js"></script>
<script src="../engine/dither.js"></script>
<script src="../engine/scene-kit.js"></script>
<script>
const K = Dither.kit;
Dither.diorama({
  title: 'Mon diorama', palette: 'printemps', period: 20,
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
    const s = k.state, u = k.L.saw(t, 1);         // un tour par période : boucle parfaite
    K.follow(s.walker.group, s.ring, u, s.H);     // au sol, tourné vers sa route
    s.walker.pose(u * 24, 1);                     // 24 pas par tour : pas de glissade
  },
});
</script>
```

## Règles qui font la qualité

1. **Tout est fonction de `t`**, périodique : cycles entiers (`k.L.sin(t, 3)`), chemins fermés ou allers-retours, aucun état accumulé, aucun `Math.random()` dans l'animation (`k.rng()` dans `build`/`setup`). La boucle se rejoue sans couture et la capture peut sauter dans le temps.
2. **Les couleurs viennent de la palette** (ou entre deux nuances voisines d'une même rampe) ; une couleur d'accent rare guide l'œil. Hémisphère presque neutre, brouillard de la famille de teinte de ce qu'il recouvre.
3. **Un sujet net** : `tilt.focus` sur lui, flou en haut et en bas, sujet sur 20 à 40 % de la largeur, décor qui déborde du cadre.
4. **Au moins quatre petites vies de natures différentes** (élément, végétal, animal, humain, machine, lumière), chacune à son rythme, lisibles (6 à 10 pixels, couleur qui tranche).
5. **Mouvement doux** : `ease.inOutSine`, pauses, vitesses variables, pas comptés sur la distance, cap qui suit la trajectoire.
6. **Bayer ou bruit bleu pour l'animation**, Floyd-Steinberg et Atkinson pour les images fixes (leur trame grouille d'une image à l'autre).
7. **Texte en police pixel** (`Dither.pixelText()` ou `g.text()`), jamais de police fine sur du pixel art ; rien d'externe (ni CDN ni police web).
8. **Accessibilité gérée par le moteur** : `prefers-reduced-motion` fige l'image à l'instant `still` avec un bouton « ▶ ANIMER » ; le texte reste lisible par les lecteurs d'écran.

## Fonds de site

Pour un fond derrière du texte (héros, section, page d'accueil) : partir des exemples 56 à 67 et de `references/backgrounds.md`. En bref : `backdrop: true` (page entière) ou `container` + `ui: false` (section), boucle lente de 20 à 40 s, `pixelSize` 3–4, `fps: 30`, `intensity` (ou `?intensite=`) pour baisser le contraste, `k.scroll` et `k.pointer` pour réagir, simulations calculées une fois dans `setup` puis animées par une phase.

## Le moteur en bref

- `engine/dither.js` (global `Dither`) : `Dither.diorama(spec)` pour la 3D, `Dither.pixels(spec)` pour la 2D. Rendus commutables à chaud : DITHER, HALFTONE (CMJN sur crème), CRT, BRAILLE, BLOCS (demi-blocs), ASCII ; algorithmes Bayer 8/4/2, bruit bleu, Floyd-Steinberg, Atkinson ; 37 palettes ; tilt-shift ; barre de rendu, touches `1`–`6`, `A`, `P`, `Espace`.
- `engine/scene-kit.js` (`Dither.kit`) : terrain, eau animée avec écume, arbres, maisons, temples, bateaux, personnages et quadrupèdes articulés, oiseaux, poissons, feu, fumée, particules (pluie, neige, lucioles, pétales…), nuages, chemins, `bake` pour fusionner le décor.
- `engine/vendor/three.min.js` : Three.js r180 (MIT), local.

Détails : `references/api.md`.

## Références

| Fichier | Contenu |
|---|---|
| `references/api.md` | toutes les options, le contexte `k`, le raster 2D, le kit, les crochets de test |
| `references/diorama.md` | composer un diorama : caméra de maquette, archétypes, lumière, vies, échelle |
| `references/loops.md` | boucles parfaites et mouvement doux |
| `references/algorithms.md` | Bayer, bruit bleu, diffusion d'erreur, halftone, CRT, braille, ASCII : quand et comment |
| `references/palettes.md` | les 37 palettes, leurs usages, créer la sienne |
| `references/performance.md` | budget mobile, taille de trame, `bake`, images par seconde |
| `references/accessibility.md` | mouvement réduit, texte accessible, contrastes, photosensibilité |
| `references/backgrounds.md` | procédural et fonds de site : placement, intensité, défilement, pointeur, simulations animées en fonction pure du temps |
| `references/pitfalls.md` | symptômes fréquents et remèdes |

## Exemples

`examples/` : 67 pages autonomes, dont 32 dioramas tous différents (lieu, époque, échelle, saison, humeur, composition), 23 scènes de météo, eau, feu, personnages, interface, typographie, génératif, Game Boy, halftone, CRT, braille, ASCII et interactif, et 12 fonds abstraits pour site (56 à 67, dont une vraie page avec titre, texte et boutons devant son fond). `index.html` les présente en galerie ; `CATALOG.md` les décrit. Partir de l'exemple le plus proche est souvent le plus rapide.

## Vérifier

```sh
node scripts/preview.mjs examples/xx.html --gif           # affiche, GIF, mesure du mouvement (sans navigateur)
node scripts/preview.mjs examples/xx.html --modes all     # planche des six rendus (DITHER, HALFTONE, CRT…)
node scripts/preview.mjs examples/xx.html --times 1,4.5,9  # planche des instants choisis : relire le déroulé
node scripts/preview.mjs examples/xx.html --points "0,5,0" --at 6   # où tombe un point à l'écran
node --test tests/                                         # moteur, exemples, chemin navigateur simulé
node scripts/capture.mjs examples/xx.html --gif            # vrai navigateur : erreurs console, temps réel, mouvement, images
node scripts/check-shaders.mjs                             # compile les shaders (macOS ou glslangValidator)
```

L'aperçu sans navigateur rend la 2D exactement et approche la 3D par un rendu logiciel (mêmes scènes, Lambert, ombres, brouillard, mélange additif) ; HALFTONE, CRT, BRAILLE, BLOCS et ASCII y sont émulés. Il ne compile pas les shaders WebGL et ne voit pas la console : la capture dans un vrai navigateur (`scripts/capture.mjs`) reste la référence avant de livrer.
