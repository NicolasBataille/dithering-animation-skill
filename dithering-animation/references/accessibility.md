# Accessibilité

## Mouvement réduit (`prefers-reduced-motion`)

Le moteur le gère seul : si le système demande moins de mouvement, la scène s'affiche **figée** à l'instant `still` (par défaut 30 % de la période) et un bouton « ▶ ANIMER » permet de lancer l'animation volontairement. La barre de rendu reste utilisable.

- Choisir `still` comme une affiche : sujet en place, vies visibles, pas de flash. Vérifier avec `node scripts/preview.mjs` (l'affiche produite est l'image `still`).
- Pour un fond de page (`backdrop: true`), pas de bouton : le fond reste fixe, ce qui est le comportement attendu.
- Ne jamais redémarrer l'animation de force, ni contourner la préférence.

## Texte

- Titres et boutons de la page en police pixel avec `Dither.pixelText('h1, .btn')` : le texte d'origine reste dans un élément masqué visuellement (`.dk-sr`), lu par les lecteurs d'écran ; le canevas décoratif est `aria-hidden`.
- Le titre affiché par le moteur (`spec.title`) doublonne le `<title>` de la page : garder les deux cohérents.
- Les boutons de la barre de rendu ont un libellé (`aria-label`), un état (`aria-pressed`) et un raccourci clavier.
- Corps de texte d'une page à fond animé : police système **grasse** ou monospace, jamais un texte long en police pixel, et un panneau opaque derrière le texte (contraste ≥ 4,5:1).

## Contraste et couleur

- La trame mélange deux couleurs : le contraste réel d'un texte posé sur une zone tramée est celui de la couleur la plus défavorable du mélange. Poser le texte sur un aplat.
- Ne pas confier une information à la seule couleur (une jauge a aussi une longueur, un état a aussi une icône).
- Vérifier l'affiche en niveaux de gris : le sujet doit se détacher par la valeur.

## Photosensibilité

- Pas plus de trois flashs par seconde, jamais de grand aplat qui alterne clair et sombre (éclairs, néons, feux d'artifice) : étaler les éclairs (un ou deux par boucle), adoucir leur montée et leur descente, limiter leur surface.
- Le scintillement du rendu CRT est discret (quelques pour cent) ; ne pas l'augmenter.

## Clavier et pointeur

- Touches : `1`–`6` rendus, `A` algorithme, `P` palette, `Espace` pause, `H` masquer la barre. Elles sont ignorées quand le focus est dans un champ de saisie.
- Une scène interactive (pointeur) doit aussi vivre sans interaction : elle s'anime seule et réagit en plus au pointeur.
