# Algorithmes de trame et rendus

Le moteur rend la scène en couleurs continues (HDR linéaire), applique le tilt-shift et l'étalonnage, puis l'un des six rendus. Le rendu DITHER ramène chaque pixel à la palette avec l'un des sept algorithmes. Tout se change à chaud : touches `1`–`6` (rendu) et `A` (algorithme), ou `?mode=` et `?algo=` dans l'URL.

## Algorithmes (rendu DITHER)

| Algorithme | Principe | Rendu | Pour |
|---|---|---|---|
| `bayer8` (défaut) | seuil ordonné, matrice 8×8 : 64 niveaux | trame fine et régulière, dégradés doux | animation, dioramas, tout ce qui bouge |
| `bayer4` | matrice 4×4 : 16 niveaux | croisillons plus marqués, aspect « machine » | 1 bit, 4 couleurs, Game Boy, rétro franc |
| `bayer2` | matrice 2×2 : 4 niveaux | damier grossier | très petites résolutions, effet affiche |
| `blue` | seuil sur un bruit bleu 64×64 (construit au démarrage, méthode void-and-cluster) | grain organique sans motif répété | nuit, brume, féerie, matières naturelles |
| `floyd` | diffusion d'erreur Floyd-Steinberg en serpentin (85 % de l'erreur, moins de pixels parasites) | le plus fidèle en image fixe | affiches, captures fixes |
| `atkinson` | diffusion à six voisins, ne transmet que 6/8 de l'erreur | contrasté, blancs et noirs francs, look Macintosh | 1 bit, gravure, images fixes |
| `none` | couleur de palette la plus proche, sans trame | aplats | vérifier une palette, style « flat » |

Les seuils ordonnés (Bayer, bruit bleu) sont **stables dans le temps** : un pixel immobile garde sa couleur, seule la matière qui bouge change. La diffusion d'erreur redistribue toute l'image à chaque frame et fait « grouiller » la trame : à réserver aux images fixes (le moteur la calcule sur le CPU).

### Appariement des couleurs (OKLab)

Pour chaque couleur, le moteur choisit la couleur de palette la plus proche et une **partenaire** vers laquelle la couleur s'écarte, puis la proportion du mélange ; le seuil (Bayer ou bruit bleu) décide pixel par pixel. Les distances se mesurent en OKLab (perceptuel), chroma pondérée ×1,6 pour préférer des nuances d'une même teinte.

- **Pénalité de contraste** (`penalty`, 0,3) : une paire très contrastée ne sert que si le mélange l'exige vraiment ; plus bas = plus de trame, plus haut = plus d'aplats.
- **Garde de teinte** : une couleur franche ne se trame jamais avec une teinte à plus de ~70° ; deux teintes opposées (bleu et ocre, rouge et vert) ne forment jamais une paire. C'est ce qui évite les gris boueux.
- **Fondu** : entre deux nuances d'une même teinte, la trame commence dès quelques points (dégradés continus) ; entre couleurs éloignées, il faut un mélange réel (pas de points isolés).
- **Aplats exacts** : une couleur exactement prise dans la palette (pixel art dessiné avec `k.pal(i)`) reste un aplat, sans un point de la voisine.

La même règle tourne en GLSL (navigateur) et en JavaScript (table de 32 768 entrées pour le CPU) : les deux chemins donnent la même image.

## Rendus

| Rendu | Touche | Principe | Réglages (`spec`) |
|---|---|---|---|
| DITHER | `1` | trame à la palette, gros pixels nets (`pixelSize` px CSS, 2 par défaut en 3D, 3 en 2D) | `dither`, `pixelSize`, `palette`, `penalty` |
| HALFTONE | `2` | quatre trames CMJN tournées (C 15°, M 75°, J 0°, N 45°), points dont la surface suit l'encre, sur papier crème grainé | `halftoneCell` |
| CRT | `3` | faisceau gaussien par ligne (plus épais sur les clairs), masque RVB à triades, halo (bloom), courbure, vignettage, léger scintillement | `crtPixel` |
| BRAILLE | `4` | caractères braille 2×4 : chaque point s'allume selon la luminance et la trame, couleur de palette, fond sombre | `braillePitch` |
| BLOCS | `5` | demi-blocs (▀▄) : deux pixels verticaux par cellule, couleurs de palette | `block` |
| ASCII | `6` | glyphes choisis par la luminance, colorés à la palette | (taille de cellule automatique) |

Tous les rendus partent de la même image tilt-shiftée : une scène pensée pour DITHER reste lisible dans les autres. Les dioramas très sombres gagnent à monter `grade.exposure` pour les rendus BRAILLE et ASCII.

## Tilt-shift

Flou de profondeur de champ simulé en espace écran : une bande nette horizontale (`focus`, `band`), une transition (`falloff`), un flou disque à 28 échantillons (angle d'or) dont le rayon croît avec l'écart à la bande (`blur`, en px CSS). Appliqué avant la trame : la trame elle-même reste nette, seule l'image floute. C'est lui qui donne l'échelle « maquette ».

## Étalonnage

`grade: { exposure, contrast, saturation, strength }`, appliqué avant la trame : exposition, compression douce des hautes lumières (au-delà de 0,8, en 3D), passage en sRGB, contraste, saturation. `strength` < 1 adoucit la trame (moins de mélange).
