# Third-party notices

osu-replay-director is distributed under the [MIT License](LICENSE). It
includes or depends on the third-party software listed below, each under its
own license. The full license texts ship with each package (in its
`node_modules` folder during development, and alongside the application in
release builds).

This file holds the complete license texts and is shipped with every release
build. A test compares the versions it lists with `package-lock.json` and
the helper's package versions, so an update that does not touch this file
fails the checks.

## Code ported from other projects

### osu! (osu!lazer)

- Source: <https://github.com/ppy/osu>
- License: MIT
- Copyright (c) ppy Pty Ltd <contact@ppy.sh>

Algorithms ported from osu!lazer (and its framework, osu!framework, same
copyright and licence: <https://github.com/ppy/osu-framework>). Each file
names its source in its header or next to the ported code.

| File                                                                                                                                                                                  | Ported from                                                                                                                                                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `packages/core/src/objects/path-approximator.ts`                                                                                                                                      | osu!framework `PathApproximator`, `CircularArcProperties`                                                                                                                                                                                  |
| `packages/core/src/objects/slider-path.ts`                                                                                                                                            | `SliderPath`; control point handling of `ConvertHitObjectParser`                                                                                                                                                                           |
| `packages/core/src/objects/slider-events.ts`                                                                                                                                          | `Slider.ApplyDefaultsToSelf`, `LegacyRulesetExtensions.GetPrecisionAdjustedBeatLength`, `SliderEventGenerator`                                                                                                                             |
| `packages/core/src/objects/stacking.ts`                                                                                                                                               | `OsuBeatmapProcessor` (stacking)                                                                                                                                                                                                           |
| `packages/core/src/objects/combo.ts`                                                                                                                                                  | `OsuHitObject.UpdateComboInformation`; combo handling of the legacy hit object parser                                                                                                                                                      |
| `packages/core/src/objects/timing.ts`                                                                                                                                                 | timing point handling of `LegacyBeatmapDecoder`                                                                                                                                                                                            |
| `packages/core/src/beatmap/parser.ts`                                                                                                                                                 | the `Video` and `Background` events of `LegacyBeatmapDecoder` and `LegacyStoryboardDecoder`; `SupportedExtensions.VIDEO_EXTENSIONS`                                                                                                        |
| `packages/core/src/objects/process.ts`                                                                                                                                                | difficulty changes of `ModHardRock`, `OsuModHardRock`, `ModEasy`, `OsuModEasy`; HR's mirroring (`OsuHitObjectGenerationUtils.ReflectVerticallyAlongPlayfield`); position clamp of `ConvertHitObjectParser`                                 |
| `packages/core/src/grades.ts`                                                                                                                                                         | how lazer writes an accuracy (`FormatUtils.FormatAccuracy`, `FloorToDecimalDigits`)                                                                                                                                                        |
| `packages/core/src/game/updates.ts`                                                                                                                                                   | how lazer plays replay frames (`FrameStabilityContainer`, `FramedReplayInputHandler`, `OsuFramedReplayInputHandler`); osu!framework's `Interpolation.ValueAt`                                                                              |
| `packages/core/src/assist/assist.ts`                                                                                                                                                  | `OsuModRelax` (playing stable's Relax replays)                                                                                                                                                                                             |
| `packages/core/src/auto/direct.ts`                                                                                                                                                    | the `'lazer'` Auto style's ease-out travel, spin radius and key-up delay (`OsuAutoGenerator`, `OsuAutoGeneratorBase`, `AutoGenerator`)                                                                                                     |
| `packages/core/src/hud/play-record.ts`                                                                                                                                                | which hits count towards the unstable rate and how it is worked out (`HitEventExtensions`)                                                                                                                                                 |
| `packages/core/src/hud/key-record.ts`                                                                                                                                                 | when the key counter counts (`Player`, `BreakTracker`, `BreakPeriod`, `BreakOverlay`)                                                                                                                                                      |
| `packages/core/src/beatmap/difficulty.ts`                                                                                                                                             | `IBeatmapDifficultyInfo.DifficultyRange`, `OsuHitObject`, `LegacyRulesetExtensions.CalculateScaleFromCircleSize`, `OsuCursor.GetScaleForCircleSize`                                                                                        |
| `packages/core/src/mods.ts`                                                                                                                                                           | how the speed mods adjust the track's tempo and frequency (`ModDoubleTime`, `ModHalfTime`, `ModNightcore`, `ModDaycore`, `RateAdjustModHelper`)                                                                                            |
| `packages/core/src/rules/hit-windows.ts`                                                                                                                                              | `OsuHitWindows` (hit windows of circles and slider heads, shared by stable and lazer)                                                                                                                                                      |
| `packages/core/src/rules/lazer/clicks.ts`                                                                                                                                             | `StartTimeOrderedHitPolicy`, `LegacyHitPolicy`, `DrawableHitCircle`, `DrawableSliderHead`, `OsuHitWindows`, `OsuModClassic`                                                                                                                |
| `packages/core/src/rules/lazer/health.ts`                                                                                                                                             | `HealthProcessor`, `DrainingHealthProcessor`, `LegacyDrainingHealthProcessor`, `OsuHealthProcessor`, `OsuLegacyHealthProcessor`, `ModSuddenDeath`, `OsuModSuddenDeath`, `ModPerfect`, `ModEasyWithExtraLives`                              |
| `packages/core/src/rules/lazer/input-blocking.ts`                                                                                                                                     | `InputBlockingMod`, `OsuModAlternate`, `OsuModSingleTap`                                                                                                                                                                                   |
| `packages/core/src/rules/lazer/judgements.ts`                                                                                                                                         | `HitResult`, `Judgement`, `ScoreProcessor` and the osu! judgements                                                                                                                                                                         |
| `packages/core/src/rules/lazer/multipliers.ts`                                                                                                                                        | `OsuScoreMultiplierCalculatorV1`, `OsuScoreMultiplierCalculatorV2`, `ScoreMultiplierCalculator`, `OsuRuleset.CreateScoreMultiplierCalculator`                                                                                              |
| `packages/core/src/rules/lazer/score-processor.ts`                                                                                                                                    | `ScoreProcessor`, `OsuScoreProcessor`                                                                                                                                                                                                      |
| `packages/core/src/rules/lazer/slider.ts`                                                                                                                                             | `SliderInputManager`, `DrawableSlider`, `DrawableSliderHead`, `SliderTailCircle`, `SliderEventGenerator`, `OsuModStrictTracking`; osu!framework's update order (`CompositeDrawable.UpdateSubTree`)                                         |
| `packages/core/src/rules/lazer/spinner.ts`                                                                                                                                            | `Spinner`, `DrawableSpinner`, `SpinnerRotationTracker`, `SpinnerSpinHistory`, `OsuModSpunOut`                                                                                                                                              |
| `packages/core/src/rules/lazer/tally.ts`                                                                                                                                              | `ScoreProcessor`, `JudgementProcessor` (`SimulateAutoplay`)                                                                                                                                                                                |
| `packages/core/src/rules/stable/judgement.ts`                                                                                                                                         | `OsuHitWindows`                                                                                                                                                                                                                            |
| `packages/core/src/rules/stable/scoring.ts`                                                                                                                                           | `LegacyRulesetExtensions.CalculateDifficultyPeppyStars`, `OsuLegacyScoreSimulator` (incl. `GetLegacyScoreMultiplier`)                                                                                                                      |
| `packages/core/src/rules/stable/health.ts`                                                                                                                                            | structure of the drain rate search of `LegacyDrainingHealthProcessor`                                                                                                                                                                      |
| `packages/core/src/rules/stable/spinner.ts`                                                                                                                                           | half-rotation requirement of `OsuLegacyScoreSimulator`                                                                                                                                                                                     |
| `packages/core/src/replay/osr.ts`                                                                                                                                                     | `.osr` layout of `LegacyScoreDecoder` and `LegacyScoreEncoder`                                                                                                                                                                             |
| `packages/core/src/replay/reader.ts`                                                                                                                                                  | `SerializationReader`                                                                                                                                                                                                                      |
| `packages/core/src/replay/frames.ts`                                                                                                                                                  | frame decoding and corrections of `LegacyScoreDecoder.readLegacyReplay`; button bits of `LegacyReplayFrame`                                                                                                                                |
| `packages/core/src/replay/legacy-mods.ts`                                                                                                                                             | `LegacyMods`, `OsuRuleset.ConvertFromLegacyMods`, `Ruleset.ConvertToLegacyMods`, `APIMod`                                                                                                                                                  |
| `packages/core/src/replay/lazer-info.ts`                                                                                                                                              | `LegacyReplaySoloScoreInfo`                                                                                                                                                                                                                |
| `packages/core/src/beatmap/bpm.ts`                                                                                                                                                    | `Beatmap.GetMostCommonBeatLength`; the beat length bounds of `TimingControlPoint`                                                                                                                                                          |
| `packages/core/src/storyboard/easing.ts`                                                                                                                                              | osu!framework `DefaultEasingFunction` and `Easing` (the 36 easing curves)                                                                                                                                                                  |
| `packages/core/src/storyboard/decode.ts`, `packages/core/src/storyboard/numbers.ts`                                                                                                   | `LegacyStoryboardDecoder`, `LegacyDecoder`, `Parsing` (reading `.osu` and `.osb` storyboard events, variables, loops and triggers)                                                                                                         |
| `packages/core/src/storyboard/command-list.ts`, `packages/core/src/storyboard/insertion-order.ts`                                                                                     | `StoryboardCommandGroup`, `StoryboardLoopingGroup`; the sorted insertion of osu!framework `SortedList`                                                                                                                                     |
| `packages/core/src/storyboard/lifetime.ts`                                                                                                                                            | `StoryboardSprite` (`StartTime`, `EndTime`, `EndTimeForDisplay`)                                                                                                                                                                           |
| `packages/core/src/storyboard/timeline.ts`                                                                                                                                            | the transform rules of osu!framework (`Transformable`, `TargetGroupingTransformTracker`) and `Interpolation.ValueAt` (as applied by the storyboard commands)                                                                               |
| `packages/core/src/storyboard/state.ts`                                                                                                                                               | `DrawableStoryboardSprite`, `DrawableStoryboardAnimation`, `StoryboardExtensions.AdjustOrigin`                                                                                                                                             |
| `packages/core/src/storyboard/trigger-names.ts`, `packages/core/src/storyboard/fires.ts`, `packages/core/src/storyboard/fire-types.ts`, `packages/web/src/playback/trigger-events.ts` | `StoryboardTriggerController`, `StoryboardTriggerGroup`, `StoryboardSprite.ApplyTransforms`, `DrawableHitObject` (when a hit object plays its samples and reports its result); osu!framework `TargetGroupingTransformTracker.AddTransform` |
| `packages/core/test/storyboard-trigger-names.test.ts`, `packages/core/test/storyboard-triggers.test.ts`, `packages/web/test/trigger-events.test.ts`                                   | the same rules, worked out in the comments of the tests                                                                                                                                                                                    |
| `packages/core/src/storyboard/replaces-background.ts`                                                                                                                                 | `Storyboard.ReplacesBackground`                                                                                                                                                                                                            |
| `packages/web/src/render/storyboard/storyboard-view.ts`                                                                                                                               | `DrawableStoryboard`, `DrawableStoryboardLayer` (layers, the 640 x 480 plane and its widescreen margins)                                                                                                                                   |
| `packages/core/test/storyboard-decode.test.ts`, `packages/core/test/storyboard-timeline.test.ts`                                                                                      | `LegacyStoryboardDecoderTest`, `TestSceneStoryboardCommands` and their `.osb` resources (written out in the tests)                                                                                                                         |
| `packages/server/src/library/lazer-score.ts`                                                                                                                                          | lazer's accuracy: `ScoreProcessor.ComputeAccuracy`, `ScoreProcessor.GetBaseScoreForResult`, `HitResultExtensions.AffectsAccuracy`                                                                                                          |
| `test-support/osr.ts`                                                                                                                                                                 | `.osr` layout of `LegacyScoreEncoder` (writing test replays)                                                                                                                                                                               |
| `helpers/ord-helper/src/OrdHelper/Lazer/RequiredSchema.cs`                                                                                                                            | class and property names of lazer's database models (`BeatmapSetInfo`, `BeatmapInfo`, `ScoreInfo` and others)                                                                                                                              |
| `helpers/ord-helper/src/OrdHelper/Performance/MaximumResults.cs`                                                                                                                      | `ScoreInfo.MaximumStatistics`, `JudgementProcessor.SimulateAutoplay`, `Judgement.MaxResult`                                                                                                                                                |
| `helpers/ord-helper/src/OrdHelper/Performance/PlayScorer.cs`                                                                                                                          | `ScoreInfo`, `OsuPerformanceCalculator` (used as is), `StandardisedScoreMigrationTools.ComputeAccuracy`, `LegacyScoreDecoder.PopulateMaximumStatistics`                                                                                    |
| `packages/web/src/render/anim/*.ts`                                                                                                                                                   | animation timings of the legacy skin components (`LegacyFollowCircle`, `FollowCircle`, judgements, hit circles); osu!framework's `OutElasticHalf` easing                                                                                   |
| `packages/web/src/render/slider-miss-look.ts`, `packages/web/src/render/anim/slider-miss-mark.ts`, `packages/web/src/render/views/slider-miss-marks.ts`                               | the marks of missed slider points and which skin image they come from (`LegacySkin`, `OsuLegacySkinTransformer`, `LegacyJudgementPieceOld`, `SkinManager` lookup order)                                                                    |
| `packages/web/src/render/hud/score-layout.ts`                                                                                                                                         | HUD layout of `LegacyScoreCounter`, `LegacyAccuracyCounter` and `LegacySkin`                                                                                                                                                               |
| `packages/web/src/render/hud/progress.ts`                                                                                                                                             | `LegacySongProgress` and its placement in `LegacySkin`                                                                                                                                                                                     |
| `packages/web/src/render/hud/health.ts`                                                                                                                                               | fill and marker positions of `LegacyHealthDisplay`                                                                                                                                                                                         |
| `packages/web/src/render/sprite-text.ts`                                                                                                                                              | fixed-width digits of the legacy sprite text (`FixedWidthReferenceCharacter`)                                                                                                                                                              |
| `packages/web/src/render/views/spinner-view.ts`                                                                                                                                       | spinner layout and bonus counter of `LegacySpinner`                                                                                                                                                                                        |
| `packages/web/src/render/anim/spinner.ts`                                                                                                                                             | spinner animations and bonus counter timing of `LegacySpinner`                                                                                                                                                                             |
| `packages/web/src/playback/flashlight.ts`                                                                                                                                             | `ModFlashlight`, `OsuModFlashlight` (size, follow delay, slider dim); break time of `BreakTracker`                                                                                                                                         |
| `packages/web/src/render/flashlight.ts`                                                                                                                                               | the circular flashlight's shape (`ModFlashlight`, `OsuModFlashlight`)                                                                                                                                                                      |
| `packages/web/src/playback/song-progress.ts`                                                                                                                                          | progress of `SongProgress`                                                                                                                                                                                                                 |
| `packages/core/src/star-colors.ts`                                                                                                                                                    | the star rating colour spectrum and how it is sampled (`OsuColour.ForStarDifficulty`); osu!framework's `ColourUtils.SampleFromLinearGradient`                                                                                              |
| `packages/web/src/playback/sounds.ts`                                                                                                                                                 | spinner spin sound pitch constants of `DrawableSpinner`                                                                                                                                                                                    |
| `packages/web/src/render/skin-textures.ts`                                                                                                                                            | whether a skin provides a font (`LegacySkinExtensions.HasFont`)                                                                                                                                                                            |
| `packages/web/src/render/hud/skin-keys.ts`                                                                                                                                            | arrangement of `LegacyKeyCounterDisplay` and `LegacyKeyCounter` (rotated background, key column, held key scale)                                                                                                                           |
| `packages/web/src/render/hud/widget-hit-error-game.ts`                                                                                                                                | sizes, colours, mark fade and arrow of `LegacyBarHitErrorMeter` (and the colours of `OsuColour.ForHitResult`)                                                                                                                              |
| `packages/core/src/hud/play-record.ts`, `packages/core/src/hud/hud-values.ts`                                                                                                         | the moving average and the ease-out move of the hit error meter's arrow (`LegacyBarHitErrorMeter`, `BarHitErrorMeter`)                                                                                                                     |
| `packages/web/src/render/anim/rolling-counter.ts`, `packages/web/src/render/hud/score.ts`                                                                                             | the legacy score counter's roll-up and digits (`RollingCounter`, `LegacyScoreCounter`, `GameplayScoreCounter`)                                                                                                                             |
| `packages/web/src/render/anim/combo-view.ts`, `packages/web/src/render/hud/combo.ts`                                                                                                  | the legacy combo counter's pop-out copy, lagging number and roll-down (`LegacyDefaultComboCounter`)                                                                                                                                        |
| `packages/web/src/render/anim/circle.ts`                                                                                                                                              | Classic's early fade of circles and slider heads (`OsuModClassic`)                                                                                                                                                                         |
| `packages/core/src/game/spinners.ts`, `packages/core/src/rules/lazer/spinner.ts`                                                                                                      | the spinner's rotations per minute and lazer's window for them (`SpinnerSpmCalculator`)                                                                                                                                                    |
| `packages/core/src/widgets/snapshots.ts`                                                                                                                                              | Classic's slider tail judgement (`SliderTailCircle`, `LegacyTailJudgement`)                                                                                                                                                                |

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

## Fonts

### Inter

- Source: <https://github.com/rsms/inter> (release 4.1, `InterVariable.woff2`)
- License: SIL Open Font License 1.1
- Used in: `packages/web/src/fonts/InterVariable.woff2` (the text of the HUD widgets);
  the license text is also next to the font, in `Inter-LICENSE.txt`

```
Copyright (c) 2016 The Inter Project Authors (https://github.com/rsms/inter)

This Font Software is licensed under the SIL Open Font License, Version 1.1.
This license is copied below, and is also available with a FAQ at:
http://scripts.sil.org/OFL

-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION AND CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.
```

### Outfit

- Source: <https://github.com/Outfitio/Outfit-Fonts>, as subset by Fontsource
  (`@fontsource-variable/outfit` 5.3.0, Latin and Latin Extended, variable weight)
- License: SIL Open Font License 1.1 (the same text as Inter's above)
- Used in: `packages/web/src/fonts/Outfit-latin.woff2`, `Outfit-latin-ext.woff2`
  (titles in themes A and B); the license text is also next to the font, in
  `Outfit-LICENSE.txt`

```
Copyright 2021 The Outfit Project Authors (https://github.com/Outfitio/Outfit-Fonts)
```

### Saira Semi Condensed

- Source: <https://github.com/Omnibus-Type/Saira>, as subset by Fontsource
  (`@fontsource/saira-semi-condensed` 5.3.0, Latin and Latin Extended, weights 400, 600, 700,
  800 and 900)
- License: SIL Open Font License 1.1 (the same text as Inter's above), with the Reserved Font
  Name "Saira"
- Used in: `packages/web/src/fonts/SairaSemiCondensed-*.woff2` (titles in theme C, and the
  condensed text of thumbnails); the license text is also next to the font, in
  `SairaSemiCondensed-LICENSE.txt`

```
Copyright 2016 The Saira Project Authors (omnibus.type@gmail.com), with reserved font name "Saira".
```

### JetBrains Mono

- Source: <https://github.com/JetBrains/JetBrainsMono>, as subset by Fontsource
  (`@fontsource-variable/jetbrains-mono` 5.3.1, Latin and Latin Extended, variable weight)
- License: SIL Open Font License 1.1 (the same text as Inter's above)
- Used in: `packages/web/src/fonts/JetBrainsMono-latin.woff2`, `JetBrainsMono-latin-ext.woff2`
  (the monospace text of the interface); the license text is also next to the font, in
  `JetBrainsMono-LICENSE.txt`

```
Copyright 2020 The JetBrains Mono Project Authors (https://github.com/JetBrains/JetBrainsMono)
```

### Nunito

- Source: <https://github.com/googlefonts/nunito>, as subset by Fontsource
  (`@fontsource-variable/nunito` 5.3.0, Latin and Latin Extended, variable weight)
- License: SIL Open Font License 1.1 (the same text as Inter's above)
- Used in: `packages/web/src/fonts/Nunito-latin.woff2`, `Nunito-latin-ext.woff2` (the
  rounded text of thumbnails, and a font a theme or a style pack can choose); the license
  text is also next to the font, in `Nunito-LICENSE.txt`

```
Copyright 2014 The Nunito Project Authors (https://github.com/googlefonts/nunito)
```

### Newsreader

- Source: <https://github.com/productiontype/Newsreader> at commit
  `cfcb4f7af0e52c25e8df2a2431814c8e5fe2e155`, the variable fonts
  `fonts/variable/ttf/Newsreader[opsz,wght].ttf` and
  `fonts/variable/ttf/Newsreader-Italic[opsz,wght].ttf` (font version 1.003), cut down to the
  Latin and Latin Extended subsets (every variation axis kept: weight and optical size) and
  converted to WOFF2 with `subset-font` 2.4.0 (HarfBuzz)
- License: SIL Open Font License 1.1 (the same text as Inter's above). No Reserved Font Name
  is declared: the copyright line below, in the license text and in the name table of the
  fonts, carries no "with Reserved Font Name" clause, so the subset keeps the family name
- Used in: `packages/web/src/fonts/Newsreader-latin.woff2`, `Newsreader-latin-ext.woff2`,
  `Newsreader-Italic-latin.woff2`, `Newsreader-Italic-latin-ext.woff2` (a font a theme or a
  style pack can choose); the license text is also next to the fonts, in
  `Newsreader-LICENSE.txt`

```
Copyright 2020 The Newsreader Project Authors (http://github.com/productiontype/Newsreader)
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

## Flags

### flag-icons

- Source: <https://github.com/lipis/flag-icons>
- License: MIT
- Used in: the flags of countries the application draws (its pictures are
  files of the application)

```
The MIT License (MIT)

Copyright (c) 2013 Panayiotis Lipiridis

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies
of the Software, and to permit persons to whom the Software is furnished to do
so, subject to the following conditions:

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

## Runtime dependencies

| Package                                                                     | Version | License                 | Copyright                                                                                                                 |
| --------------------------------------------------------------------------- | ------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| [Electron](https://github.com/electron/electron)                            | 45.5.0  | MIT                     | Copyright (c) Electron contributors; Copyright (c) 2013-2020 GitHub Inc.                                                  |
| [Chromium](https://www.chromium.org/) (bundled with Electron)               | —       | BSD-3-Clause and others | The Chromium Authors; see `LICENSES.chromium.html` in the Electron distribution                                           |
| [Node.js](https://nodejs.org/) (bundled with Electron)                      | —       | MIT and others          | Node.js contributors                                                                                                      |
| [pixi.js](https://github.com/pixijs/pixijs)                                 | 8.23.0  | MIT                     | Copyright (c) 2013-2023 Mathew Groves, Chad Engler                                                                        |
| [colord](https://github.com/omgovich/colord)                                | 2.14.0  | MIT                     | Copyright (c) 2020 Vlad Shilov                                                                                            |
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
| [lzma1](https://github.com/xseman/lzma1)                                    | 0.8.0   | MIT OR Apache-2.0       | Copyright (c) Filip Seman and lzma1 contributors                                                                          |
| [mp4-muxer](https://github.com/Vanilagy/mp4-muxer)                          | 5.2.2   | MIT                     | Copyright (c) 2023 Vanilagy                                                                                               |
| [flag-icons](https://github.com/lipis/flag-icons)                           | 7.10.0  | MIT                     | Copyright (c) 2013 Panayiotis Lipiridis                                                                                   |

Development-only tools (TypeScript, Vite, Vitest, esbuild, Playwright) are not
distributed with the application and are not listed. Neither are type
declaration packages that a dependency lists (`@types/dom-webcodecs` and
`@types/wicg-file-system-access`, both MIT, for mp4-muxer): they hold no code
that runs.

## The .NET helper

The helper (`helpers/ord-helper`), which reads osu!lazer's database and
computes star ratings and pp with osu!'s own calculators, is published as a
self-contained program: it includes the .NET runtime and the packages below,
grouped by license (the versions are those of the published build). Its
test-only packages (xUnit) are not distributed.

The osu! packages bring in more dependencies than the calculators use (for
osu!'s online features, audio, graphics and input); they are shipped because
osu!'s assemblies reference them. Some of osu!'s dependencies are left out of
the build entirely and are **not** shipped: `ppy.osu.Game.Resources` (osu!'s
official assets), BASS and its add-ons and FFmpeg (the native libraries of
`ppy.osu.Framework.NativeLibs`; `ppy.ManagedBass` below is only the managed
wrapper), `FFmpeg.AutoGen`, `SixLabors.ImageSharp`, `TagLibSharp` and
OpenTabletDriver.

### MIT

| Component                                                                                                                                                                                                                                                                                                     | Version            | Copyright                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ | ------------------------------------------------------------------------------ |
| [osu!](https://github.com/ppy/osu) (`ppy.osu.Game`, `ppy.osu.Game.Rulesets.Osu`)                                                                                                                                                                                                                              | 2026.1124.0        | Copyright (c) 2025 ppy Pty Ltd                                                 |
| [osu!framework](https://github.com/ppy/osu-framework) (`ppy.osu.Framework`)                                                                                                                                                                                                                                   | 2026.1117.0        | Copyright (c) 2024 ppy Pty Ltd                                                 |
| [osuTK](https://github.com/ppy/osuTK) (`ppy.osuTK.NS20`; the Open Toolkit library license, MIT-style)                                                                                                                                                                                                         | 1.0.211            | Copyright (c) 2006 - 2014 Stefanos Apostolopoulos for the Open Toolkit library |
| [ManagedBass](https://github.com/ManagedBass/ManagedBass) (`ppy.ManagedBass`, `ppy.ManagedBass.Fx`, `ppy.ManagedBass.Mix`, `ppy.ManagedBass.Wasapi`; managed wrappers only)                                                                                                                                   | 2022.1216.0        | Copyright (c) 2016 Mathew Sachin                                               |
| [Veldrid](https://github.com/ppy/veldrid) (`ppy.Veldrid`, `ppy.Veldrid.MetalBindings`, `ppy.Veldrid.OpenGLBindings`)                                                                                                                                                                                          | 4.9.69-ga405fe8484 | Copyright (c) 2017 Eric Mellino and Veldrid contributors                       |
| [Veldrid.SPIRV](https://github.com/mellinoe/veldrid-spirv) (`ppy.Veldrid.SPIRV`, with its native library)                                                                                                                                                                                                     | 1.0.15-g5911265ec3 | Copyright (c) 2017 Eric Mellino and Veldrid.SPIRV contributors                 |
| [vk](https://github.com/mellinoe/vk) (`ppy.Vk`)                                                                                                                                                                                                                                                               | 1.0.26             | Copyright 2017 (c) Eric Mellino                                                |
| [SDL3-CS](https://github.com/ppy/SDL3-CS) (`ppy.SDL3-CS`)                                                                                                                                                                                                                                                     | 2026.1002.1        | Copyright (c) 2024 ppy Pty Ltd                                                 |
| [managed-midi](https://github.com/atsushieno/managed-midi) (`ppy.managed-midi`)                                                                                                                                                                                                                               | 1.10.2             | Copyright (c) 2010 Atsushi Eno                                                 |
| [AutoMapper](https://github.com/AutoMapper/AutoMapper)                                                                                                                                                                                                                                                        | 13.0.1             | Copyright (c) 2010 Jimmy Bogard                                                |
| [MessagePack for C#](https://github.com/MessagePack-CSharp/MessagePack-CSharp) (`MessagePack`, `MessagePack.Annotations`)                                                                                                                                                                                     | 3.1.12             | © Yoshifumi Kawai and contributors                                             |
| [ASP.NET Core](https://github.com/dotnet/aspnetcore) (`Microsoft.AspNetCore.SignalR.Client`, `.Client.Core`, `.Common`, `.Protocols.Json`, `.Protocols.MessagePack`, `.Protocols.NewtonsoftJson`; `Microsoft.AspNetCore.Http.Connections.Client`, `.Common`; `Microsoft.AspNetCore.Connections.Abstractions`) | 10.0.13            | © Microsoft Corporation; Copyright (c) .NET Foundation and Contributors        |
| [Microsoft.Extensions](https://github.com/dotnet/runtime) (`.Configuration.Abstractions`, `.DependencyInjection`, `.DependencyInjection.Abstractions`, `.Features`, `.Logging`, `.Logging.Abstractions`, `.Options`, `.Primitives`; `.ObjectPool` 10.0.11)                                                    | 10.0.13            | © Microsoft Corporation; Copyright (c) .NET Foundation and Contributors        |
| [Microsoft.Data.Sqlite](https://github.com/dotnet/efcore) (`Microsoft.Data.Sqlite.Core`)                                                                                                                                                                                                                      | 10.0.13            | © Microsoft Corporation                                                        |
| [Microsoft.Diagnostics.NETCore.Client](https://github.com/dotnet/diagnostics)                                                                                                                                                                                                                                 | 0.2.61701          | © Microsoft Corporation                                                        |
| [ClrMD](https://github.com/microsoft/clrmd) (`Microsoft.Diagnostics.Runtime`)                                                                                                                                                                                                                                 | 2.0.161401         | © Microsoft Corporation                                                        |
| [Microsoft.NET.StringTools](https://github.com/dotnet/msbuild)                                                                                                                                                                                                                                                | 17.11.4            | © Microsoft Corporation                                                        |
| [Windows Community Toolkit](https://github.com/CommunityToolkit/WindowsCommunityToolkit) (`Microsoft.Toolkit.HighPerformance`)                                                                                                                                                                                | 7.1.2              | (c) .NET Foundation and Contributors                                           |
| [System.Numerics.Tensors](https://github.com/dotnet/runtime)                                                                                                                                                                                                                                                  | 10.0.11            | © Microsoft Corporation                                                        |
| [Json.NET](https://github.com/JamesNK/Newtonsoft.Json) (`Newtonsoft.Json`)                                                                                                                                                                                                                                    | 13.0.4             | Copyright (c) 2007 James Newton-King                                           |
| [Humanizer](https://github.com/Humanizr/Humanizer) (`Humanizer.Core`; the `Humanizer` package also brings in `Humanizer.Core.zh-Hant`, whose resources the build leaves out, as it keeps English resources only)                                                                                              | 3.0.10             | Copyright (c) .NET Foundation and Contributors                                 |
| [Html Agility Pack](https://github.com/zzzprojects/html-agility-pack) (`HtmlAgilityPack`)                                                                                                                                                                                                                     | 1.13.0             | Copyright © ZZZ Projects Inc.                                                  |
| [JetBrains.Annotations](https://github.com/JetBrains/JetBrains.Annotations)                                                                                                                                                                                                                                   | 2026.2.0           | Copyright (c) 2016-2025 JetBrains s.r.o.                                       |
| [Sentry SDK for .NET](https://github.com/getsentry/sentry-dotnet) (`Sentry`)                                                                                                                                                                                                                                  | 6.11.0             | Copyright (c) 2018 Sentry                                                      |
| [SharpCompress](https://github.com/adamhathcock/sharpcompress)                                                                                                                                                                                                                                                | 0.50.4             | Copyright (c) 2025 Adam Hathcock                                               |
| [SharpFNT](https://github.com/AuroraBertaOldham/SharpFNT)                                                                                                                                                                                                                                                     | 2.0.0              | Copyright 2018-2020 Aurora Berta-Oldham                                        |
| [SharpGen.Runtime](https://github.com/SharpGenTools/SharpGenTools) (`SharpGen.Runtime`, `SharpGen.Runtime.COM`)                                                                                                                                                                                               | 2.0.0-beta.13      | (c) 2010-2017 Alexandre Mutel, 2017-2018 Jeremy Koritzinsky                    |
| [Vortice.Windows](https://github.com/amerkoleci/Vortice.Windows) (`Vortice.D3DCompiler`, `Vortice.DXGI`, `Vortice.Direct3D11`, `Vortice.DirectX`)                                                                                                                                                             | 2.4.2              | Copyright © Amer Koleci and Contributors                                       |
| [Vortice.Mathematics](https://github.com/amerkoleci/Vortice.Mathematics)                                                                                                                                                                                                                                      | 1.4.25             | Copyright © Amer Koleci and Contributors                                       |
| [NUnit](https://github.com/nunit/nunit)                                                                                                                                                                                                                                                                       | 4.6.1              | Copyright (c) Charlie Poole, Rob Prouse and Contributors                       |
| [.NET runtime](https://github.com/dotnet/runtime)                                                                                                                                                                                                                                                             | 10.0               | Copyright (c) .NET Foundation and Contributors                                 |

The .NET runtime's own third-party notices (`THIRD-PARTY-NOTICES.TXT` of the
runtime) will ship with release builds of the helper.

### Apache-2.0

| Component                                                                                                                                                                             | Version | Copyright                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------- |
| [Realm .NET](https://github.com/realm/realm-dotnet) (`Realm`, with its native library)                                                                                                | 20.1.0  | Copyright Realm Inc.                                                              |
| [realm-core](https://github.com/realm/realm-core) (inside Realm's native library)                                                                                                     | —       | Copyright Realm Inc.; third-party notices below                                   |
| [S2 Geometry](https://github.com/google/s2geometry) (vendored in realm-core, inside Realm's native library)                                                                           | —       | Copyright Google Inc.                                                             |
| [OpenSSL](https://www.openssl.org/) (inside Realm's native library for Linux)                                                                                                         | 3.3.1   | Copyright (c) The OpenSSL Project Authors                                         |
| [MongoDB.Bson](https://github.com/mongodb/mongo-csharp-driver)                                                                                                                        | 2.21.0  | Copyright © 2010-present MongoDB Inc.                                             |
| [Remotion.Linq](https://github.com/re-motion/Relinq) (re-linq)                                                                                                                        | 2.2.0   | Copyright (c) rubicon IT GmbH                                                     |
| [SQLitePCL.raw](https://github.com/ericsink/SQLitePCL.raw) (`SQLitePCLRaw.core`, `SQLitePCLRaw.provider.e_sqlite3`, `SQLitePCLRaw.config.e_sqlite3`, `SQLitePCLRaw.bundle_e_sqlite3`) | 3.0.5   | Copyright 2014-2026 SourceGear, LLC                                               |
| [DiffPlex](https://github.com/mmanela/diffplex)                                                                                                                                       | 1.9.0   | Matthew Manela (its author; the package states no copyright)                      |
| [HidSharpCore](https://github.com/InfinityGhost/HidSharpCore)                                                                                                                         | 1.3.0   | Copyright 2010-2019 James F. Bellinger                                            |
| [SPIRV-Cross](https://github.com/KhronosGroup/SPIRV-Cross) (inside Veldrid.SPIRV's native library `libveldrid-spirv`; Apache-2.0 or MIT)                                              | —       | Copyright 2015-2021 Arm Limited                                                   |
| [shaderc](https://github.com/google/shaderc) (inside `libveldrid-spirv`)                                                                                                              | —       | Copyright 2015 The Shaderc Authors                                                |
| [SPIRV-Tools](https://github.com/KhronosGroup/SPIRV-Tools) (inside `libveldrid-spirv`)                                                                                                | —       | Copyright (c) 2015-2016 The Khronos Group Inc.; Google LLC and other contributors |

### BSD

| Component                                                                                              | Version | License                                                                | Copyright                                                                                            |
| ------------------------------------------------------------------------------------------------------ | ------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| [Markdig](https://github.com/xoofx/markdig)                                                            | 0.23.0  | BSD-2-Clause                                                           | Copyright (c) Alexandre Mutel                                                                        |
| [StbiSharp](https://github.com/tom94/stbi-sharp) (with its native library `stbi`)                      | 1.2.3   | BSD-3-Clause                                                           | Copyright (c) 2019, Thomas Müller                                                                    |
| [stb_image](https://github.com/nothings/stb) (inside StbiSharp's native library; MIT or public domain) | —       | MIT                                                                    | Copyright (c) 2017 Sean Barrett                                                                      |
| [glslang](https://github.com/KhronosGroup/glslang) (inside `libveldrid-spirv`)                         | —       | BSD-3-Clause and others (see [glslang's licenses](#glslangs-licenses)) | Copyright (C) 2002-2005 3Dlabs Inc. Ltd.; 2012-2016 LunarG, Inc.; 2015-2018 Google, Inc.; and others |

### zlib

| Component                                                          | Version       | Copyright                            |
| ------------------------------------------------------------------ | ------------- | ------------------------------------ |
| [SDL2-CS](https://github.com/ppy/SDL2-CS) (`ppy.SDL2-CS`)          | 1.0.741-alpha | Copyright (c) 2013-2024 Ethan Lee    |
| [SDL2](https://www.libsdl.org/) (native library, in `ppy.SDL2-CS`) | —             | Copyright (C) 1997-2026 Sam Lantinga |
| [SDL3](https://www.libsdl.org/) (native library, in `ppy.SDL3-CS`) | —             | Copyright (C) 1997-2026 Sam Lantinga |

### Public domain

| Component                                                                             | Version | Notes                                              |
| ------------------------------------------------------------------------------------- | ------- | -------------------------------------------------- |
| [SQLite](https://sqlite.org/) (native library `e_sqlite3`, from the `SQLite` package) | 3.53.4  | Public domain: <https://sqlite.org/copyright.html> |

### realm-core third-party notices

```
Realm/MongoDB uses third-party libraries or other resources that may
be distributed under licenses different than the Realm software.

In the event that we accidentally failed to list a required notice,
please bring it to our attention through any of the ways detailed here:

           mongodb-dev@googlegroups.com

The attached notices are provided for information only.

For any licenses that require disclosure of source, sources are available in the
realm-core/src/external/ directory


1) License Notice for IntelRDFPMathLib20U2
------------------------------------------
Copyright (c) 2018, Intel Corp.

All rights reserved.

Redistribution and use in source and binary forms, with or without modification,
are permitted provided that the following conditions are met:

   * Redistributions of source code must retain the above copyright notice, this
     list of conditions and the following disclaimer.
   * Redistributions in binary form must reproduce the above copyright notice,
     his list of conditions and the following disclaimer in the documentation
     and/or other materials provided with the distribution.
   * Neither the name of Intel Corporation nor the names of its contributors
     may be used to endorse or promote products derived from this software
     without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED.
IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT,
INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING,
BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF
LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE
OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF
ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.


2) License Notice for Bison generated sources
---------------------------------------------

A Bison parser, made by GNU Bison 3.7.4.

Skeleton implementation for Bison LALR(1) parsers in C++

Copyright (C) 2002-2015, 2018-2020 Free Software Foundation, Inc.

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
GNU General Public License for more details.

You should have received a copy of the GNU General Public License
along with this program.  If not, see <http://www.gnu.org/licenses/>.

As a special exception, you may create a larger work that contains
part or all of the Bison parser skeleton and distribute that work
under terms of your choice, so long as that work isn't itself a
parser generator using the skeleton or a modified version thereof
as a parser skeleton.  Alternatively, if you modify or redistribute
the parser skeleton itself, you may (at your option) remove this
special exception, which will cause the skeleton and the resulting
Bison output files to be licensed under the GNU General Public
License without this special exception.

This special exception was added by the Free Software Foundation in
version 2.2 of Bison.

DO NOT RELY ON FEATURES THAT ARE NOT DOCUMENTED in the manual,
especially those whose name start with YY_ or yy_.  They are
private implementation details that can be changed or removed.


3) License Notice for JSON for Modern C++
---------------------------------------------

MIT License

Copyright (c) 2013-2019 Niels Lohmann <http://nlohmann.me>.

Permission is hereby  granted, free of charge, to any  person obtaining a copy
of this software and associated  documentation files (the "Software"), to deal
in the Software  without restriction, including without  limitation the rights
to  use, copy,  modify, merge,  publish, distribute,  sublicense, and/or  sell
copies  of  the Software,  and  to  permit persons  to  whom  the Software  is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE  IS PROVIDED "AS  IS", WITHOUT WARRANTY  OF ANY KIND,  EXPRESS OR
IMPLIED,  INCLUDING BUT  NOT  LIMITED TO  THE  WARRANTIES OF  MERCHANTABILITY,
FITNESS FOR  A PARTICULAR PURPOSE AND  NONINFRINGEMENT. IN NO EVENT  SHALL THE
AUTHORS  OR COPYRIGHT  HOLDERS  BE  LIABLE FOR  ANY  CLAIM,  DAMAGES OR  OTHER
LIABILITY, WHETHER IN AN ACTION OF  CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE  OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.


4) License for MPark.Variant
---------------------------------------------

Copyright Michael Park, 2015-2017

Boost Software License - Version 1.0 - August 17th, 2003

Permission is hereby granted, free of charge, to any person or organization
obtaining a copy of the software and accompanying documentation covered by
this license (the "Software") to use, reproduce, display, distribute,
execute, and transmit the Software, and to prepare derivative works of the
Software, and to permit third-parties to whom the Software is furnished to
do so, all subject to the following:

The copyright notices in the Software and this entire statement, including
the above license grant, this restriction and the following disclaimer,
must be included in all copies of the Software, in whole or in part, and
all derivative works of the Software, unless such copies or derivative
works are solely in the form of machine-executable object code generated by
a source language processor.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE, TITLE AND NON-INFRINGEMENT. IN NO EVENT
SHALL THE COPYRIGHT HOLDERS OR ANYONE DISTRIBUTING THE SOFTWARE BE LIABLE
FOR ANY DAMAGES OR OTHER LIABILITY, WHETHER IN CONTRACT, TORT OR OTHERWISE,
ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
DEALINGS IN THE SOFTWARE.
```

## License texts

### Apache License 2.0

Applies to lzma1 and to the helper's Apache-2.0 components listed above
(Realm .NET, realm-core, S2 Geometry, OpenSSL, MongoDB.Bson, Remotion.Linq,
SQLitePCL.raw, DiffPlex, HidSharpCore, SPIRV-Cross, shaderc, SPIRV-Tools, and the
parts of glslang under Apache-2.0).

```

                                 Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS

   APPENDIX: How to apply the Apache License to your work.

      To apply the Apache License to your work, attach the following
      boilerplate notice, with the fields enclosed by brackets "[]"
      replaced with your own identifying information. (Don't include
      the brackets!)  The text should be enclosed in the appropriate
      comment syntax for the file format. We also recommend that a
      file or class name and description of purpose be included on the
      same "printed page" as the copyright notice for easier
      identification within third-party archives.

   Copyright [yyyy] [name of copyright owner]

   Licensed under the Apache License, Version 2.0 (the "License");
   you may not use this file except in compliance with the License.
   You may obtain a copy of the License at

       http://www.apache.org/licenses/LICENSE-2.0

   Unless required by applicable law or agreed to in writing, software
   distributed under the License is distributed on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   See the License for the specific language governing permissions and
   limitations under the License.
```

### MIT License

Applies to the helper's MIT components listed above, each with its own
copyright line.

```
MIT License

Copyright (c) <year> <copyright holders>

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

### BSD 2-Clause License

Applies to Markdig.

```
Copyright (c) <year>, <copyright holder>

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

### BSD 3-Clause License

Applies to StbiSharp.

```
Copyright (c) <year>, <copyright holder>

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its
   contributors may be used to endorse or promote products derived from
   this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

### glslang's licenses

glslang, compiled into `libveldrid-spirv`, is under several licenses, as its
[LICENSE.txt](https://github.com/KhronosGroup/glslang/blob/main/LICENSE.txt)
states: its core is under the 3-Clause BSD License; some files are under the
2-Clause BSD License, the MIT License or the Apache License 2.0 (whose text is
above); its preprocessor is also under NVIDIA's license; and some headers are
under the Khronos license below. Its former Bison-generated parser was under
the GNU GPL 3 with the Bison exception, which allows distributing it under any
terms as part of a larger work. The texts follow as glslang gives them.

3-Clause BSD License:

```
//
// Copyright (C) 2015-2018 Google, Inc.
// Copyright (C) <various other dates and companies>
//
// All rights reserved.
//
// Redistribution and use in source and binary forms, with or without
// modification, are permitted provided that the following conditions
// are met:
//
//    Redistributions of source code must retain the above copyright
//    notice, this list of conditions and the following disclaimer.
//
//    Redistributions in binary form must reproduce the above
//    copyright notice, this list of conditions and the following
//    disclaimer in the documentation and/or other materials provided
//    with the distribution.
//
//    Neither the name of 3Dlabs Inc. Ltd. nor the names of its
//    contributors may be used to endorse or promote products derived
//    from this software without specific prior written permission.
//
// THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
// "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
// LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS
// FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE
// COPYRIGHT HOLDERS OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT,
// INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING,
// BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
// LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
// CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT
// LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN
// ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE
// POSSIBILITY OF SUCH DAMAGE.
//
```

2-Clause BSD License:

```
Copyright 2020 The Khronos Group Inc

Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

MIT License:

```
Copyright 2020 The Khronos Group Inc

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

NVIDIA's license (the preprocessor):

```
/****************************************************************************\
Copyright (c) 2002, NVIDIA Corporation.

NVIDIA Corporation("NVIDIA") supplies this software to you in
consideration of your agreement to the following terms, and your use,
installation, modification or redistribution of this NVIDIA software
constitutes acceptance of these terms.  If you do not agree with these
terms, please do not use, install, modify or redistribute this NVIDIA
software.

In consideration of your agreement to abide by the following terms, and
subject to these terms, NVIDIA grants you a personal, non-exclusive
license, under NVIDIA's copyrights in this original NVIDIA software (the
"NVIDIA Software"), to use, reproduce, modify and redistribute the
NVIDIA Software, with or without modifications, in source and/or binary
forms; provided that if you redistribute the NVIDIA Software, you must
retain the copyright notice of NVIDIA, this notice and the following
text and disclaimers in all such redistributions of the NVIDIA Software.
Neither the name, trademarks, service marks nor logos of NVIDIA
Corporation may be used to endorse or promote products derived from the
NVIDIA Software without specific prior written permission from NVIDIA.
Except as expressly stated in this notice, no other rights or licenses
express or implied, are granted by NVIDIA herein, including but not
limited to any patent rights that may be infringed by your derivative
works or by other works in which the NVIDIA Software may be
incorporated. No hardware is licensed hereunder.

THE NVIDIA SOFTWARE IS BEING PROVIDED ON AN "AS IS" BASIS, WITHOUT
WARRANTIES OR CONDITIONS OF ANY KIND, EITHER EXPRESS OR IMPLIED,
INCLUDING WITHOUT LIMITATION, WARRANTIES OR CONDITIONS OF TITLE,
NON-INFRINGEMENT, MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, OR
ITS USE AND OPERATION EITHER ALONE OR IN COMBINATION WITH OTHER
PRODUCTS.

IN NO EVENT SHALL NVIDIA BE LIABLE FOR ANY SPECIAL, INDIRECT,
INCIDENTAL, EXEMPLARY, CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED
TO, LOST PROFITS; PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF
USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) OR ARISING IN ANY WAY
OUT OF THE USE, REPRODUCTION, MODIFICATION AND/OR DISTRIBUTION OF THE
NVIDIA SOFTWARE, HOWEVER CAUSED AND WHETHER UNDER THEORY OF CONTRACT,
TORT (INCLUDING NEGLIGENCE), STRICT LIABILITY OR OTHERWISE, EVEN IF
NVIDIA HAS BEEN ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
\****************************************************************************/
```

Khronos license:

```
/*
** Copyright (c) 2014-2016 The Khronos Group Inc.
**
** Permission is hereby granted, free of charge, to any person obtaining a copy
** of this software and/or associated documentation files (the "Materials"),
** to deal in the Materials without restriction, including without limitation
** the rights to use, copy, modify, merge, publish, distribute, sublicense,
** and/or sell copies of the Materials, and to permit persons to whom the
** Materials are furnished to do so, subject to the following conditions:
**
** The above copyright notice and this permission notice shall be included in
** all copies or substantial portions of the Materials.
**
** MODIFICATIONS TO THIS FILE MAY MEAN IT NO LONGER ACCURATELY REFLECTS KHRONOS
** STANDARDS. THE UNMODIFIED, NORMATIVE VERSIONS OF KHRONOS SPECIFICATIONS AND
** HEADER INFORMATION ARE LOCATED AT https://www.khronos.org/registry/
**
** THE MATERIALS ARE PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS
** OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
** FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL
** THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
** LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
** FROM,OUT OF OR IN CONNECTION WITH THE MATERIALS OR THE USE OR OTHER DEALINGS
** IN THE MATERIALS.
*/
```

### zlib License

Applies to SDL2-CS, SDL2 and SDL3.

```
Copyright (c) <year> <copyright holders>

This software is provided 'as-is', without any express or implied
warranty. In no event will the authors be held liable for any damages
arising from the use of this software.

Permission is granted to anyone to use this software for any purpose,
including commercial applications, and to alter it and redistribute it
freely, subject to the following restrictions:

1. The origin of this software must not be misrepresented; you must not
   claim that you wrote the original software. If you use this software
   in a product, an acknowledgment in the product documentation would be
   appreciated but is not required.
2. Altered source versions must be plainly marked as such, and must not be
   misrepresented as being the original software.
3. This notice may not be removed or altered from any source distribution.
```
