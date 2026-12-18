# Boucles parfaites

Une animation qui boucle sans raccord se rejoue à l'infini sans qu'on voie la couture. Règle unique : **tout ce qui bouge est une fonction de `t`, périodique sur `period`**.

## Les règles

1. Jamais d'état accumulé (`x += vitesse * dt`) : calculer la position à partir de `t`. Le moteur peut sauter dans le temps (`seek`), la capture aussi.
2. Fréquences en **nombres entiers de cycles par période** : `L.sin(t, 3)` revient exactement, `Math.sin(t * 2)` non.
3. Le bruit boucle s'il est lu sur un cercle : `L.noise(t, seed, cycles)` ou `loopNoise(phase, seed)`.
4. Un déplacement sur un circuit fermé : `u = L.saw(t, n)` puis `K.follow(obj, chemin, u)`. Sur un trajet ouvert : aller-retour (`L.pingpong`) ou sortie hors champ et retour par l'autre côté.
5. Les cycles de marche : nombre entier de pas par tour (`Math.round(longueur / foulée)`).
6. Les rotations : tourner d'un angle qui laisse la forme identique (une roue à 12 rayons de couleurs alternées : 2/12 de tour par période).
7. Les défilements : décaler d'un multiple entier de la largeur du motif.
8. Les tirages aléatoires se font dans `build`/`setup` avec `k.rng` (graine fixe), jamais dans `update`/`draw`.

## Mouvement doux, jamais raide

- Remplacer les rampes linéaires par `ease.inOutSine` ou `L.wave` (départ et arrivée à vitesse nulle).
- Ajouter des pauses : un planning par tranches de phase (monter 0–40 %, prier 40–50 %, descendre 50–90 %, se retourner 90–100 %).
- Vitesse variable sur un circuit : `u = ph + sin(2π·2·ph)·0,9/(2π·2)` ralentit deux fois par tour (la dérivée reste positive) ; mettre l'animation des pattes à l'échelle de la vitesse.
- Superposer deux fréquences voisines (`L.sin(t, 3) + 0.4 * L.sin(t, 5)`) pour casser la régularité.
- Les rythmes des différentes vies sont premiers entre eux (1, 2, 3, 5, 7) : l'œil ne voit jamais la boucle.

## Choisir la période

| Usage | Période |
|---|---|
| fond de page, bannière | 8–16 s |
| diorama | 16–30 s |
| GIF à partager | 4–8 s (moins d'images) |

## Vérifier

- `t = 0` et `t = period` donnent exactement la même image (test automatique : `node --test tests/`).
- Mouvement entre deux instants : `scripts/preview.mjs` et `scripts/capture.mjs` le mesurent.
