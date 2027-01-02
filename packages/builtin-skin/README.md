# @ord/builtin-skin

The skins that ship with osu-replay-director: the generator and the files it
produces. Everything here is original work of this project, drawn and
synthesised by code, and covered by the repository's MIT license.

The application serves each skin from `skins/<style>/` at
`ord://builtin/skins/<style>/<file>` (library id `builtin:<style>`). Each folder is an ordinary osu! skin
(`skin.ini`, `@2x` PNG images, WAV sounds), so users can copy and modify it.

## Styles

| Folder            | Look                                               | Combo colours |
| ----------------- | -------------------------------------------------- | ------------- |
| `clean` (default) | Dark circles with white rims                       | Cool          |
| `flat`            | Circles filled with the combo colour, bold numbers | Warm          |
| `neon`            | See-through circles with glowing outlines          | Vivid         |
| `line`            | Thin outlines only                                 | Mono          |

All four share one set of hitsounds. It is bass-led, and the three sample
sets use the same basic hit. Slider slides, slider whistles, drum slider ticks
and the countdown, fail and applause sounds are silent, as in most skins.
Every judgement, 300s included, has a visible image; hiding 300s is a player
setting.

The skins contain every osu!standard element the player uses (the list is in
`test/elements.ts`, and the tests check each folder against it), because the
built-in skin is the fallback for anything a user's skin lacks. Optional elements whose presence changes how other
elements are drawn (`sliderstartcircle`, `spinner-background`, `cursormiddle`,
`scorebar-ki`, `scorebar-marker`, ...) are left out on purpose, so that a
fallback copy never switches that behaviour on for a user's skin.

`sliderendcircle` and `sliderendcircleoverlay` are included as fully
transparent images, which hides the circle on slider tails and repeats (a
repeat shows only its reverse arrow). The player takes them only from the skin
that `hitcircle` comes from, so a user's skin with its own hit circle keeps
drawing its tails as before.

## Regenerating

```sh
npm run generate -w @ord/builtin-skin           # every style
npm run generate -w @ord/builtin-skin -- neon   # one style
```

The generator runs in plain Node with no native packages:

- `src/raster.ts` rasterises shapes from signed distance functions with
  analytic anti-aliasing and Gaussian glows; `src/png.ts` writes the PNGs.
- `src/glyphs.ts` is a small stroke font for the digits and the few capital
  letters the skin needs, so no font files are involved.
- `src/audio.ts` synthesises the sounds sample by sample (oscillators with
  exponential glides, biquad-filtered noise, exponential envelopes) and writes
  16-bit PCM WAV files.

The output is deterministic. `manifest.json` records a SHA-256 of every file:
images are hashed by their decoded pixels, because compressed PNG bytes may
differ between zlib builds; other files are hashed as they are. The generator
leaves an image untouched when its pixels have not changed. The tests
regenerate every style and compare the result with the manifest and the
committed files, and validate each skin folder (required elements, image
sizes, WAV headers, `skin.ini`).

## Pictures of built-in styles

A built-in style is a file of the application's core; the pictures one is made of are drawn here,
by the code in `src/characters/`, and are not kept in the repository:

```sh
npm run build -w @ord/builtin-skin   # also a part of `npm run build`
```

It writes them to `dist/styles/<style>/images/`, and does nothing when they are there and neither
the code in `src/characters/` nor `src/png.ts` has changed since.

- `src/characters/drawing/` paints shapes made of curves, with gradients, clipping and blurs, each
  coloured by shares of named channels.
- `src/characters/horns/` is the drawing of Horns, a file per part.
- `src/characters/separate.ts` takes the drawing apart into one picture per channel. All are of one
  size, are white where the style tints them, and give the drawing back when they are laid over
  each other in the order `horns/pictures.ts` lists the channels.

`test/horns-pictures.json` records a SHA-256 of the pixels of every picture at a quarter of its
size, so that the pictures are the same on every system. After a change to the drawing:

```sh
node packages/builtin-skin/test/record-horns.ts
```
