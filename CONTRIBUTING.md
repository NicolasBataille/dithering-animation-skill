# Contributing

Issues and pull requests are welcome, especially new examples and palettes.

Before opening a pull request, run from `dithering-animation/`:

```sh
node --test tests/
node scripts/check-shaders.mjs
```

and from the repository root:

```sh
node tools/build-site.mjs
node tools/check-links.mjs
```

A new example needs:

- a page in `dithering-animation/examples/` named `NN-short-name.html`, built on the engine with no external request;
- an entry in `examples/catalog.js`, then `node scripts/docs.mjs` to regenerate `CATALOG.md`;
- an animation that is a pure function of `t` and loops on its `period` (the tests check both);
- a thumbnail in `assets/thumbs/` (480×270 PNG), for instance from `node scripts/preview.mjs examples/NN-short-name.html`.

The skill's text is in French. Write in French or English, whichever you prefer.
