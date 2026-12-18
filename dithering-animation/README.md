# dithering-animation

Skill pour produire vite des animations en dithering soignées : dioramas 3D vivants en tilt-shift (façon maquette), scènes 2D en pixel art, fonds de page et bannières. Des pages HTML autonomes qui bouclent sans raccord, s'ouvrent en `file://` et n'appellent aucune ressource externe.

- **Moteur** `engine/dither.js` : six rendus commutables à chaud (DITHER, HALFTONE CMJN, CRT, BRAILLE, BLOCS, ASCII), sept algorithmes (Bayer 8/4/2, bruit bleu, Floyd-Steinberg, Atkinson, aucun), 37 palettes, tilt-shift, police pixel, mouvement réduit géré.
- **Kit 3D** `engine/scene-kit.js` : relief, eau animée, végétation, architecture, personnages et animaux articulés, feu, fumée, particules, chemins.
- **67 exemples** dont 32 dioramas tous différents et 12 fonds abstraits pour site (procédural, géométrie 2D et 3D), une galerie (`index.html`), un catalogue (`CATALOG.md`), 4 gabarits.
- **Outils** sans dépendance : aperçus et planche sans navigateur, tests, capture dans un vrai navigateur, compilation des shaders.

Le mode d'emploi pour l'agent est `SKILL.md` ; les détails sont dans `references/`.

## Installer

Le skill est un dossier autonome : `SKILL.md` à la racine, le reste à côté. Rien à compiler, rien à installer pour s'en servir.

### Claude Code

Copier (ou lier) le dossier dans un répertoire de skills :

```sh
# pour soi, dans tous les projets
cp -R dithering-animation ~/.claude/skills/
# ou pour un projet, partagé avec l'équipe via le dépôt
cp -R dithering-animation <projet>/.claude/skills/
```

Claude Code découvre le skill au démarrage d'une session et le charge quand une demande correspond à sa description (dithering, pixel art animé, diorama…) ; on peut aussi l'appeler par son nom, `/dithering-animation`. Mettre à jour = remplacer le dossier.

### Claude (application et Claude Design)

Compresser le dossier en ZIP (le dossier `dithering-animation/` à la racine de l'archive, `SKILL.md` dedans) puis l'ajouter depuis la page des skills des réglages de l'application. Le nom exact des menus dépend de la version de l'application ; un ZIP de skill standard suffit. Les pages produites s'ouvrent directement dans un navigateur ou un aperçu HTML.

```sh
cd .. && zip -r dithering-animation.zip dithering-animation -x '*/preview/*' '*/captures/*' '*/node_modules/*'
```

### Autres agents (Codex, Cursor, Gemini CLI, Copilot…)

Placer le dossier dans le dépôt et pointer l'agent vers `SKILL.md`, par exemple dans `AGENTS.md` :

```md
Pour toute animation en dithering, pixel art animé ou diorama tramé, suivre skills/dithering-animation/SKILL.md.
```

Tout est en JavaScript classique et en HTML : n'importe quel agent qui sait lire des fichiers et lancer Node peut s'en servir.

## Utiliser les outils

Node 18 ou plus, aucune dépendance à installer :

```sh
node scripts/preview.mjs                  # affiches, planches et mesure du mouvement de tous les exemples -> preview/
node scripts/preview.mjs examples/01-sanctuaire-egeen.html --gif --modes all   # + GIF de la boucle (pixels de l'affiche, < 10 Mo), six rendus
node scripts/preview.mjs examples/41-combat-jrpg.html --times 0.2,4.3,8.7     # planche des instants choisis (<exemple>.times.png)
node --test tests/                        # moteur, exemples (pureté, boucle, mouvement), navigateur simulé, galerie, capture
node scripts/docs.mjs                     # régénère CATALOG.md et la table des palettes
node scripts/check-shaders.mjs            # compile les shaders (macOS, ou glslangValidator s'il est installé)
```

La capture dans un vrai navigateur demande Playwright et un Chrome installé (ou Chromium de Playwright) :

```sh
npx playwright --version                  # vérifie que Playwright est disponible
node scripts/capture.mjs                  # exemples, gabarits, galerie -> captures/ (affiches, bandes, planches, report.json)
node scripts/capture.mjs examples/03-*.html --modes all --gif
```

Elle échoue (code 1) si une page a une erreur console ou une requête externe, ne démarre pas, ne tourne pas en temps réel ou ne change pas au fil de la boucle. Les aperçus sans navigateur rendent les scènes 2D exactement et approchent les dioramas 3D (rendu logiciel ; HALFTONE, CRT, BRAILLE, BLOCS et ASCII émulés) : la capture reste la référence.

Dans un bac à sable qui interdit les sockets locales (Claude Code avec `sandbox.network.allowLocalBinding` désactivé), Chrome ne peut pas créer le verrou de son profil : lancer la capture dans un terminal ordinaire.

## Fichiers

```
SKILL.md            mode d'emploi pour l'agent
README.md           ce fichier
CATALOG.md          catalogue des exemples (généré)
index.html          galerie
engine/             dither.js, scene-kit.js, vendor/three.min.js (+ licence)
templates/          diorama 3D, scène 2D, fond de page, bannière
examples/           67 pages + catalog.js
references/         API, composition, boucles, algorithmes, palettes, performance, accessibilité, pièges
scripts/            preview, capture, docs, check-shaders (+ lib/ : PNG, GIF, rendu logiciel, rendus émulés, planches, GLSL)
tests/              tests Node (node --test)
```

## Crédits et licences

- Moteur, kit, exemples et outils : licence MIT.
- Three.js r180 (licence MIT, `engine/vendor/three.LICENSE.txt`) : `engine/vendor/three.min.js` est le module `three@0.180.0` empaqueté avec esbuild au format IIFE (global `THREE`), minifié, pour fonctionner en `file://` sans module ES.
- Inspirations : le diorama TokensAgo v4 (sanctuaire grec tilt-shift, Bayer 8×8, 16 couleurs) et le skill `ascii-diorama` (miniatures tilt-shift en glyphes) ; Bayer (1973), Floyd et Steinberg (1976), Atkinson (MacPaint), Ulichney (bruit bleu), OKLab de Björn Ottosson.
- Police : bitmap 5×7 dessinée pour le moteur.
