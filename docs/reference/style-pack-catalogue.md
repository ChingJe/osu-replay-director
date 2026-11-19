# Style pack catalogue

Everything a style pack may read or call, with the limits it has to stay within. This file is
generated from the tables the program checks packs against (`catalogue.ts` and `limits.ts` in
`packages/core/src/style-pack`); do not edit it. After a change to those tables, run
`npm run generate:catalogue`.

Types are `number`, `boolean`, `text`, `colour`, `gradient`, `image`, `list`, `font` and
`easing`; no data (`null`) is a value of every type. `needs` name what the application loads
for a pack that reads the value: `performance` (the pp calculation), `online` (the osu! API),
`keys` (the key presses) and `hits` (the judgements as they happen).

## Values

What a pack reads in play. A **general** value can be read by any element; the application
prepares what it needs (`needs`) only when a pack reads a value that depends on it.

| Name | Type | Needs |
| --- | --- | --- |
| `accuracy` | `number` | - |
| `accuracy.text` | `text` | - |
| `beat.inMeasure` | `number` | - |
| `beat.index` | `number` | - |
| `beat.length` | `number` | - |
| `beat.phase` | `number` | - |
| `beatmap.ar` | `number` | - |
| `beatmap.artist` | `text` | - |
| `beatmap.background` | `image` | - |
| `beatmap.bpm` | `number` | - |
| `beatmap.creator` | `text` | - |
| `beatmap.cs` | `number` | - |
| `beatmap.hp` | `number` | - |
| `beatmap.length` | `number` | - |
| `beatmap.maxCombo` | `number` | - |
| `beatmap.od` | `number` | - |
| `beatmap.title` | `text` | - |
| `beatmap.version` | `text` | - |
| `beatmapTime` | `number` | - |
| `client` | `text` | - |
| `combo` | `number` | `hits` |
| `combo.max` | `number` | `hits` |
| `count.great` | `number` | `hits` |
| `count.meh` | `number` | `hits` |
| `count.miss` | `number` | `hits` |
| `count.ok` | `number` | `hits` |
| `count.sliderBreak` | `number` | `hits` |
| `countdown.active` | `boolean` | - |
| `countdown.opacity` | `number` | - |
| `countdown.progress` | `number` | - |
| `countdown.seconds` | `number` | - |
| `failed` | `boolean` | - |
| `grade` | `text` | - |
| `grade.colour` | `colour` | - |
| `hitWindow.great` | `number` | - |
| `hitWindow.meh` | `number` | - |
| `hitWindow.ok` | `number` | - |
| `hp` | `number` | - |
| `inBreak` | `boolean` | - |
| `k1.count` | `number` | `keys` |
| `k1.label` | `text` | `keys` |
| `k1.pressed` | `boolean` | `keys` |
| `k2.count` | `number` | `keys` |
| `k2.label` | `text` | `keys` |
| `k2.pressed` | `boolean` | `keys` |
| `kiai` | `boolean` | - |
| `leaderboard.liveRank` | `number` | `online`, `performance` |
| `leaderboard.order` | `text` | `online`, `performance` |
| `play.modList` | `list` | - |
| `play.mods` | `text` | - |
| `player.accuracy` | `number` | `online` |
| `player.avatar` | `image` | `online` |
| `player.country` | `text` | `online` |
| `player.countryRank` | `number` | `online` |
| `player.globalRank` | `number` | `online` |
| `player.level` | `number` | `online` |
| `player.name` | `text` | - |
| `player.playCount` | `number` | `online` |
| `player.pp` | `number` | `online` |
| `pp` | `number` | `performance` |
| `pp.fc` | `number` | `performance` |
| `pp.ss` | `number` | `performance` |
| `progress` | `number` | - |
| `progress.elapsed` | `number` | - |
| `progress.intro` | `boolean` | - |
| `progress.total` | `number` | - |
| `rate` | `number` | - |
| `score` | `number` | - |
| `skip.visible` | `boolean` | - |
| `stars` | `number` | `performance` |
| `stars.colour` | `colour` | `performance` |
| `stars.text` | `text` | `performance` |
| `time` | `number` | - |
| `unstableRate` | `number` | `hits` |

### Values of one element

Lists and an element’s own layout data, open only to the element named.

| Name | Type | Element | Needs |
| --- | --- | --- | --- |
| `hitError.average` | `hitError` | `number` | `hits` |
| `hitError.marks` | `hitError` | `list` | `hits` |
| `keys.presses` | `keys` | `list` | `keys` |
| `leaderboard.rows` | `leaderboard` | `list` | `online`, `performance` |
| `strains` | `strainGraph` | `list` | `performance` |
| `strains.position` | `strainGraph` | `number` | `performance` |

### Values `transition()` can smooth

`hp`, `combo`, `combo.max`, `score`, `accuracy`, `count.great`, `count.ok`, `count.meh`, `count.miss`, `count.sliderBreak`, `k1.count`, `k2.count`

## List fields

The fields of the items of each list value, read as `item.<field>` inside a `repeat`.

### `hitError.marks`

| Field | Type |
| --- | --- |
| `offset` | `number` |
| `result` | `number` |
| `fade` | `number` |

### `keys.presses`

| Field | Type |
| --- | --- |
| `key` | `number` |
| `start` | `number` |
| `end` | `number` |
| `beatmapStart` | `number` |
| `beatmapEnd` | `number` |

### `strains`

| Field | Type |
| --- | --- |
| `x` | `number` |
| `aim` | `number` |
| `speed` | `number` |
| `total` | `number` |

### `leaderboard.rows`

| Field | Type |
| --- | --- |
| `rank` | `number` |
| `name` | `text` |
| `avatar` | `image` |
| `pp` | `number` |
| `score` | `number` |
| `accuracy` | `number` |
| `combo.max` | `number` |
| `count.miss` | `number` |
| `mods` | `text` |
| `grade` | `text` |
| `grade.colour` | `colour` |
| `accuracy.text` | `text` |
| `live` | `boolean` |

Moves: the `key` of a moving item may read `name`, `live`, `rank`.

### `play.modList`

| Field | Type |
| --- | --- |
| `acronym` | `text` |

## Events

Start an animation (`on`), give `since()` its time and are read as `event.<field>` in the
keyframes they start.

| Name | Fields | Needs | Open to |
| --- | --- | --- | --- |
| `hit` | `result` (number), `offset` (number) | `hits` | every element |
| `miss` | - | `hits` | every element |
| `sliderBreak` | - | `hits` | every element |
| `combo.increase` | `value` (number) | `hits` | every element |
| `combo.break` | `lost` (number) | `hits` | every element |
| `fail` | - | - | every element |
| `break.start` | - | - | every element |
| `break.end` | - | - | every element |
| `key.down` | `key` (number) | `keys` | every element |
| `key.up` | `key` (number) | `keys` | every element |
| `scene.enter` | - | - | scenes only |
| `scene.exit` | - | - | scenes only |

## Theme

| Name | Type |
| --- | --- |
| `theme.accent` | `colour` |
| `theme.text` | `colour` |
| `theme.muted` | `colour` |
| `theme.surface` | `colour` |
| `theme.surfaceSolid` | `colour` |
| `theme.surfaceAlpha` | `number` |
| `theme.border` | `colour` |
| `theme.judgement.great` | `colour` |
| `theme.judgement.ok` | `colour` |
| `theme.judgement.meh` | `colour` |
| `theme.judgement.miss` | `colour` |
| `theme.plate` | `text` |
| `theme.shadow` | `number` |
| `theme.letterSpacing` | `number` |
| `theme.uppercase` | `boolean` |
| `theme.display` | `font` |
| `theme.body` | `font` |
| `theme.numbers` | `font` |

## Scenes

A pack for a scene reads the scene’s own values instead of the play’s.

| Name | Type |
| --- | --- |
| `scene.time` | `number` |
| `scene.length` | `number` |
| `beatmap.ar` | `number` |
| `beatmap.arMs` | `number` |
| `beatmap.artist` | `text` |
| `beatmap.bpm` | `number` |
| `beatmap.creator` | `text` |
| `beatmap.cs` | `number` |
| `beatmap.csPx` | `number` |
| `beatmap.favourites` | `number` |
| `beatmap.hp` | `number` |
| `beatmap.length` | `number` |
| `beatmap.maxCombo` | `number` |
| `beatmap.od` | `number` |
| `beatmap.odMs` | `number` |
| `beatmap.passRate` | `number` |
| `beatmap.playCount` | `number` |
| `beatmap.rankedDate` | `text` |
| `beatmap.stars` | `number` |
| `beatmap.status` | `text` |
| `beatmap.title` | `text` |
| `beatmap.version` | `text` |
| `online.leaderboardRank` | `number` |
| `online.totalPp` | `number` |
| `play.accuracy` | `number` |
| `play.calculator` | `text` |
| `play.count100` | `number` |
| `play.count300` | `number` |
| `play.count50` | `number` |
| `play.countMiss` | `number` |
| `play.failedAt` | `number` |
| `play.failedFraction` | `number` |
| `play.fcPp` | `number` |
| `play.grade` | `text` |
| `play.maxCombo` | `number` |
| `play.mods` | `text` |
| `play.pp` | `number` |
| `play.score` | `number` |
| `play.ssPp` | `number` |
| `player.accuracy` | `number` |
| `player.badges` | `text` |
| `player.country` | `text` |
| `player.countryRank` | `number` |
| `player.globalRank` | `number` |
| `player.level` | `number` |
| `player.name` | `text` |
| `player.playCount` | `number` |
| `player.playTime` | `number` |
| `player.playedAt` | `text` |
| `player.pp` | `number` |

## Functions

An argument marked `?` may be left out, `...` may repeat. A function called with a missing
argument gives no value.

| Call | Result |
| --- | --- |
| `min(number, number...)` | `number` |
| `max(number, number...)` | `number` |
| `clamp(number, number, number)` | `number` |
| `abs(number)` | `number` |
| `round(number)` | `number` |
| `floor(number)` | `number` |
| `ceil(number)` | `number` |
| `mod(number, number)` | `number` |
| `lerp(number, number, number)` | `number` |
| `fixed(number, number)` | `text` |
| `thousands(number)` | `text` |
| `pad(number, number)` | `text` |
| `alpha(colour, number)` | `colour` |
| `mix(colour, colour, number)` | `colour` |
| `linear-gradient()` | `gradient` |
| `transition(number, number, easing)` | `number` |
| `since(text)` | `number` |
| `length(text)` | `number` |
| `slice(text, number, number?)` | `text` |
| `take(list, number, text?)` | `list` |
| `indexOf(list, text)` | `number` |
| `ellipsis(text, number)` | `text` |
| `initial(text)` | `text` |
| `initials(text, number)` | `text` |
| `upper(text)` | `text` |
| `hash(text)` | `number` |
| `pick(number, null, null...)` | `null` |
| `cubic-bezier(number, number, number, number)` | `easing` |
| `steps(number)` | `easing` |

A colour stop with a position inside `linear-gradient` is written `#rrggbb 80%` (the program reads it as a call of `stop`, which is not a function a pack writes).

### Easings

`linear`, `ease`, `ease-in`, `ease-out`, `ease-in-out`, `in-quad`, `out-quad`, `out-cubic`, `out-quint`, `out-back`, `out-elastic`, `cubic-bezier(a, b, c, d)` and `steps(n)`.

## Limits

A pack beyond any of them is refused whole when it is installed, never cut.

| Name | Value | Unit |
| --- | --- | --- |
| `zipBytes` | 20971520 | bytes |
| `unpackedBytes` | 67108864 | bytes |
| `entries` | 64 | - |
| `jsonBytes` | 262144 | bytes |
| `previewWidth` | 640 | pixels |
| `previewHeight` | 360 | pixels |
| `images` | 32 | - |
| `imageSide` | 4096 | pixels |
| `imageBytes` | 8388608 | bytes |
| `fonts` | 4 | - |
| `fontBytes` | 4194304 | bytes |
| `nodes` | 500 | - |
| `depth` | 16 | - |
| `repeatItems` | 200 | - |
| `primitives` | 2000 | - |
| `params` | 32 | - |
| `vars` | 64 | - |
| `keyframeSets` | 32 | - |
| `keyframesPerSet` | 16 | - |
| `animationsPerNode` | 8 | - |
| `expressionChars` | 512 | characters |
| `expressionTokens` | 200 | - |
| `expressionDepth` | 32 | - |
| `textChars` | 200 | characters |
| `wrappedTextChars` | 2000 | characters |
| `textValueChars` | 2000 | characters |
| `mods` | 32 | - |
| `keyPresses` | 400 | - |
| `leaderboardRows` | 100 | - |
| `strainSections` | 4000 | - |
| `historyStates` | 1000 | - |
| `pickCandidates` | 32 | - |
| `initialsWords` | 8 | - |
| `shadowBlur` | 32 | - |
| `nameChars` | 40 | characters |
| `authorChars` | 80 | characters |
| `licenseChars` | 80 | characters |
| `descriptionChars` | 300 | characters |
| `noticeChars` | 500 | characters |
| `helpChars` | 160 | characters |
| `boxWidth` | 3840 | pixels |
| `boxHeight` | 2160 | pixels |
| `errors` | 20 | - |
