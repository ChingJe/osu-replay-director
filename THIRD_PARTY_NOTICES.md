# Third-party notices

osu-replay-director is distributed under the [MIT License](LICENSE). It
includes or depends on the third-party software listed below, each under its
own license. The full license texts ship with each package (in its
`node_modules` folder during development, and alongside the application in
release builds).

This file is kept up to date as dependencies are added; release builds will
include the complete license texts.

## Code ported from other projects

### osu! (osu!lazer)

- Source: <https://github.com/ppy/osu>
- License: MIT
- Copyright (c) ppy Pty Ltd <contact@ppy.sh>

Algorithms ported from osu!lazer (and its framework, osu!framework, same
copyright and licence: <https://github.com/ppy/osu-framework>). Each file
names its source in its header or next to the ported code.

| File                                             | Ported from                                                                                                                                                    |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/core/src/objects/path-approximator.ts` | osu!framework `PathApproximator`, `CircularArcProperties`                                                                                                      |
| `packages/core/src/objects/slider-path.ts`       | `SliderPath`; control point handling of `ConvertHitObjectParser`                                                                                               |
| `packages/core/src/objects/slider-events.ts`     | `Slider.ApplyDefaultsToSelf`, `LegacyRulesetExtensions.GetPrecisionAdjustedBeatLength`, `SliderEventGenerator`                                                 |
| `packages/core/src/objects/stacking.ts`          | `OsuBeatmapProcessor` (stacking)                                                                                                                               |
| `packages/core/src/objects/combo.ts`             | `OsuHitObject.UpdateComboInformation`; combo handling of the legacy hit object parser                                                                          |
| `packages/core/src/objects/timing.ts`            | timing point handling of `LegacyBeatmapDecoder`                                                                                                                |
| `packages/core/src/objects/process.ts`           | difficulty changes of `ModHardRock`, `OsuModHardRock`, `ModEasy`, `OsuModEasy`; HR's mirroring (`OsuHitObjectGenerationUtils.ReflectVerticallyAlongPlayfield`) |
| `packages/core/src/assist/assist.ts`             | `OsuModRelax` (playing stable's Relax replays)                                                                                                                 |
| `packages/core/src/rules/difficulty.ts`          | `IBeatmapDifficultyInfo.DifficultyRange`, `OsuHitObject`, `LegacyRulesetExtensions.CalculateScaleFromCircleSize`                                               |
| `packages/core/src/rules/stable/judgement.ts`    | `OsuHitWindows`                                                                                                                                                |
| `packages/core/src/rules/stable/scoring.ts`      | `LegacyRulesetExtensions.CalculateDifficultyPeppyStars`, `OsuLegacyScoreSimulator` (incl. `GetLegacyScoreMultiplier`)                                          |
| `packages/core/src/rules/stable/health.ts`       | structure of the drain rate search of `LegacyDrainingHealthProcessor`                                                                                          |
| `packages/core/src/rules/stable/spinner.ts`      | half-rotation requirement of `OsuLegacyScoreSimulator`                                                                                                         |
| `packages/core/src/replay/osr.ts`                | `.osr` layout of `LegacyScoreDecoder` and `LegacyScoreEncoder`                                                                                                 |
| `packages/core/src/replay/reader.ts`             | `SerializationReader`                                                                                                                                          |
| `packages/core/src/replay/frames.ts`             | frame decoding and corrections of `LegacyScoreDecoder.readLegacyReplay`; button bits of `LegacyReplayFrame`                                                    |
| `packages/core/src/replay/legacy-mods.ts`        | `LegacyMods`, `OsuRuleset.ConvertFromLegacyMods`, `Ruleset.ConvertToLegacyMods`, `APIMod`                                                                      |
| `packages/core/src/replay/lazer-info.ts`         | `LegacyReplaySoloScoreInfo`                                                                                                                                    |
| `packages/web/src/render/anim/*.ts`              | animation timings of the legacy skin components (`LegacyFollowCircle`, `FollowCircle`, judgements, hit circles); osu!framework's `OutElasticHalf` easing       |
| `packages/web/src/render/hud/score-layout.ts`    | HUD layout of `LegacyScoreCounter`, `LegacyAccuracyCounter` and `LegacySkin`                                                                                   |
| `packages/web/src/render/hud/progress.ts`        | `LegacySongProgress` and its placement in `LegacySkin`                                                                                                         |
| `packages/web/src/render/hud/health.ts`          | fill and marker positions of `LegacyHealthDisplay`                                                                                                             |
| `packages/web/src/render/sprite-text.ts`         | fixed-width digits of the legacy sprite text (`FixedWidthReferenceCharacter`)                                                                                  |
| `packages/web/src/render/views/spinner-view.ts`  | spinner layout of `LegacySpinner`                                                                                                                              |
| `packages/web/src/play/flashlight.ts`            | `ModFlashlight`, `OsuModFlashlight` (size, follow delay, slider dim); break time of `BreakTracker`                                                             |
| `packages/web/src/render/flashlight.ts`          | the circular flashlight's shape (`ModFlashlight`, `OsuModFlashlight`)                                                                                          |
| `packages/web/src/play/song-progress.ts`         | progress of `SongProgress`                                                                                                                                     |
| `packages/web/src/play/sounds.ts`                | spinner spin sound pitch constants of `DrawableSpinner`                                                                                                        |
| `packages/web/src/render/skin-textures.ts`       | whether a skin provides a font (`LegacySkinExtensions.HasFont`)                                                                                                |

```
MIT License

Copyright (c) ppy Pty Ltd <contact@ppy.sh>.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Icons

### Lucide

- Source: <https://lucide.dev>
- License: ISC
- Used in: `packages/web/src/ui/icons.ts` (the path data of the icons the
  application uses)

```
ISC License

Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2022 as part
of Feather (MIT). All other copyright (c) for Lucide are held by Lucide
Contributors 2022.

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS
OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER
TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
THIS SOFTWARE.
```

## Runtime dependencies

| Package                                                                     | Version | License                 | Copyright                                                                                                                 |
| --------------------------------------------------------------------------- | ------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| [Electron](https://github.com/electron/electron)                            | 44.5.1  | MIT                     | Copyright (c) Electron contributors; Copyright (c) 2013-2020 GitHub Inc.                                                  |
| [Chromium](https://www.chromium.org/) (bundled with Electron)               | —       | BSD-3-Clause and others | The Chromium Authors; see `LICENSES.chromium.html` in the Electron distribution                                           |
| [Node.js](https://nodejs.org/) (bundled with Electron)                      | —       | MIT and others          | Node.js contributors                                                                                                      |
| [pixi.js](https://github.com/pixijs/pixijs)                                 | 8.22.0  | MIT                     | Copyright (c) 2013-2023 Mathew Groves, Chad Engler                                                                        |
| [@pixi/colord](https://github.com/pixijs/colord)                            | 2.9.6   | MIT                     | Copyright (c) Vlad Shilov (the package ships no license file; MIT per its package.json)                                   |
| [@xmldom/xmldom](https://github.com/xmldom/xmldom)                          | 0.8.15  | MIT                     | Copyright 2019 - present Christopher J. Brody and other contributors; Copyright 2012 - 2017 @jindw and other contributors |
| [earcut](https://github.com/mapbox/earcut)                                  | 3.2.4   | ISC                     | Copyright (c) 2026, Mapbox                                                                                                |
| [eventemitter3](https://github.com/primus/eventemitter3)                    | 5.0.4   | MIT                     | Copyright (c) 2014 Arnout Kazemier                                                                                        |
| [gifuct-js](https://github.com/matt-way/gifuct-js)                          | 2.1.2   | MIT                     | Copyright (c) 2015 Matt Way                                                                                               |
| [js-binary-schema-parser](https://github.com/matt-way/jsBinarySchemaParser) | 2.0.3   | MIT                     | Copyright (c) 2015 Matt Way                                                                                               |
| [ismobilejs](https://github.com/kaimallea/isMobile)                         | 1.1.1   | MIT                     | Copyright (c) 2019 Kai Mallea                                                                                             |
| [parse-svg-path](https://github.com/jkroso/parse-svg-path)                  | 0.2.0   | MIT                     | Copyright (c) 2013 Jake Rosoman                                                                                           |
| [yauzl](https://github.com/thejoshwolfe/yauzl)                              | 3.4.0   | MIT                     | Copyright (c) 2014 Josh Wolfe                                                                                             |
| [pend](https://github.com/andrewrk/node-pend)                               | 1.2.0   | MIT                     | Copyright (c) 2014 Andrew Kelley                                                                                          |
| [tiny-lru](https://github.com/avoidwork/tiny-lru)                           | 11.4.7  | BSD-3-Clause            | Copyright (c) 2026, Jason Mulligan                                                                                        |
| [lzma1](https://github.com/xseman/lzma1)                                    | 0.4.0   | Apache-2.0              | Copyright Filip Seman (the package ships no NOTICE file)                                                                  |

Development-only tools (TypeScript, Vite, Vitest, esbuild, Playwright) are not
distributed with the application and are not listed.
