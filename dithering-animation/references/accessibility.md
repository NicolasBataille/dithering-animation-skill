# Accessibility

## Reduced motion (`prefers-reduced-motion`)

The engine handles it on its own: if the system asks for less motion, the scene is shown **frozen** at the `still` instant (30 % of the period by default) and a play button starts the animation on request. The render bar stays usable.

- Choose `still` as you would a poster: subject in place, signs of life visible, no flash. Check with `node scripts/preview.mjs` (the poster it writes is the `still` image).
- For a page background (`backdrop: true`), no button: the background stays still, which is the expected behaviour.
- Never force the animation to restart, or work around the preference.

## Text

- Page headings and buttons in the pixel font with `Dither.pixelText('h1, .btn')`: the original text stays in a visually hidden element (`.dk-sr`) read by screen readers; the decorative canvas is `aria-hidden`.
- The title drawn by the engine (`spec.title`) duplicates the page `<title>`: keep the two consistent.
- The render bar buttons have a label (`aria-label`), a state (`aria-pressed`) and a keyboard shortcut.
- Body text on a page with an animated background: a **bold** system or monospace font, never long text in the pixel font, and an opaque panel behind the text (contrast ≥ 4.5:1).

## Contrast and colour

- Dithering mixes two colours: the real contrast of text over a dithered area is that of the least favourable colour in the mix. Put text on a flat colour.
- Don't carry information by colour alone (a gauge also has a length, a state also has an icon).
- Check the poster in greyscale: the subject should stand out by value.

## Photosensitivity

- No more than three flashes per second, never a large area alternating light and dark (lightning, neon, fireworks): spread the flashes out (one or two per loop), soften their rise and fall, limit their area.
- The flicker of the CRT render is slight (a few per cent); don't increase it.

## Keyboard and pointer

- Keys: `1`–`6` render modes, `A` algorithm, `P` palette, `Space` pause, `H` hide the bar. They are ignored while focus is in a text field.
- An interactive scene (pointer) must also live without interaction: it animates on its own and reacts to the pointer on top of that.
