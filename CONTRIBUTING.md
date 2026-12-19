# Contributing

Issues and pull requests are welcome, especially new examples and palettes.

Before opening a pull request, run from `dithering-animation/`:

```sh
node --test tests/*.test.mjs
node scripts/check-shaders.mjs
```

and from the repository root:

```sh
node --test tools/*.test.mjs
node tools/build-site.mjs --check
node tools/check-links.mjs
```

A new example needs:

- a page in `dithering-animation/examples/` named `NN-short-name.html`, built on the engine with no external request;
- an entry in `examples/catalog.js`, then `node scripts/docs.mjs` to regenerate `CATALOG.md`;
- an animation that is a pure function of `t` and loops on its `period` (the tests check both);
- a still poster in `docs/captures/` (the gallery card plays the page itself over it): `node tools/gallery-posters.mjs NN-short-name` makes it, and with no argument rebuilds them all (needs ffmpeg);
- `node tools/build-site.mjs` to refresh the demo site in `docs/`.

The skill, its examples and the site are written in English.
