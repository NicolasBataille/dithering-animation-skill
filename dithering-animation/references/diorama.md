# Composer un diorama vivant

Un diorama réussi se lit comme une maquette posée sur une table : un sujet net au centre, des bords flous, des couleurs franches, et partout de petites vies qui bougent doucement.

## 1. Le lieu en une phrase

Écrire d'abord : lieu, époque, échelle, saison, heure, humeur. « Port de pêche breton, années 1950, aube de printemps, brume calme. » Chaque choix suivant (palette, lumière, vies) doit servir cette phrase. Deux dioramas d'une même collection ne partagent jamais la même phrase.

## 2. Caméra de maquette

- Perspective à longue focale (`fov` 20–28) vue de haut (`pitch` 34–45°) : l'œil d'un visiteur penché sur la maquette. Orthographique (`type: 'ortho'`, `height`) pour un rendu isométrique de jeu.
- `sweep` de 5 à 9° : la caméra respire, ce qui suffit à rendre l'image vivante. Au-delà de 12°, le spectateur a le mal de mer.
- Cadrer en vérifiant les projections : un point du monde projeté (`Vector3.project(camera)`) doit tomber entre 0,1 et 0,9 de l'écran. Le sujet principal vers le tiers haut ou le centre, le premier plan en bas.
- Toujours un peu de « hors champ » : le terrain déborde du cadre, la mer continue au-delà (plan uni de la couleur de l'eau profonde, plus bas que les creux des vagues).
- Vérifier sans navigateur : `node scripts/preview.mjs exemple.html --points "x,y,z;x,y,z" --at 6` donne la position à l'écran (0..1) de chaque point à l'instant 6 s.

### Archétypes de composition

Dans une collection, la variété se joue d'abord sur la silhouette et la mise en page, avant le lieu ou la palette. Choisir un archétype par diorama et ne pas le répéter plus de deux ou trois fois.

| Archétype | Mise en scène | Caméra indicative |
|---|---|---|
| île | relief en bosse entouré d'eau, sujet au sommet | pitch 38–42, fov 24 |
| île volante | rocher suspendu dont on voit le dessous, ciel tout autour, nuages en bas | pitch 18–28, `sky` |
| socle | maquette sur un socle aux bords taillés (tranche de terrain en couches), fond uni | pitch 30–38, fond sombre |
| plongée | vue presque verticale : motifs de toits, de glace, de champs ; ombres courtes | pitch 65–80 |
| contre-plongée | caméra basse, le sujet monte vers le ciel | pitch 8–15, `target` haut, `sky` |
| horizon | ciel dégradé sur le tiers haut, silhouettes sur l'horizon | pitch 12–22, `sky` |
| rasante | au ras de l'eau ou du sol, la profondeur vient du brouillard | pitch 15–25, `fog` |
| rue | perspective le long d'une rue ou d'un canal, façades des deux côtés | `yaw` dans l'axe de la rue, pitch 25–35 |
| tour | sujet vertical : on plonge le long de la hauteur, le sol loin en bas | pitch 50–70, fov 28–34 |
| coupe | bâtiment ou montagne coupé net, intérieur éclairé par des sources ponctuelles | pitch 15–30, face à la coupe |
| sous-marin | pas de sol de référence, surface ondulante au-dessus, rais de lumière | brouillard `density`, pitch 10–25 |
| vallée | fleuve ou fjord en diagonale qui fuit vers le fond, relief des deux côtés | pitch 25–35 |
| diagonale | sujet linéaire (voie ferrée, rempart, quai) en diagonale du cadre | `yaw` 35–55 |
| baie | baie en fer à cheval, la mer entre par un bord du cadre | pitch 35–45 |
| sous-bois | caméra sous les arbres, troncs du premier plan qui encadrent | pitch 15–25, troncs proches |
| tapis | motif qui remplit tout le cadre (terrasses, parcelles), sans horizon | pitch 45–60 |
| cratère | cuvette, ombres dures, ciel noir | pitch 35–50, pas de brouillard |
| falaise | paroi verticale face à la caméra, sujet accroché à la roche | pitch 5–20, `yaw` face à la paroi |
| sommet | pic qui sort d'une mer de nuages | pitch 25–35, nuages bas |
| iso | caméra orthographique, vue isométrique de jeu | `type: 'ortho'`, `height` |

## 3. Tilt-shift

- `tilt.focus` sur le sujet (0 = haut de l'écran). Bande nette `band` 0,13–0,18, transition `falloff` 0,22–0,28, `blur` 7–10 px CSS.
- Le flou doit toucher le haut ET le bas : c'est lui qui donne l'échelle miniature. Sans sujet net, l'effet devient une image ratée.

## 4. Lumière et profondeur

- Soleil rasant (`dir` y ≈ 0,6–1, x et z ≈ 0,5) pour des ombres longues qui détachent chaque objet. Ombres activées.
- Hémisphère : ciel froid, sol chaud. Pour la nuit : hémisphère bas (0,3–0,6), soleil-lune bleu faible, sources ponctuelles chaudes (feux, fenêtres `lit`, lanternes) qui font tout le travail.
- Profondeur : brouillard de la couleur du ciel ou de l'eau, choisi **dans la même famille de teinte** que ce qu'il recouvre (sinon la trame produit des gris boueux, voir `pitfalls.md`).
- Contraste de valeurs : un sujet clair sur fond sombre ou l'inverse. Vérifier l'affiche en niveaux de gris.

## 5. Couleurs

- Prendre les couleurs de la scène **dans la palette** (ou à mi-chemin entre deux couleurs voisines de la palette). La lumière module ; la trame mélange deux voisines.
- Une couleur d'accent rare (rouge, or) pour guider l'œil : bornes, lanternes, voiles, toits.
- Varier le sol par le bruit (`fbm2`) et la pente ; éviter les grands aplats uniformes.

## 6. Petites vies (au moins quatre, de natures différentes)

| Famille | Exemples |
|---|---|
| Éléments | vagues et écume, pluie, neige, brouillard qui passe, nuages, fumée, flammes, braises, feuilles |
| Végétal | arbres qui ondulent (`sway`), herbes, fleurs qui s'ouvrent |
| Animaux | chèvre qui broute, chien, chat sur un toit, mouettes, poissons, lucioles, papillons |
| Humains | pèlerin, pêcheur, marchand, enfants, sentinelle, forgeron |
| Machines | moulin, train, roue à aubes, ascenseur, grue, ballon, enseignes au néon |
| Lumières | fenêtres qui s'allument, phare, lampions, néons, éclairs |

- Chaque vie a son rythme (cycles entiers différents : 1, 2, 3, 5…), jamais tout synchronisé.
- Le mouvement est doux : `ease.inOutSine`, pauses, accélérations. Un marcheur s'arrête, se retourne, repart. Une chèvre ralentit pour brouter.
- Les pas suivent la distance parcourue (`pose(u * nombreDePas)` avec un nombre entier de pas par tour) : pas de glissade.

## 7. Échelle et lisibilité

- À 2 px de trame et `distance` 60–90, un humain de 1,5 unité fait 6–10 pixels : c'est la bonne taille d'une vie « à découvrir ». Le sujet principal fait 20–40 % de la largeur.
- Grouper les détails (un marché = étals serrés, pas d'éléments isolés partout).
- Silhouettes reconnaissables : cyprès effilés, toits à deux pans, voiles triangulaires.

## 8. Performance

- `K.bake(groupe)` pour tout le décor statique ; `tufts` (instancié) pour herbes et fleurs.
- Eau : `seg` × `seg` ≤ 30 000 sommets ; terrain ≤ 120 × 120.
- Ombres : `light.sun.area` juste assez grand pour la scène.

## 9. Vérifier

1. `node scripts/preview.mjs examples/xx.html` : affiche et planche sans navigateur (rendu 3D approché).
2. Regarder l'affiche : sujet net ? couleurs propres ? vies visibles ? hors champ cohérent ?
3. `node scripts/capture.mjs examples/xx.html --gif` dans un vrai navigateur : erreurs console, animation, images, GIF.
