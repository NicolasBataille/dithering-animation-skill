# Palettes

Une palette fait la moitié du style. Le moteur en fournit 37 ; la trame mélange deux couleurs voisines de la palette pour tout ce qui tombe entre elles.

![Les 37 palettes](palettes.png)

## Choisir

- **Partir de l'humeur et de l'heure**, pas du sujet : une même forge est `braise` le soir, `vapeur` en gravure, `macintosh` en 1 bit.
- **Une rampe par matière** : 3 à 5 valeurs d'une même teinte (eau, herbe, pierre). La trame fond les nuances voisines d'une rampe en dégradé continu ; entre deux rampes éloignées elle se fait plus franche.
- **Un quasi-noir et un quasi-blanc** pour le contraste, **un accent rare** (rouge, or, magenta) pour guider l'œil.
- **Des gris** si la scène a de la pierre ou du marbre à l'ombre ; sans eux, une ombre grise se trame en deux teintes. Le moteur refuse les paires complémentaires (bleu + ocre) mais ne peut pas inventer un gris absent.
- **Changer à chaud** : touche `P` ou `?palette=nom` dans l'URL pour essayer la scène dans d'autres palettes.

## Créer la sienne

```js
Dither.diorama({ palette: ['#0b1026', '#234f7a', '#4fb3c8', '#f4efe1', '#a8875a', '#5c7a3a', '#c0392b'], … });
// ou, réutilisable et nommée (2 à 32 couleurs) :
Dither.addPalette('maison', ['#101018', '#2b3a55', '#5f7fa0', '#c8d4dc', '#f2efe6', '#b5653a'], 'Maison');
```

Vérifier avec `node scripts/preview.mjs page.html` : une zone qui « grouille » de deux teintes étrangères signale une couleur de scène absente de la palette (voir `pitfalls.md`).

## Les palettes

| Nom | Libellé | Couleurs | Pour |
|---|---|---|---|
<!-- palettes:début (généré par scripts/docs.mjs) -->
| `mediterranee` | Méditerranée | 16 : `#0b1026` `#1c2a4a` `#234f7a` `#2f7fa6` `#4fb3c8` `#a8e0e0` `#f4efe1` `#d9c6a0` `#a8875a` `#6b4a33` `#3b2a22` `#2e4a2b` `#5c7a3a` `#9bb05a` `#c0392b` `#e8b04a` | mer Égée, marbre, oliviers ; été, midi |
| `gameboy` | Game Boy | 4 : `#0f380f` `#306230` `#8bac0f` `#9bbc0f` | quatre verts de console portable ; 160×144, scènes 2D rétro |
| `pico8` | PICO-8 | 16 : `#000000` `#1d2b53` `#7e2553` `#008751` `#ab5236` `#5f574f` `#c2c3c7` `#fff1e8` `#ff004d` `#ffa300` `#ffec27` `#00e436` `#29adff` `#83769c` `#ff77a8` `#ffccaa` | console imaginaire PICO-8 ; arcade, couleurs vives |
| `nuit` | Nuit | 16 : `#04050d` `#0b1029` `#141d45` `#1f2e63` `#2d4682` `#46659f` `#6e8fbf` `#a9c1de` `#e4ecf5` `#f7d98b` `#e8a33d` `#b8642b` `#6b2f2a` `#2a3b33` `#3f5c4b` `#7a8f6a` | bleus nocturnes, lune, fenêtres chaudes |
| `desert` | Désert | 16 : `#1b0f0b` `#3d2016` `#6b3a20` `#9c5a2c` `#c7833c` `#e2ac5a` `#f1cf8b` `#fbedc7` `#fffaf0` `#9cc3d5` `#5e8fae` `#35546f` `#6f7d3a` `#475226` `#a3402b` `#e06d3b` | sable, ocres, ciel chaud ; souks, dunes |
| `neige` | Neige | 16 : `#0a0f1a` `#17233a` `#2a3d5e` `#40618c` `#6589b5` `#94b4d6` `#c6daee` `#eef5fc` `#ffffff` `#3b2a20` `#6e4b32` `#a8794e` `#263d30` `#41614b` `#b23a32` `#e7b65a` | blancs bleutés, sapins, lumières chaudes ; hiver |
| `ff` | Cristal (FF) | 16 : `#05051a` `#0d0f3a` `#18216b` `#2537a3` `#3a5ad1` `#6f8ff0` `#b6c9ff` `#ffffff` `#fff0a8` `#f2c14e` `#c47f2a` `#7a4219` `#3d1f12` `#8c1f3b` `#d64b6a` `#7fe0c4` | bleus profonds, or et magenta de cristal ; aventure façon JRPG |
| `cyberpunk` | Cyberpunk | 16 : `#06020d` `#120626` `#240b45` `#3d0f6b` `#6a148f` `#a41fb0` `#ff2bd6` `#ff8ae6` `#2bf5ff` `#0aa8d6` `#0b5e8a` `#142c57` `#f9f871` `#ff9d2b` `#ff3860` `#e8e8ff` | magenta, cyan, violet ; néons, nuit pluvieuse |
| `automne` | Automne | 16 : `#140b07` `#2e1710` `#4f2614` `#7a3a17` `#a8541c` `#d0782a` `#eba443` `#f6d07c` `#fff3d6` `#5b6b2e` `#3a4720` `#8c8f3c` `#7d2f22` `#b5452d` `#566d8c` `#a7b9c9` | roux, ocres, verts passés ; fermes, forêts |
| `printemps` | Printemps | 16 : `#1a1420` `#3a2a3e` `#5e4560` `#8c6d86` `#c49bb5` `#f2c4d6` `#ffe4ee` `#fffaf7` `#3e5c3a` `#5f8a4a` `#97bd6a` `#d4e59b` `#5b4636` `#8f6f52` `#6fa3c7` `#c7e2f0` | verts tendres, roses, ciel pâle ; pastels |
| `abysses` | Abysses | 16 : `#01040d` `#021025` `#04203f` `#073059` `#0b4878` `#106a96` `#1a92b5` `#3fc0d0` `#8de8e0` `#e0fff8` `#ff7b5c` `#ff4d6d` `#ffd166` `#7b3fa0` `#2b8a5e` `#5fd38d` | bleus profonds, cyan, corail ; sous-marin |
| `volcan` | Volcan | 16 : `#070302` `#1a0805` `#3a0f08` `#62160b` `#931f0d` `#c4320f` `#ec5a14` `#ff8c1a` `#ffc23d` `#fff07a` `#3d3d45` `#5c5a62` `#85828a` `#2d3b2a` `#4e6b3a` `#d8d2c8` | noirs, rouges, orangés ; lave |
| `aurore` | Aurore boréale | 16 : `#02040a` `#061226` `#0b2340` `#123a5e` `#1b5c7d` `#20898f` `#35c495` `#8ff0a4` `#e3ffd6` `#ffffff` `#9a7bd6` `#5b3f9e` `#e86fb2` `#b6c7dd` `#6f86a6` `#3a4e6e` | nuit polaire, verts et violets d'aurore |
| `foret` | Forêt enchantée | 16 : `#03080a` `#08161a` `#0f2622` `#183b2c` `#24543a` `#357046` `#4f8f52` `#7db35e` `#c1d97a` `#f0f5c4` `#2be0d0` `#a43ee0` `#ff7ad9` `#f5d76e` `#5a3b2e` `#8c6247` | verts profonds, champignons lumineux ; féerie |
| `orage` | Orage | 16 : `#030507` `#0b1117` `#151f29` `#22303d` `#334555` `#4a5e70` `#67798a` `#8b9aa8` `#b8c3cc` `#e6ecf0` `#fff6b0` `#ffe14a` `#1d3b3a` `#2f5c58` `#a33a2a` `#d9822b` | gris bleus, éclairs jaunes ; tempête |
| `braise` | Braise | 16 : `#050202` `#170605` `#2e0b07` `#4d130a` `#75200c` `#a3300e` `#d1480f` `#f26b16` `#ff9a2e` `#ffc861` `#fff0a6` `#3b3533` `#5e5552` `#8a7d76` `#2a2f3d` `#495266` | noirs chauds, orangés, rouges ; feu, forge |
| `cga` | CGA | 4 : `#000000` `#55ffff` `#ff55ff` `#ffffff` | quatre couleurs CGA ; PC des années 1980 |
| `macintosh` | 1 bit | 2 : `#101010` `#f4f1e8` | noir et blanc ; tout passe par les motifs de trame |
| `vapeur` | Vapeur (sépia) | 16 : `#120c08` `#2a1d14` `#44301f` `#5f442b` `#7c5b39` `#9b7449` `#b98f5c` `#d4ad78` `#ead0a0` `#f8edd5` `#4c5a5c` `#6f8183` `#9fb0ad` `#7a2e22` `#b0543a` `#e0b04a` | sépia ; XIXe siècle, gravure, halftone |
| `phosphore` | Phosphore vert | 10 : `#000a02` `#012106` `#03390c` `#065215` `#0a6e1f` `#13912c` `#25b53b` `#4cd85a` `#8ff58e` `#d8ffd0` | verts de phosphore ; terminal, CRT |
| `tropique` | Tropique | 16 : `#100a1f` `#2b1440` `#4f1d57` `#7d2861` `#b53a62` `#e2585b` `#f88a52` `#ffbf5e` `#ffe8a3` `#fff8e1` `#1f6f8b` `#2aa5b5` `#6fd6c8` `#1f4d3a` `#2f7a4a` `#5fb85e` | turquoise, sable, couchant ; Caraïbes |
| `jungle` | Jungle | 16 : `#030a05` `#0a1a0c` `#142e14` `#1f451c` `#2c5e25` `#3f7a2e` `#5b9937` `#86b842` `#bad35e` `#eef0a0` `#6b5a3a` `#968058` `#c2b08a` `#2b6f8c` `#e24a3b` `#f2c037` | verts saturés, pierre moussue, aras |
| `lune` | Lune | 16 : `#020204` `#0b0c12` `#181a24` `#2a2d3a` `#414553` `#5d6170` `#80848f` `#a8abb3` `#d2d4d8` `#f5f5f5` `#1d3f8c` `#3b74d6` `#7fb2ff` `#2f8a4f` `#ff5a3c` `#ffc845` | gris lunaires, noir, Terre bleue ; espace |
| `riziere` | Rizière | 16 : `#0e0a08` `#2a1d12` `#4a3620` `#6d5230` `#94723d` `#bf9a4d` `#e6c46a` `#f9e8a8` `#fff8e0` `#2c4a2e` `#467045` `#6f9a55` `#a5c46a` `#5d8aa8` `#9cc4d6` `#d97a4a` | verts d'eau, terre, ciel humide |
| `kermesse` | Kermesse | 16 : `#05030b` `#130b26` `#24154a` `#3a2470` `#583a8f` `#2d6bd0` `#5fb7ff` `#c6ecff` `#fffbe8` `#ffe066` `#ffa23a` `#ff5c3a` `#e0245e` `#9c1f5f` `#3cd07a` `#1b7a4a` | nuit violette, ampoules, néons ; fête foraine |
| `himalaya` | Himalaya | 16 : `#070a12` `#151d30` `#26334f` `#3b4d70` `#5a7096` `#8299bd` `#b4c6de` `#e8eff8` `#ffffff` `#8a2f2a` `#c9472f` `#e8a03a` `#f2d27a` `#3a5a3e` `#5f8458` `#6b4a35` | neiges, ocres, rouge de monastère, ciel cobalt |
| `acier` | Acier art déco | 16 : `#0a0b0f` `#1a1d26` `#2c313f` `#434b5e` `#5f6a80` `#8591a6` `#b3bccb` `#e1e5ec` `#fffdf6` `#4a3a1f` `#7d6233` `#b39047` `#e0c26a` `#a33b2b` `#3e6b8a` `#8fb7d1` | gris acier, laiton, ciel art déco |
| `marais` | Marais | 16 : `#04070a` `#0b1412` `#14231d` `#1f3528` `#2f4a33` `#466441` `#678252` `#94a366` `#c9c78a` `#f0e7b5` `#ffd56a` `#f59a3c` `#7a4a8c` `#3b2c4f` `#5b6d7d` `#a3b3b8` | verts olive, brume, lucioles ; bayou |
| `nil` | Nil | 16 : `#160c06` `#33200f` `#5a3a1a` `#875a26` `#b58038` `#d9a954` `#efcd85` `#fbecc2` `#2a6f8f` `#4aa3bf` `#9fd6de` `#2f5a2a` `#5a8a3a` `#9c2f24` `#2a2560` `#e8e0d0` | sable, turquoise, or ; Égypte antique |
| `tulipes` | Tulipes | 16 : `#0c1016` `#1f2b38` `#3a5068` `#5e7d99` `#93b3cc` `#d2e4f0` `#ffffff` `#2e4a24` `#4d7536` `#7eaa4a` `#c3dd7a` `#e8263b` `#ff7a3d` `#ffd23f` `#b8467c` `#6d4c3a` | rouges, jaunes, verts francs ; champs, pétales |
| `pluie` | Pluie (ame) | 16 : `#06080b` `#0e1519` `#18242a` `#24353b` `#344a4f` `#4b6466` `#6b8582` `#97aca4` `#cbd6cc` `#f3f1e6` `#ffd98a` `#f2a33c` `#d2622a` `#8f2f24` `#3b4f6b` `#6d86a8` | gris bleus, lanternes chaudes ; averse |
| `banquise` | Banquise | 16 : `#06101c` `#0e2238` `#1b3d5e` `#2d5f88` `#4a86b3` `#78b0d6` `#aed6ef` `#dff0fb` `#ffffff` `#1a1a24` `#3c3f4f` `#6b6f80` `#e8743b` `#f2b33d` `#8f3b2f` `#3c8f8a` | bleus glacés, orange de base polaire |
| `brume` | Brume du matin | 16 : `#121820` `#232d38` `#38444f` `#4f5c66` `#6b7880` `#8b979c` `#adb7b8` `#cfd6d3` `#eef0ea` `#f4d9c6` `#e8b49a` `#c46a4f` `#9e3b2e` `#f2c94c` `#2f4a5c` `#5b7f8f` | gris doux, rouge des cabanes ; port à l'aube |
| `venise` | Venise | 16 : `#140c10` `#2b1a1f` `#4a2c2c` `#73423a` `#a35d45` `#cf8657` `#e8b77d` `#f6e3c2` `#fffaf0` `#123c40` `#1f6466` `#3d9690` `#8cc7b8` `#7a1f2e` `#c4a14a` `#3b3f6e` | ocres, rouges, eau verte ; canaux |
| `mine` | Mine naine | 16 : `#050406` `#120e10` `#221b1c` `#382d2a` `#54443a` `#76604c` `#9c8263` `#c9ab80` `#f0dcb0` `#ff6a1a` `#ffae3d` `#ffe38a` `#2bd4e0` `#1b7f9e` `#7a3fbf` `#3b5c3a` | noirs, lave orange, cristaux cyan ; souterrain |
| `fjord` | Soleil de minuit | 16 : `#0a0f1a` `#16233a` `#24375a` `#3a4f7a` `#5c6f96` `#8d97b3` `#c3c3d3` `#f3ecec` `#ffd9a0` `#ffb070` `#f27f5b` `#c95a5a` `#1d4a48` `#2f7069` `#6a4a3a` `#e8c25a` | soleil de minuit rose et or, bleus froids |
| `serre` | Serre | 16 : `#08100c` `#102418` `#1b3a26` `#285536` `#3a7448` `#56955a` `#86ba6e` `#c4e09a` `#f2f8e8` `#a8dcd8` `#5fb5c0` `#e4e9ec` `#b85a3c` `#e07a9a` `#f2c94c` `#6a3f8c` | verts de serre, verre, rose ; botanique |
<!-- palettes:fin -->
