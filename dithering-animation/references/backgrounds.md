# Procédural et fonds de site

Un fond de site se regarde de loin, derrière un texte qu'on lit. Il doit être calme, lisible, léger, et il doit savoir se taire. Les exemples 56 à 67 (catégorie « Abstrait / fonds de site » de la galerie) en sont des modèles prêts à copier.

## Où placer l'animation

| Usage | Réglage | Exemple |
|---|---|---|
| Fond de toute la page | `backdrop: true` : fixé derrière le contenu, sans interface ; le pointeur est suivi sur toute la fenêtre | `67-page-gradient-maille.html`, `templates/page-background.html` |
| Héros ou section | `container: '#hero'`, `ui: false` ; ajouter `pointer: 'window'` si du contenu recouvre la scène | `templates/banner.html` |
| Page de démonstration | plein écran (défaut) | 56 à 66 |

Avec `container`, le moteur arrête de rendre la scène quand elle sort de l'écran (IntersectionObserver). Un `backdrop` couvre toujours la fenêtre : il tourne tant que l'onglet est visible.

## Ce que le moteur donne aux fonds

- **Intensité** : `intensity: 0.7` (0 à 1) rapproche toute l'image de la couleur la plus sombre de la palette, avant la trame : le contraste baisse sans sortir de la palette. Réglable sans toucher au code par `?intensite=0.6` dans l'URL, ou en direct par `Dither.pixels(spec).app.setIntensity(v)` (curseur de l'exemple 67).
- **Défilement** : `k.scroll.y` (px) et `k.scroll.p` (0 en haut de page, 1 en bas). Le lire dans `draw` pour changer l'heure, les couleurs ou décaler des couches en parallaxe.
- **Pointeur** : `k.pointer.{x, y, active}` (0..1). Toujours prévoir le cas `active === false` : l'animation doit être complète sans souris (téléphone, capture, mouvement réduit).
- **Mouvement réduit** : l'image se fige à l'instant `still` ; choisir un instant composé, pas un entre-deux.

## Règles d'un bon fond

1. **Mouvement lent** : boucles de 20 à 40 s, un ou deux tours ou cycles par boucle, rien qui clignote ni ne saute.
2. **Contraste bas là où l'on lit** : sujet décalé sur un côté (`cx = W * 0.6`), ou bords adoucis, ou intensité réduite ; les cartes de texte posées dessus ont un fond plein ou presque.
3. **Fondus entre couleurs voisines** : mélanger une *position sur un chemin de couleurs de la palette* (rose → pêche → crème → lilas → bleus), pas deux couleurs RVB lointaines. Le mélange orange + lilas se trame en grain qui grouille ; le chemin le trame entre deux voisines (exemple 67).
4. **Nets, jamais flous** : traits fins anticrénelés sur un pixel (créneau adouci, `clamp(cos(a) * k)`), courbes échantillonnées au pixel, pas de flou d'image. Agrandissement entier : `pixelSize` 3 ou 4.
5. **Léger** : moins de 10 ms par image en 1920 × 1080 sur un portable (mesurer avec `scripts/preview.mjs --view 1920x1080`), `fps: 30`, `pixelSize: 4` pour les calculs par pixel lourds.

## Procédural pur, fonction du temps

Le moteur exige `draw(g, t, k)` pur : même `t`, même image. Les simulations (réaction-diffusion, automates, attracteurs) n'avancent donc pas image par image ; on les calcule **une fois dans `setup`**, puis on les anime par une quantité périodique :

| Technique | Ce qu'on précalcule | Ce qui bouge avec `t` | Exemple |
|---|---|---|---|
| Lignes de courant | lignes régulièrement espacées d'un champ d'angles (graines sur grille, arrêt près d'une voisine) | de l'encre qui parcourt chaque ligne une fois par boucle, éteinte aux deux bouts | 56 |
| 3D logicielle | sommets, faces | rotations en tours entiers, tri des faces, ombrage par face | 57, 58 |
| Champ implicite (métaballes, SDF) | rien | centres sur des Lissajous à fréquences entières ; modelé tiré du gradient | 59 |
| Pavage (Truchet, Wang) | rien | chaque tuile pivote au passage d'une vague ; la tuile symétrique par demi-tour referme la boucle | 60 |
| Réaction-diffusion (Gray-Scott) | le champ final sur un tore (0,4 s) | seuil qui respire en vague, lumière rasante qui tourne, glissement d'une tuile par boucle | 61 |
| Automate cyclique | la phase de chaque cellule une fois le régime périodique atteint | la phase tourne : un front d'onde continu, lissé entre cellules | 62 |
| Interférences, moiré | rien | centres qui dérivent, anneaux qui s'écoulent d'un nombre entier par boucle | 63 |
| Terrain filaire | rien | relief en sinus périodique le long de la marche ; on avance d'une période par boucle ; horizon flottant pour cacher les crêtes | 64 |
| Attracteur étrange | une longue trajectoire (Runge-Kutta 4) | comètes également espacées qui avancent d'un intervalle par boucle, éteintes aux deux bouts | 65 |
| Courbes paramétrées (harmonographe, Lissajous) | rien | une phase fait un tour par boucle | 66 |
| Gradient maillé | rien | points de couleur sur des Lissajous ; défilement et pointeur | 67 |

Recalculer ce qui dépend de la taille (lignes de courant, fonds statiques) quand `k.w` ou `k.h` change, avec une clé `w + 'x' + h` : la fenêtre se redimensionne, l'image doit suivre.

## Pièges propres aux fonds

| Symptôme | Cause | Remède |
|---|---|---|
| Trame qui grouille en grain coloré | mélange de deux teintes éloignées absentes de la palette | interpoler une position sur un chemin de couleurs voisines |
| Moiré ou anneaux qui « fourmillent » | réseau plus fin que 8 pixels de trame | période ≥ `H / 12`, créneaux adoucis plutôt que sinus tramés |
| Bande nette au milieu d'un dégradé | dégradé qui passe exactement par une couleur de la palette sur une large zone | dégradé radial ou diagonal, ou ajouter une ondulation |
| Texte illisible par endroits | sujet clair derrière le texte | décaler le sujet, baisser `intensity`, carte de texte à fond plein |
| Valeur `NaN` ou index hors rampe | arrondi négatif infime (`-1e-14`) dans un calcul de couleur | borner avant `pow` et avant d'indexer une rampe (`Math.max(0, …)`) |
| Page qui rame sur téléphone | calcul par pixel sur 640 × 360 | `pixelSize: 4`, `fps: 30`, précalculer dans `setup` |
