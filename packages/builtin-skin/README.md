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

All four share one set of hitsounds. It is bass-led; the three sample sets
use the same basic hit; slider slides, slider whistles and drum slider ticks
are silent, and the countdown, fail and applause sounds are silent, as in most
skins. Every judgement, 300s included, has a visible image; hiding 300s is a
player setting.

The skins contain every osu!standard element the player uses (see
`test/elements.ts`, which the tests check every folder against), because the built-in skin is the fallback for anything a
user's skin lacks. Optional elements whose presence changes how other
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
