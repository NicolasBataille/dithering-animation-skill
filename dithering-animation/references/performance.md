# Performance (mobile compris)

Une trame à gros pixels est une chance : la scène se rend à basse résolution (un pixel de trame = 2 px CSS par défaut), puis s'agrandit sans lissage. Un diorama complet tient à 60 i/s sur un portable récent et à 30 i/s sur un téléphone milieu de gamme si l'on respecte ce budget.

## Budget d'un diorama

| Poste | Budget conseillé | Moyen |
|---|---|---|
| Triangles | ≤ 150 000 | `K.bake(groupe)` fusionne le décor statique par matériau ; formes à facettes (peu de segments) |
| Appels de dessin | ≤ 150 | `bake` ; `K.tufts` et `K.particles` sont instanciés (un appel pour des milliers d'objets) |
| Eau animée | ≤ 30 000 sommets | `seg` de `K.water` ; plan uni de la couleur de l'eau profonde au-delà |
| Terrain | ≤ 120 × 120 segments | relief doux : 80 × 80 suffit |
| Lumières ponctuelles | ≤ 6 | les feux lointains en `glow` (non éclairants) ; `K.flicker` sur deux ou trois seulement |
| Ombres | une carte 2048, `light.sun.area` au plus juste | zone d'ombre trop grande = ombres floues et coûteuses |
| `update(k, t)` | < 2 ms | pas d'allocation par image (réutiliser vecteurs et tableaux créés dans `build`) |

## Réglages du moteur

- `pixelSize` : 2 (défaut 3D) ; 3–4 pour un fond de page ou un mobile lent. Le nombre de pixels rendus baisse avec le carré.
- `maxDpr` (2 par défaut) et `maxPixels` (2,4 Mpx) plafonnent la résolution des rendus non tramés (halftone, CRT, braille, ASCII) sur les écrans très denses.
- `fps: 30` pour un fond ou une bannière : moitié moins de calcul, mouvement encore doux si les vitesses sont modérées.
- `msaa` : automatique sous 1,6 Mpx ; `msaa: false` gagne un peu sur mobile.
- `shadows: false` pour une scène sans soleil (nuit, sous-marin) : une passe de rendu de moins.
- Les rendus Floyd-Steinberg et Atkinson se calculent sur le CPU (relecture GPU) : réservés aux images fixes et aux petites tailles.
- Le moteur ne rend plus quand la scène sort de l'écran (IntersectionObserver) et ne redessine pas une image en pause ; le navigateur suspend l'animation d'un onglet caché, et l'horloge reprend sans saut au retour.

## Scènes 2D

Le framebuffer CPU (`Dither.pixels`) redessine toute l'image à chaque frame : rester sous ~100 000 pixels logiques (320 × 180 = 57 600). Les halos (`glow`) et les ellipses pleines coûtent plus que les rectangles ; précalculer les sprites et les couches statiques dans `setup` (un `Raster` à part copié pixel par pixel).

## Une page, une scène vivante

Les navigateurs limitent le nombre de contextes WebGL (8 à 16) et chaque scène tourne en continu : une galerie montre des images fixes et n'ouvre qu'une scène vivante à la fois (voir `index.html`).

## Mesurer

- `node scripts/preview.mjs page.html` affiche le temps de rendu logiciel (indicatif) ; `node scripts/capture.mjs page.html` mesure le temps par image dans un vrai navigateur.
- Dans le navigateur : l'onglet Performance, ou `renderer.info.render.triangles` et `renderer.info.render.calls` via `k.renderer` dans `update`.
