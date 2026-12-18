# Pièges et remèdes

| Symptôme | Cause | Remède |
|---|---|---|
| Gris boueux, trame bleu + ocre | couleur désaturée (brouillard, mélange, ombre colorée) absente de la palette : la trame mélange deux complémentaires | le moteur refuse les paires de teintes opposées (garde de teinte) ; choisir brouillard et mélanges dans la même famille de teinte ; ajouter un gris à la palette si la scène en a besoin |
| Toit ocre semé de points verts, marbre bleu et ocre | lumière d'hémisphère ou brouillard trop bleus : une lumière bleue sur un matériau chaud donne un olive ou un gris que la palette n'a pas | hémisphère presque neutre (`#dce6ec`, le défaut) ; brouillard assez loin pour ne pas toucher le sujet ; ombres chaudes avec un sol d'hémisphère brun |
| Marches dures dans un dégradé (mer, ciel) | dégradé entre deux couleurs éloignées de la palette, ou plan d'eau trop court | le moteur fond la trame entre nuances voisines d'une même teinte : prendre les couleurs du dégradé dans une même rampe de la palette |
| Bande de couleur étrangère en haut de l'image | brouillard vers une couleur hors palette, ou bord d'un plan d'eau visible | brouillard = couleur de la palette proche du ciel/de l'eau ; eau assez grande, plan uni dessous |
| Trame qui « grouille » en animation | diffusion d'erreur (Floyd, Atkinson) : chaque image redistribue l'erreur autrement | Bayer ou bruit bleu pour l'animation ; Floyd/Atkinson pour les images fixes |
| Effet « porte de douche » (la trame reste fixe pendant que l'image défile) | trame en espace écran sur un défilement | défiler par pixels entiers et décaler la grille (`k.ditherOffsetX/Y`), ou accepter : c'est le style des jeux d'époque |
| Image figée | `update` dépend d'un état ou d'une variable non liée à `t` | tout calculer depuis `t` |
| Saut au raccord | fréquence non entière, `Math.random()` dans `update`, trajet ouvert | cycles entiers, `k.rng` dans `build`, aller-retour |
| Animation raide | interpolation linéaire, tout au même rythme | `ease.inOutSine`, pauses, rythmes premiers entre eux |
| Sujet flou | `tilt.focus` mal placé | projeter le sujet, régler `focus` sur sa hauteur à l'écran |
| Vies invisibles | trop petites ou de la couleur du fond | 6–10 px minimum, couleur contrastée (blanc sur l'herbe, rouge sur la pierre) |
| Rendu terne | lumière trop faible ou palette sombre | soleil 2,4–3, hémisphère 1,2–1,6 (lumières physiques de Three r180) ; `grade.exposure` |
| Blancs écrasés | flammes et lampes très au-dessus de 1 | le moteur compresse doucement au-dessus de 0,8 ; garder `glow(c, k)` avec k ≤ 2,5 |
| Pixels flous à l'écran | agrandissement non entier ou lissage | le moteur aligne la taille sur les pixels de l'appareil et force `image-rendering: pixelated` ; ne pas redimensionner le canevas en CSS |
| Texte fin sur du pixel art | police système fine | `Dither.pixelText()` ou police monospace grasse |
| Page lourde sur mobile | trop de sommets, ombres larges, 60 i/s inutiles | `bake`, `fps: 30` pour un fond, `pixelSize` 3–4, `maxDpr` |
| Plusieurs scènes WebGL sur une page | les navigateurs limitent le nombre de contextes | une scène vivante à la fois (galerie : images fixes, scène ouverte au clic) |
| Ressource externe | CDN, police web | tout est local : `engine/vendor/three.min.js`, police bitmap intégrée |
| Eau, verre, brume ou aurore ternes et grises | matériau éclairé (Lambert) sur une surface qui devrait luire : l'ombre et l'angle l'éteignent | matériau non éclairé (`K.glow`, `MeshBasicMaterial`, couleurs de sommets) ; la lumière y est peinte, pas calculée |
| Rideaux lumineux qui se masquent (aurore, halos, rayons) | mélange normal : chaque voile recouvre le précédent | `blending: THREE.AdditiveBlending`, `depthWrite: false`, `fog: false` ; l'aperçu CPU les additionne aussi |
| Personnage introuvable sur la planche | figure sombre devant un feuillage sombre, ou vert sur de l'herbe | tenue qui tranche (violet, jaune, terre cuite, blanc) ; le placer sur un fond clair (allée, eau, dallage) |
| Plaques de couleur plates (champs, cours, toits) | boîtes de 0,1 d'épaisseur avec une texture saturée : aucun volume, aucune ombre | peindre le terrain (couleurs de sommets, rangs, bruit), ajouter des volumes (gerbes, haies, murets), toits d'une couleur qui se détache du sol |
| Scène sombre et illisible en vignette | seules les flammes éclairent, hémisphère trop faible | hémisphère ≥ 1, lumières ponctuelles près des sujets, fenêtres et lanternes en `K.glow` ; viser la vignette 480 × 270 |
| Bascule visible au raccord | élément qui apparaît ou disparaît à t = 0 | bascules loin de la phase 0 ; objets recyclés à l'échelle 0 aux deux bouts ; clignotements décalés (`k.L.saw(t, n, 0.25)`) |
| « Sans erreur » dans l'aperçu, erreur dans la page | l'aperçu CPU ne compile pas les shaders et n'a pas de console | `node scripts/check-shaders.mjs`, puis `node scripts/capture.mjs page.html` dans un vrai navigateur |
