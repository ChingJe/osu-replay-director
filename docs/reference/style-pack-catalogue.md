# Style pack catalogue

Everything a style pack may read or call, with the limits it has to stay within. This file is
generated from the tables the program checks packs against (`catalogue.ts`,
`catalogue-functions.ts` and `limits.ts` in `packages/core/src/style-packs`); do not edit it.
After a change to those tables, run `npm run generate:catalogue`.

Types are `number`, `boolean`, `text`, `colour`, `gradient`, `image`, `list`, `font` and
`easing`; no data (`null`) is a value of every type. `needs` name what the application loads
for a pack that reads the value: `performance` (the pp calculation), `online` (the osu! API),
`keys` (the key presses) and `hits` (the judgements as they happen).

## Format versions

`formatVersion` in `style.json` says which version of this format the pack is written for, from 1 to 6. A pack of an older version is read and drawn as it always was; a pack that uses something added by a later version than its own is refused.

- Version 1: everything in this reference that no version below adds.
- Version 2 adds `item.score.total` of `leaderboard.rows`, `follow` of a leaderboard pack with the values it opens (`follow.rows`, `follow.height`, `follow.liveSlot`, `follow.scrolled`, `follow.gap.slot`, `follow.gap.opacity`) and the fields of `follow.rows`.
- Version 3 adds `item.modStart` of `leaderboard.rows`, `item.modEnd` of `leaderboard.rows`, `item.hasModIcons` of `leaderboard.rows`, `item.icon` of `play.modList`, `item.icon.aspect` of `play.modList`, `item.icon` of `play.modBadges`, `item.icon.aspect` of `play.modBadges`, `item.hasModIcons` of `online.topPlays`, `item.icon` of `online.topPlays.mods`, `item.icon.aspect` of `online.topPlays.mods`, `item.icon` of `leaderboard.rowMods`, `item.icon.aspect` of `leaderboard.rowMods`, `rate.normal`, `play.hasModIcons`, `leaderboard.rowMods`, `theme.displayFont`, `theme.bodyFont`, `theme.numbersFont`, the font `jetbrains-mono`, the properties `overflow`, `textEdge`, `fitSpacing` and `endBefore` of a text, `slant` of its `plate` and `stepped` of a polygon; a pack of this version needs osu-replay-director 0.3.0 or later.
- Version 4 adds `hitError.bins`; a pack of this version needs osu-replay-director 0.4.0 or later.
- Version 5 adds `item.speed` of `leaderboard.rows`, `beatmap.stars`, `beatmap.stars.text`, `keys.used`, `keys.usedPresses`, `scene.finalTag`, `opacity()`, `theme.edited.text`, `theme.edited.muted`, `theme.edited.judgement.miss`, `orientation` of a style made for vertical videos, `onChip` of a text, `shadowIsPrint` of a text, `outlineEdge` of a rectangle, ellipse or polygon; a pack of this version needs osu-replay-director 0.4.0 or later.
- Version 6 adds `failed.time`, `player.flag`, `player.flag.ratio`, `k1.sinceDown`, `k2.sinceDown`, `k1.sinceUp`, `k2.sinceUp`, `cursor.x`, `cursor.y`, `left.pp`, `right.pp`, `left.score`, `right.score`, `left.failed.time`, `right.failed.time`, `token.flag`, `token.flag.ratio`, `sqrt()`, `atan2()`, `cursorSmooth()`, `under` of a parameter, `optional` of a child of a row that hugs and has `fitWidth`, `scene.fade`, an expression as `scene.out`, the element types `character` and `comparison`, `plays` of a card for videos of two plays, and what it reads of each, `play.unstableRate` of a card, `balance` of a text; a pack of this version needs osu-replay-director 0.5.0 or later.

## Values

What a pack reads in play. A **general** value can be read by any element; the application
prepares what it needs (`needs`) only when a pack reads a value that depends on it. A
value with no data is no value (`null`); a pack decides what to show then.

| Name | Type | Unit | Needs | Meaning |
| --- | --- | --- | --- | --- |
| `accuracy` | `number` | - | - | Accuracy so far, from 0 to 1. |
| `accuracy.text` | `text` | - | - | Accuracy written as the client writes it, without the percent sign (`98.76`; write `{accuracy.text}%` to show one): stable rounds to the nearest hundredth, lazer down. |
| `beat.bpm` | `number` | BPM | - | Tempo as heard: the tempo of the red line in effect times the clock rate (a line of 120 at rate 1.5 is 180), from the same line as `beat.length`. `beatmap.bpm` is the value of the BPM widget instead; without timing points it has no value, and this gives the default of 60. |
| `beat.inMeasure` | `number` | - | - | Beat of the measure, from 0 (the red line’s meter); no value before the first red line. |
| `beat.index` | `number` | - | - | Whole beats since the red line in effect (counts again from 0 at a tempo change); no value before the first red line. |
| `beat.length` | `number` | ms | - | Length of one beat as heard: the red line’s divided by the clock rate. Before the first red line, the first one’s. |
| `beat.phase` | `number` | - | - | Where the time is inside the beat, from 0 up to (not including) 1; no value before the first red line. |
| `beatmap.ar` | `number` | - | - | Approach rate under the play’s mods, as the clock rate makes it feel. |
| `beatmap.artist` | `text` | - | - | Artist of the beatmap. |
| `beatmap.background` | `image` | - | - | The beatmap’s background picture; no value without one. |
| `beatmap.bpm` | `number` | BPM | - | Tempo as heard, as the BPM widget shows it (it ignores a line with a beat length of 0 or less); no value without timing points. In a scene the name is the scene field of the same name (see Scenes). |
| `beatmap.creator` | `text` | - | - | Mapper of the beatmap. |
| `beatmap.cs` | `number` | - | - | Circle size under the play’s mods. |
| `beatmap.hp` | `number` | - | - | HP drain under the play’s mods. |
| `beatmap.length` | `number` | ms | - | Length from the first object to the end of the last, in real time. |
| `beatmap.maxCombo` | `number` | - | - | Combo of a full combo on this beatmap. |
| `beatmap.od` | `number` | - | - | Overall difficulty under the play’s mods, as the clock rate makes it feel. |
| `beatmap.stars` | `number` | - | `performance` | Star rating of the whole beatmap under the play’s mods, the same all through the play (`stars` follows the play). Needs `formatVersion` 5. |
| `beatmap.stars.text` | `text` | - | `performance` | `beatmap.stars` as written, rounded down to two decimals, with no star (`5.99` for 5.996). Needs `formatVersion` 5. |
| `beatmap.title` | `text` | - | - | Title of the beatmap. |
| `beatmap.version` | `text` | - | - | Difficulty name of the beatmap. |
| `beatmapTime` | `number` | ms | - | Time in the beatmap (real time times the clock rate). |
| `client` | `text` | - | - | The game the play is judged by: `stable` or `lazer`. |
| `combo` | `number` | - | `hits` | Current combo. |
| `combo.max` | `number` | - | `hits` | Highest combo of the play so far. |
| `count.great` | `number` | - | `hits` | Number of 300s so far. |
| `count.meh` | `number` | - | `hits` | Number of 50s so far. |
| `count.miss` | `number` | - | `hits` | Number of misses so far. |
| `count.ok` | `number` | - | `hits` | Number of 100s so far. |
| `count.sliderBreak` | `number` | - | `hits` | Number of slider breaks so far. |
| `countdown.active` | `boolean` | - | - | True while an intro or break countdown shows. |
| `countdown.opacity` | `number` | - | - | Opacity the countdown is drawn with, 0 to 1. |
| `countdown.progress` | `number` | - | - | Fraction of the countdown that is left, from 1 down to 0. |
| `countdown.seconds` | `number` | s | - | Whole seconds left of the countdown, at least 1. |
| `cursor.x` | `number` | - | - | Where the cursor is across the playfield: -1 at its left edge, 0 in the middle, 1 at its right, held at the edge outside it. It is where the replay’s cursor is at that moment, between its records, also in a failure effect; no value without a cursor (an element that shows the result of the play, a play with no cursor). Needs `formatVersion` 6. |
| `cursor.y` | `number` | - | - | Where the cursor is down the playfield: -1 at its top edge, 0 in the middle, 1 at its bottom, held at the edge outside it; no value without a cursor (see `cursor.x`). Needs `formatVersion` 6. |
| `failed` | `boolean` | - | - | True once the play has failed. |
| `failed.time` | `number` | ms | - | The time in the beatmap at which the play failed and stopped, from then on: compare it with `beatmapTime`. No value before, for a play that did not stop, and for one that goes on after failing. Needs `formatVersion` 6. |
| `grade` | `text` | - | - | Grade so far as a letter (`SS`, `S`, `A`, `B`, `C`, `D`, `F`); silver and gold are one letter. |
| `grade.colour` | `colour` | - | - | The colour the grade is drawn in (tells silver and gold apart). |
| `hitError.unstableRate` | `number` | - | `hits` | Unstable rate of the hits so far; no value before the first hit. |
| `hitWindow.great` | `number` | ms | - | Half-width of the window of a 300 under the play’s mods. |
| `hitWindow.meh` | `number` | ms | - | Half-width of the window of a 50 under the play’s mods. |
| `hitWindow.ok` | `number` | ms | - | Half-width of the window of a 100 under the play’s mods. |
| `hp` | `number` | - | - | Health, from 0 (empty) to 1 (full). |
| `inBreak` | `boolean` | - | - | True inside a break of the beatmap. |
| `k1.bpm` | `number` | BPM | `keys` | How fast the first key is pressed, in half-beat BPM: the presses per minute (60000 divided by the mean of the last 4 intervals between its presses, in real ms, so a speed mod shows the speed heard), halved. It is 0 with fewer than 2 presses in a run (presses more than 1,000 ms apart start a new run) and once the key has been idle for more than 1,000 ms; before that it falls continuously, the time since the last press counting as the interval once it is longer than the usual one. Two keys alternating 1/4 notes at 200 BPM show 200 each, as does one key tapping 1/2 notes at 200 BPM. |
| `k1.count` | `number` | - | `keys` | Presses of the first key so far. |
| `k1.label` | `text` | - | `keys` | Label of the first key (`K1`). |
| `k1.pressed` | `boolean` | - | `keys` | True while the first key is down. |
| `k1.sinceDown` | `number` | ms | `keys` | Real ms since the first key last went down, counted or not (as `since()` measures it, of one key); no value before the first time, nor without key data. Needs `formatVersion` 6. |
| `k1.sinceUp` | `number` | ms | `keys` | Real ms since the first key last came up (as `since()` measures it, of one key); no value before the first time, nor without key data. Needs `formatVersion` 6. |
| `k2.bpm` | `number` | BPM | `keys` | How fast the second key is pressed (see `k1.bpm`). |
| `k2.count` | `number` | - | `keys` | Presses of the second key so far. |
| `k2.label` | `text` | - | `keys` | Label of the second key (`K2`). |
| `k2.pressed` | `boolean` | - | `keys` | True while the second key is down. |
| `k2.sinceDown` | `number` | ms | `keys` | Real ms since the second key last went down, counted or not (as `since()` measures it, of one key); no value before the first time, nor without key data. Needs `formatVersion` 6. |
| `k2.sinceUp` | `number` | ms | `keys` | Real ms since the second key last came up (as `since()` measures it, of one key); no value before the first time, nor without key data. Needs `formatVersion` 6. |
| `kiai` | `boolean` | - | - | True while the timing point in effect has kiai time on. |
| `leaderboard.filter` | `text` | - | `online`, `performance`, `board` | The mods the leaderboard lists, as combinations joined by `, ` (`NM` for none); empty for all scores; no value without a leaderboard. |
| `leaderboard.liveRank` | `number` | - | `online`, `performance`, `board` | Rank of the play on the leaderboard right now, among the first 50 or 100 scores the osu! API gave; no value where it is not known (below all of them, when the API had more). |
| `leaderboard.order` | `text` | - | `online`, `performance`, `board` | How the leaderboard ranks: `pp` or `score` (by score when the scores or the play have no pp, whatever was asked); no value without a leaderboard. |
| `play.hasModIcons` | `boolean` | - | - | True when the skin the clip chose has an icon for at least one of `play.modList` (not merely when a skin is chosen). Needs `formatVersion` 3. |
| `play.modList` | `list` | - | - | The mods of the play, one item each, in the order players write them; empty for a play without mods and when the clip hides every mod of the play. |
| `play.mods` | `text` | - | - | The mods as acronyms in the order players write them (`HDDTHR`); `NM` for a play without mods; empty when the clip hides every mod of the play. |
| `player.accuracy` | `number` | - | `online` | Ranked accuracy of the player, from the osu! API. |
| `player.avatar` | `image` | - | `online` | The player’s avatar; no value without the osu! API. |
| `player.country` | `text` | - | `online` | The player’s country code (`JP`), from the osu! API. |
| `player.countryRank` | `number` | - | `online` | Country rank of the player, from the osu! API. |
| `player.flag` | `image` | - | `online` | The flag of the player’s country at its own shape; no value without the osu! API, or when the application has no flag for the code. Needs `formatVersion` 6. |
| `player.flag.ratio` | `number` | - | `online` | Width over height of the flag: 4:3 for most, 1 for Switzerland, narrower for Nepal; 1 when there is no flag. Needs `formatVersion` 6. |
| `player.globalRank` | `number` | - | `online` | Global rank of the player, from the osu! API. |
| `player.level` | `number` | - | `online` | Level of the player, from the osu! API. |
| `player.name` | `text` | - | - | Name of the player of the replay (Auto’s name for Auto). |
| `player.playCount` | `number` | - | `online` | Play count of the player, from the osu! API. |
| `player.pp` | `number` | pp | `online` | Total pp of the player, from the osu! API. |
| `pp` | `number` | pp | `performance` | The pp of the play so far. |
| `pp.fc` | `number` | pp | `performance` | The pp of the play if it were a full combo with its accuracy, as one figure for the whole play: the end-of-play figure, which does not change while the play goes on (`pp.fcNow` is the live one). |
| `pp.fcNow` | `number` | pp | `performance` | The pp the play would get if it were a full combo from here on, with the 100s and 50s so far: a miss counts as a 300, so only a 100 or a 50 lowers it; the SS pp before the first hit. |
| `pp.ss` | `number` | pp | `performance` | The pp of a perfect play of the beatmap with the same mods. |
| `progress` | `number` | - | - | Song progress from the first object to the end of the last, 0 to 1. |
| `progress.elapsed` | `number` | ms | - | Time since the first object, in real time. |
| `progress.intro` | `boolean` | - | - | True before the first object. |
| `progress.total` | `number` | ms | - | Time from the first object to the end of the last, in real time. |
| `rate` | `number` | - | - | Clock rate of the play: 1.5 with DT, 0.75 with HT, 1 otherwise. |
| `rate.normal` | `number` | - | - | The clock rate the play’s speed mod has when it is not set to a rate of its own: 1.5 with DT or NC, 0.75 with HT or DC, 1 without one. `rate` is different from it exactly when the speed is a custom one (`rate` 1.3 with DT). Needs `formatVersion` 3. |
| `score` | `number` | - | - | Score so far. |
| `skip.visible` | `boolean` | - | - | True while the skip button shows. |
| `stars` | `number` | - | `performance` | Star rating of the beatmap under the play’s mods, so far. |
| `stars.colour` | `colour` | - | `performance` | The colour of the star rating, from the number `stars.text` shows. |
| `stars.text` | `text` | - | `performance` | The star rating as written, rounded down to two decimals, with no star (`5.99` for 5.996). |
| `time` | `number` | ms | - | Time of the play in real time (the beatmap time divided by the clock rate). |

### Values of one element

Lists and an element’s own layout data, open only to the element named.

| Name | Element | Type | Unit | Needs | Meaning |
| --- | --- | --- | --- | --- | --- |
| `follow.gap.opacity` | `leaderboard` | `number` | - | `online`, `performance` | How visible the break is, from 0 to 1: it appears as the play’s place becomes unknown. |
| `follow.gap.slot` | `leaderboard` | `number` | rows | `online`, `performance` | Where the break between the last score the board lists (the first 50 or 100 the osu! API gave) and a play of unknown place goes; no value while the place is known. |
| `follow.height` | `leaderboard` | `number` | rows | `online`, `performance` | How high the window is: its rows, fewer while the list is shorter; a fraction while it changes. |
| `follow.liveSlot` | `leaderboard` | `number` | rows | `online`, `performance` | Where the play’s row stands in the window. |
| `follow.rows` | `leaderboard` | `list` | - | `online`, `performance` | The rows in the window right now, the website’s in order and the play’s last: the fields of `leaderboard.rows` (with the place the row shows in `rank` and `rank.text`) and `slot` and `fade`. At most the window’s rows and two more. |
| `follow.scrolled` | `leaderboard` | `number` | - | `online`, `performance` | How far the list is scrolled, from 0 (the first score is at the top) to 1 (a whole row or more is above the window). |
| `hitError.average` | `hitError` | `number` | ms | `hits` | Mean hit error, smoothed. |
| `hitError.bins` | `hitError` | `list` | - | `hits` | The distribution of every hit so far over the 50 window: 21 bins, early to late. Needs `formatVersion` 4. |
| `hitError.marks` | `hitError` | `list` | - | `hits` | The recent hits as marks, oldest first. |
| `keys.presses` | `keys` | `list` | - | `keys` | The key presses of the last 10 seconds, oldest first. |
| `keys.used` | `keys` | `list` | - | `keys` | The keys the play uses, one to four: the left and the right key, then the mouse buttons of a play on the keyboard. A key is in it when the game counts a press of it anywhere in the play; when it counts none, the left and the right key are. Needs `formatVersion` 5. |
| `keys.usedPresses` | `keys` | `list` | - | `keys` | The presses of the last 10 seconds of every key in `keys.used`, oldest first. Needs `formatVersion` 5. |
| `leaderboard.rowMods` | `leaderboard` | `list` | - | `online`, `performance` | The mods of all the rows of `leaderboard.rows`, one after the other (`modStart` and `modEnd` of a row say which are its). Needs `formatVersion` 3. |
| `leaderboard.rows` | `leaderboard` | `list` | - | `online`, `performance` | The rows of the live leaderboard, best first. |
| `left.failed.time` | `comparison` | `number` | ms | - | `failed.time` of the play on the left (above in a vertical video). Needs `formatVersion` 6. |
| `left.pp` | `comparison` | `number` | pp | `performance` | The pp so far of the play on the left (above in a vertical video). A value without a side is the first play’s, whichever side that is on. Needs `formatVersion` 6. |
| `left.score` | `comparison` | `number` | - | `hits` | The score so far of the play on the left (above in a vertical video) out of a million, as osu!lazer scores: a lazer replay’s judgements, and a stable replay’s counted by lazer’s formula, which is not the score osu!stable showed. Both get today’s mod multipliers, as on the website, so a lazer replay of an older release may have shown another total. Mods can take it above a million. Needs `formatVersion` 6. |
| `right.failed.time` | `comparison` | `number` | ms | - | `failed.time` of the play on the right (below in a vertical video). Needs `formatVersion` 6. |
| `right.pp` | `comparison` | `number` | pp | `performance` | The pp so far of the play on the right (below in a vertical video). A value without a side is the first play’s, whichever side that is on. Needs `formatVersion` 6. |
| `right.score` | `comparison` | `number` | - | `hits` | The score so far of the play on the right (below in a vertical video) out of a million, as osu!lazer scores: a lazer replay’s judgements, and a stable replay’s counted by lazer’s formula, which is not the score osu!stable showed. Both get today’s mod multipliers, as on the website, so a lazer replay of an older release may have shown another total. Mods can take it above a million. Needs `formatVersion` 6. |
| `strains` | `strainGraph` | `list` | - | `performance` | The strain graph, one item per section. |
| `strains.position` | `strainGraph` | `number` | - | `performance` | Where the time is on the strain graph, 0 to 1 of its width. |
| `strains.readingPeak` | `strainGraph` | `number` | - | `performance` | The highest reading strain on the strain graph, 0 to 1 of its height. |

### Values `transition()` can smooth

`hp`, `combo`, `combo.max`, `score`, `pp`, `pp.fcNow`, `left.pp`, `right.pp`, `left.score`, `right.score`, `accuracy`, `count.great`, `count.ok`, `count.meh`, `count.miss`, `count.sliderBreak`, `k1.count`, `k2.count`

### Names that are not play values

Read like values, but from the element itself, not from the play. `--name` reads a parameter
or variable of the pack, and an easing name (see Easings) is a value of type `easing`.

| Name | Type | Unit | Open in | Meaning |
| --- | --- | --- | --- | --- |
| `box.width` | `number` | reference px | every element | Width of the pack’s natural box (the element’s actual box when the pack fills it). |
| `box.height` | `number` | reference px | every element | Height of the pack’s natural box (the element’s actual box when the pack fills it). |
| `index` | `number` | - | inside a `repeat` | Place of the item in the `repeat`, from 0. |
| `count` | `number` | - | inside a `repeat` | Number of items the `repeat` draws. |
| `slot` | `number` | - | the item of a `repeat` that moves | Place the moving item stands at, from 0 (a `repeat` that moves its items). |
| `first.x` | `number` | px | the `before` and `after` points of a polygon | Horizontal place of the polygon’s first point. |
| `first.y` | `number` | px | the `before` and `after` points of a polygon | Vertical place of the polygon’s first point. |
| `last.x` | `number` | px | the `before` and `after` points of a polygon | Horizontal place of the polygon’s last point. |
| `last.y` | `number` | px | the `before` and `after` points of a polygon | Vertical place of the polygon’s last point. |

## List fields

The fields of the items of each list value, read as `item.<field>` inside a `repeat`.

### `hitError.marks`

| Field | Type | Unit | Meaning |
| --- | --- | --- | --- |
| `offset` | `number` | ms | How early (negative) or late (positive) the hit was. |
| `result` | `number` | - | What the hit was: 300, 100 or 50. |
| `fade` | `number` | - | How far the mark has faded, from 0 (new) to just under 1. |

### `hitError.bins`

| Field | Type | Unit | Meaning |
| --- | --- | --- | --- |
| `offset` | `number` | ms | The middle of the bin: how early (negative) or late (positive) a hit in its middle was, in beatmap ms like `hitWindow.*` and the offsets of `hitError.marks`, whatever the speed of the play. |
| `count` | `number` | - | How many hits are in the bin so far. |
| `height` | `number` | - | `count` as a share of the highest count of the bins, or of 4 while that is lower, 0 to 1. |
| `result` | `number` | - | The window the middle of the bin is in: 300, 100 or 50 (a hit in the bin may be in the next window). |
| `lit` | `number` | - | How new the latest hit in the bin is: 1 as it lands, falling to 0 over 350 ms of real time; 0 for the other bins. |

### `keys.presses`

| Field | Type | Unit | Meaning |
| --- | --- | --- | --- |
| `key` | `number` | - | Which key: 1 or 2. |
| `start` | `number` | ms | When the key went down, in real time of the play. |
| `end` | `number` | ms | When the key came up (the frame’s time while still held), in real time. |
| `beatmapStart` | `number` | ms | When the key went down, in beatmap time. |
| `beatmapEnd` | `number` | ms | When the key came up (the frame’s time while still held), in beatmap time. |

### `keys.used`

| Field | Type | Unit | Meaning |
| --- | --- | --- | --- |
| `key` | `number` | - | Which key: 1 and 2 are the left and the right key, 3 and 4 the mouse buttons of a play on the keyboard. |
| `label` | `text` | - | The key’s name: `K1`, `K2`, `M1` or `M2`. |
| `pressed` | `boolean` | - | True while the key is down. |

### `keys.usedPresses`

| Field | Type | Unit | Meaning |
| --- | --- | --- | --- |
| `lane` | `number` | - | Which item of `keys.used` the key is, from 1. |
| `start` | `number` | ms | When the key went down, in real time of the play. |
| `end` | `number` | ms | When the key came up (the frame’s time while still held), in real time. |
| `beatmapStart` | `number` | ms | When the key went down, in beatmap time. |
| `beatmapEnd` | `number` | ms | When the key came up (the frame’s time while still held), in beatmap time. |

### `strains`

| Field | Type | Unit | Meaning |
| --- | --- | --- | --- |
| `x` | `number` | - | Middle of the section, 0 to 1 of the graph’s width. |
| `aim` | `number` | - | Aim strain of the section, smoothed, 0 to 1 (1 is the highest of aim, speed and reading). |
| `speed` | `number` | - | Speed strain of the section, smoothed, 0 to 1 (1 is the highest of aim, speed and reading). |
| `reading` | `number` | - | Reading strain of the section, smoothed, 0 to 1 (1 is the highest of aim, speed and reading). |
| `total` | `number` | - | Aim, speed, reading and flashlight strain of the section added and smoothed, 0 to 1 of its own highest. |
| `readingPart` | `number` | - | The part of `total` that reading makes up, 0 to `total`: the top segment of a bar. |

### `leaderboard.rows`

| Field | Type | Unit | Meaning |
| --- | --- | --- | --- |
| `rank` | `number` | - | Place of the row, from 1; no value for the live row where its place is not known. |
| `rank.text` | `text` | - | The place as text, without `#` (`4`), `—` where it is not known. |
| `name` | `text` | - | Player’s name. |
| `avatar` | `image` | - | Player’s avatar; no value without one. |
| `pp` | `number` | pp | pp of the score; no value for the live row of Auto. |
| `score` | `number` | - | Score, in the units of the leaderboard’s `order`. |
| `score.total` | `number` | - | The total score whatever the `order`: stable’s score for a stable play, the standardised total for a lazer play; this play’s so far for the live row. No value for a score set only in lazer when the play is stable. Needs `formatVersion` 2. |
| `accuracy` | `number` | - | Accuracy, 0 to 1. |
| `combo.max` | `number` | - | Highest combo of the score. |
| `count.miss` | `number` | - | Misses of the score. |
| `mods` | `text` | - | Mods as acronyms written together in the order players write them (`HDDTHR`), without Classic. |
| `speed` | `number` | - | How fast the score’s speed mod runs when that is a rate of its own (1.15 for `DT` at 1.15×); no value at the mod’s usual rate, without a speed mod, and when it is not known. Needs `formatVersion` 5. |
| `grade` | `text` | - | Grade letter of the score (`F` once the live play failed). |
| `grade.colour` | `colour` | - | The colour the grade is drawn in. |
| `accuracy.text` | `text` | - | Accuracy as the client writes it, without the percent sign (`98.76`; write `{item.accuracy.text}%` to show one). |
| `live` | `boolean` | - | True for the row of the play being shown. |
| `modStart` | `number` | - | Where the row’s mods start in `leaderboard.rowMods`. Needs `formatVersion` 3. |
| `modEnd` | `number` | - | Where the row’s mods end in `leaderboard.rowMods` (not included). Needs `formatVersion` 3. |
| `hasModIcons` | `boolean` | - | True when the skin the clip chose has an icon for at least one of the row’s mods (not merely when a skin is chosen). A style draws the mods it has no icon for as badges next to the icons, and all of them in its own way when this is false. Needs `formatVersion` 3. |

Moves: the `key` of a moving item may read `name`, `live`, `rank`.

### `play.modList`

| Field | Type | Unit | Meaning |
| --- | --- | --- | --- |
| `acronym` | `text` | - | The mod’s acronym (`HD`). |
| `icon` | `image` | - | The skin’s icon for the mod, its transparent edges trimmed; no value when the clip chose no skin, the skin has no icon for the mod, or the mod is written as more than its acronym. Needs `formatVersion` 3. |
| `icon.aspect` | `number` | - | The icon’s width divided by its height after the trim, at most 2.1; no value without an icon. Needs `formatVersion` 3. |

### `status.list`

| Field | Type | Unit | Meaning |
| --- | --- | --- | --- |
| `text` | `text` | - | The fact (`#1`, `NEW TOP PLAY`, `FC`, `2 MISSES`). |
| `kind` | `text` | - | What kind of fact it is: `first`, `topPlay`, `fc` or `miss`; no value for none. |

### `caption.parts`

| Field | Type | Unit | Meaning |
| --- | --- | --- | --- |
| `text` | `text` | - | The words of the run, without the braces and the spaces at its ends. |
| `accent` | `boolean` | - | True for the words that were inside `{…}`. |
| `space` | `boolean` | - | True when a space came before the run (not for the first run). |

### `player.badgeImages`

| Field | Type | Unit | Meaning |
| --- | --- | --- | --- |
| `image` | `image` | - | The badge’s picture. |
| `description` | `text` | - | What the badge was awarded for. |

### `play.modBadges`

| Field | Type | Unit | Meaning |
| --- | --- | --- | --- |
| `acronym` | `text` | - | The mod’s acronym (`HD`), or `NM`. |
| `icon` | `image` | - | The skin’s icon for the mod, its transparent edges trimmed; no value when the clip chose no skin, the skin has no icon for the mod, or the mod is written as more than its acronym. Needs `formatVersion` 3. |
| `icon.aspect` | `number` | - | The icon’s width divided by its height after the trim, at most 2.1; no value without an icon. Needs `formatVersion` 3. |

### `player.monthlyPlays`

| Field | Type | Unit | Meaning |
| --- | --- | --- | --- |
| `x` | `number` | - | Where the month is along the chart, 0 to 1. |
| `y` | `number` | - | The month’s count as a share of the axis’s top, 0 to 1. |
| `count` | `number` | - | Plays in the month. |
| `month` | `text` | - | The month written short (`Mar 2024`). |
| `year` | `text` | - | The month’s year (`2024`). |
| `yearLabel` | `text` | - | The year, for the months the axis writes a year under (a January, not every year); no value for the others. |
| `peak` | `boolean` | - | True for the month with the most plays (the first of them). |

### `player.monthlyPlays.ticks`

| Field | Type | Unit | Meaning |
| --- | --- | --- | --- |
| `y` | `number` | - | Where the tick is, as a share of the axis’s top, 0 to 1. |
| `label` | `text` | - | The tick’s number written short (`1.5k`). |

### `player.monthlyPlays.years`

| Field | Type | Unit | Meaning |
| --- | --- | --- | --- |
| `x` | `number` | - | Where the year’s January is along the chart, 0 to 1. |
| `label` | `text` | - | The year (`2024`). |

### `beatmap.strainCurve`

| Field | Type | Unit | Meaning |
| --- | --- | --- | --- |
| `x` | `number` | - | Where the section is along the beatmap, 0 to 1. |
| `value` | `number` | - | The strain of the section: the skills added (aim, speed, reading and flashlight), smoothed over three sections, as a share of the highest, 0 to 1. It is `aim + speed + reading + flashlight`. |
| `aim` | `number` | - | The aim part of `value`, 0 to 1. |
| `speed` | `number` | - | The speed part of `value`, 0 to 1. |
| `reading` | `number` | - | The reading part of `value`, 0 to 1. |
| `flashlight` | `number` | - | The flashlight part of `value`, 0 to 1; 0 without flashlight. |

### `beatmap.strainCurve.ticks`

| Field | Type | Unit | Meaning |
| --- | --- | --- | --- |
| `x` | `number` | - | Where the tick is along the curve, 0 to 1. |
| `label` | `text` | - | The time of the tick since the first strain section, `m:ss`. |

### `play.judgements`

| Field | Type | Unit | Meaning |
| --- | --- | --- | --- |
| `name` | `text` | - | The judgement’s name: `300`, `100`, `50` or `Miss`. |
| `kind` | `text` | - | Which it is: `great`, `ok`, `meh` or `miss`. |
| `count` | `number` | - | How many of them the play has. |
| `text` | `text` | - | The count as written (`1,284`). |
| `share` | `number` | - | The count as a share of all four, 0 to 1 (0 when there are none). |
| `countBefore` | `number` | - | The counts of the judgements before this one added up: where a bar of the counts starts this one. |
| `usedBefore` | `number` | - | How many of the judgements before this one have a count. |

### `online.topPlays`

| Field | Type | Unit | Meaning |
| --- | --- | --- | --- |
| `at` | `number` | - | Where the score is in the website’s list of the player’s best, from 0 (for this play, where it takes a place). |
| `rank` | `number` | - | The place of the row once this play is among them, from 1. |
| `live` | `boolean` | - | True for the row of this play. |
| `grade` | `text` | - | Grade letter of the score. |
| `grade.colour` | `colour` | - | The colour the grade is drawn in. |
| `combo.max` | `number` | - | Highest combo of the score. |
| `accuracy.text` | `text` | - | Accuracy as the client writes it, with the percent sign (`98.76%`); unlike the rows of a leaderboard. |
| `pp` | `number` | pp | pp of the score; no value for a score without pp. |
| `ago` | `text` | - | How long ago it was set, as of when the website was asked (`5d ago`); `this play` for this play. |
| `title` | `text` | - | The beatmap’s title; this play’s own for this play; no value when the website sent none. |
| `version` | `text` | - | The difficulty’s name; no value when the website sent none. |
| `cover` | `image` | - | The beatmap’s cover; the background of this beatmap for this play. No value for a row out of view (see `online.topPlays.first`) or when it could not be had. |
| `modStart` | `number` | - | Where the row’s mods start in `online.topPlays.mods`. |
| `modEnd` | `number` | - | Where the row’s mods end in `online.topPlays.mods` (not included). |
| `hasModIcons` | `boolean` | - | True when the skin the clip chose has an icon for at least one of the row’s mods (not merely when a skin is chosen). Needs `formatVersion` 3. |

### `online.topPlays.mods`

| Field | Type | Unit | Meaning |
| --- | --- | --- | --- |
| `acronym` | `text` | - | The mod’s acronym (`HD`). |
| `icon` | `image` | - | The skin’s icon for the mod, its transparent edges trimmed; no value when the clip chose no skin, the skin has no icon for the mod, or the mod is written as more than its acronym. Needs `formatVersion` 3. |
| `icon.aspect` | `number` | - | The icon’s width divided by its height after the trim, at most 2.1; no value without an icon. Needs `formatVersion` 3. |

### `leaderboard.rowMods`

| Field | Type | Unit | Meaning |
| --- | --- | --- | --- |
| `acronym` | `text` | - | The mod’s acronym (`HD`). |
| `icon` | `image` | - | The skin’s icon for the mod, its transparent edges trimmed; no value when the clip chose no skin, the skin has no icon for the mod, or the mod is written as more than its acronym. Needs `formatVersion` 3. |
| `icon.aspect` | `number` | - | The icon’s width divided by its height after the trim, at most 2.1; no value without an icon. Needs `formatVersion` 3. |

### `follow.rows`

| Field | Type | Unit | Meaning |
| --- | --- | --- | --- |
| `rank` | `number` | - | Place of the row, from 1; no value for the live row where its place is not known. |
| `rank.text` | `text` | - | The place as text, without `#` (`4`), `—` where it is not known. |
| `name` | `text` | - | Player’s name. |
| `avatar` | `image` | - | Player’s avatar; no value without one. |
| `pp` | `number` | pp | pp of the score; no value for the live row of Auto. |
| `score` | `number` | - | Score, in the units of the leaderboard’s `order`. |
| `score.total` | `number` | - | The total score whatever the `order`: stable’s score for a stable play, the standardised total for a lazer play; this play’s so far for the live row. No value for a score set only in lazer when the play is stable. Needs `formatVersion` 2. |
| `accuracy` | `number` | - | Accuracy, 0 to 1. |
| `combo.max` | `number` | - | Highest combo of the score. |
| `count.miss` | `number` | - | Misses of the score. |
| `mods` | `text` | - | Mods as acronyms written together in the order players write them (`HDDTHR`), without Classic. |
| `speed` | `number` | - | How fast the score’s speed mod runs when that is a rate of its own (1.15 for `DT` at 1.15×); no value at the mod’s usual rate, without a speed mod, and when it is not known. Needs `formatVersion` 5. |
| `grade` | `text` | - | Grade letter of the score (`F` once the live play failed). |
| `grade.colour` | `colour` | - | The colour the grade is drawn in. |
| `accuracy.text` | `text` | - | Accuracy as the client writes it, without the percent sign (`98.76`; write `{item.accuracy.text}%` to show one). |
| `live` | `boolean` | - | True for the row of the play being shown. |
| `modStart` | `number` | - | Where the row’s mods start in `leaderboard.rowMods`. Needs `formatVersion` 3. |
| `modEnd` | `number` | - | Where the row’s mods end in `leaderboard.rowMods` (not included). Needs `formatVersion` 3. |
| `hasModIcons` | `boolean` | - | True when the skin the clip chose has an icon for at least one of the row’s mods (not merely when a skin is chosen). A style draws the mods it has no icon for as badges next to the icons, and all of them in its own way when this is false. Needs `formatVersion` 3. |
| `slot` | `number` | rows | Where the row’s top is in the window, from 0 at the top of the window: a fraction while rows move, below 0 while one leaves at the top. Needs `formatVersion` 2. |
| `fade` | `number` | - | How visible the row is, from 0 to 1: rows fade out at the bottom of the window and a row passing the play’s row goes under it. It is 1 for the play’s row. A row leaving at the top is not faded here (`slot` below 0 says so). Needs `formatVersion` 2. |

## Events

Start an animation (`on`), give `since()` its time and are read as `event.<field>` in the
keyframes they start.

| Name | When | Fields | Needs | Open to |
| --- | --- | --- | --- | --- |
| `hit` | A hit was judged. | `result` (number): What the hit was: 300, 100 or 50.<br>`offset` (number, ms): How early (negative) or late (positive) the hit was. | `hits` | every element |
| `miss` | A miss was judged. | - | `hits` | every element |
| `sliderBreak` | A slider was broken. | - | `hits` | every element |
| `combo.increase` | The combo grew by one. | `value` (number): The combo now. | `hits` | every element |
| `combo.break` | The combo was broken. | `lost` (number): The combo that was lost. | `hits` | every element |
| `fail` | The play failed. | - | - | every element |
| `break.start` | A break began. | - | - | every element |
| `break.end` | A break ended. | - | - | every element |
| `key.down` | A key went down. | `key` (number): Which key: 1 or 2. | `keys` | every element |
| `key.up` | A key came up. | `key` (number): Which key: 1 or 2. | `keys` | every element |
| `scene.enter` | The scene starts. | - | - | scenes only |
| `scene.exit` | The card starts to fade out, 400 ms before the end of the scene unless the pack’s `scene` says another `out`. The animations it starts and `since(scene.exit)` run in real ms, as the fade does, also in a scene whose own time runs faster. | - | - | scenes only |

## Theme

| Name | Type | Unit | Meaning |
| --- | --- | --- | --- |
| `theme.accent` | `colour` | - | The accent colour. |
| `theme.text` | `colour` | - | The colour of text. |
| `theme.muted` | `colour` | - | The colour of less important text. |
| `theme.soft` | `colour` | - | A tone between the text colour and the muted one, for secondary values. |
| `theme.faint` | `colour` | - | A tone fainter than the muted colour, for axis ticks and dates. |
| `theme.surface` | `colour` | - | The colour of plates, with the theme’s opacity. |
| `theme.surfaceSolid` | `colour` | - | The colour of plates without the opacity: for a shade mixed from the surface, or a swatch standing on a plate. |
| `theme.surfaceAlpha` | `number` | - | The opacity of plates, 0 to 1: `alpha(colour, theme.surfaceAlpha)` looks like a plate. |
| `theme.border` | `colour` | - | The colour of borders. |
| `theme.judgement.great` | `colour` | - | The colour of a 300. |
| `theme.judgement.ok` | `colour` | - | The colour of a 100. |
| `theme.judgement.meh` | `colour` | - | The colour of a 50. |
| `theme.judgement.miss` | `colour` | - | The colour of a miss. |
| `theme.edited.text` | `boolean` | - | True when the colour of text was picked for the clip, false when it is the one of the theme it started from. Needs `formatVersion` 5. |
| `theme.edited.muted` | `boolean` | - | True when `theme.muted` was picked for the clip (see `theme.edited.text`). Needs `formatVersion` 5. |
| `theme.edited.judgement.miss` | `boolean` | - | True when `theme.judgement.miss` was picked for the clip (see `theme.edited.text`). Needs `formatVersion` 5. |
| `theme.plate` | `text` | - | How the theme draws plates: `solid`, `outline` or `none`. |
| `theme.shadow` | `number` | - | Strength, 0 to 1, for a shadow a style draws itself, as the built-in plain styles do. No row of the Theme section sets it, and a shadow set in `Text shadow` replaces what a style draws from it. |
| `theme.letterSpacing` | `number` | em | Extra space between the letters of labels. |
| `theme.uppercase` | `boolean` | - | True when labels are in capitals. |
| `theme.card.plate` | `text` | - | How the theme draws the plates of cards: `solid`, `outline` or `none`. |
| `theme.card.radius` | `number` | reference px | The largest corner radius of a card or a tile. |
| `theme.display` | `font` | - | The font of titles. |
| `theme.body` | `font` | - | The font of running text. |
| `theme.numbers` | `font` | - | The font of numbers. |
| `theme.displayFont` | `text` | - | The name of the theme’s title font: `inter`, `outfit`, `saira-semi-condensed`, `nunito`, `newsreader` or `jetbrains-mono`. For a style that sets text by what a font needs, with `match()`. Needs `formatVersion` 3. |
| `theme.bodyFont` | `text` | - | The name of the theme’s running-text font (see `theme.displayFont`). Needs `formatVersion` 3. |
| `theme.numbersFont` | `text` | - | The name of the theme’s number font (see `theme.displayFont`). Needs `formatVersion` 3. |

## Scenes

A pack for a scene (`playerCard`, `beatmapCard`, `results`) reads the scene’s own values below,
the theme, its parameters and its box, and of the values of a play only the ones that do not
change during it: `client`, `rate`, `player.name`, `player.avatar`, `player.country`, `beatmap.background`, `play.modList`, `play.hasModIcons`. Any other value of a play
(`hp`, `combo`, `time`…) and every event of a play is refused in a scene, as is `transition()`;
the scene’s events are `scene.enter` and `scene.exit`. Where a scene field has the name of a play
value (`beatmap.bpm`, `play.mods`), a scene reads the scene field, which is fixed for the whole
scene; the tempo that changes during a play is `beat.bpm`. The fields below are the raw values
(a number, or a text for those that are written as one, no value when the data is missing); the
text each is written as on the cards is the `<field>.text` below. A `.text` value already carries
its unit and signs (`x`, `pp`, `%`, `#`, `ms`, `px`, `h`): write `{play.pp.text}`, not
`{play.pp.text}pp`. Each example is what the program writes for the made-up play of the previews.

| Name | Type | Unit | Needs | Meaning |
| --- | --- | --- | --- | --- |
| `scene.time` | `number` | ms | - | Time since the scene started, in the pack’s own time: a scene shorter than its natural length runs its time faster by natural ÷ length. |
| `scene.length` | `number` | ms | - | How long the scene lasts, in the pack’s own time (the clip’s length times the speed-up). |
| `scene.finalTag` | `boolean` | - | - | True when the card says that its numbers are the final result: its clip has the “Final result” tag on, shows the result, and starts before the play is over. False in every other scene, and in thumbnails and previews of styles. |
| `scene.online` | `boolean` | - | `online` | True when the website gave the play’s player, or this clip has a value typed for a profile figure that only the website gives (a rank, the profile’s pp, accuracy, level, play count or play time, a country, a cover, an added badge, a month of plays, a best score of its own); false otherwise, so without the osu! API, for Auto and for a player the website does not have. The beatmap’s website data does not depend on it (`beatmap.status.text` has no value when the website has no beatmap). |
| `player.flag` | `image` | - | `online` | The flag of the player’s country at its own shape; no value without the osu! API, or when the application has no flag for the code. |
| `player.flag.ratio` | `number` | - | `online` | Width over height of the flag: 4:3 for most, 1 for Switzerland, narrower for Nepal; 1 when there is no flag. |
| `online.topPlayIndex` | `number` | - | `online` | Where this play takes a place among the player’s best scores, from 0; no value when it takes none. |
| `online.previousFirst.name` | `text` | - | `online` | Not provided any more: the leaderboard is read now, not when the play was set, so no value. |
| `online.previousFirst.pp` | `number` | pp | `online` | Not provided any more; no value. |
| `online.previousFirst.accuracy.text` | `text` | - | `online` | Not provided any more; no value. |
| `play.grade.colour` | `colour` | - | - | The colour of the play’s grade (silver and gold SS and S differ). |
| `beatmap.stars.colour` | `colour` | - | `performance` | The colour of the star rating, osu!’s spectrum. |
| `beatmap.stars.textColour` | `colour` | - | `performance` | The colour of text that stands on `beatmap.stars.colour`. |
| `play.auto` | `boolean` | - | - | True when the play is Auto’s: no replay file, no player. A play of a player is never Auto, whatever its name. |
| `player.cover` | `image` | - | `online` | The picture on top of the player’s profile (their own cover, or the preset they chose); no value without the osu! API, or when it could not be had. |
| `player.badgeImages` | `list` | - | `online` | The pictures of the player’s badges, the first eight in the website’s order, one item each; badges whose picture could not be had are left out. `player.badges` counts all of them. |
| `play.modBadges` | `list` | - | - | The mods of the play as a card writes them, one item each: Classic left out, and `NM` for a play without mods (unless the clip hides `NM`). Unlike `play.modList`, empty only when the clip hides every mod of the play. |
| `player.monthlyPlays` | `list` | - | `online` | The player’s plays per month, oldest first: every month from the first with a count to the last, 0 for one without; empty for fewer than two months. |
| `player.monthlyPlays.ticks` | `list` | - | `online` | The ticks of the axis of `player.monthlyPlays`, from the bottom. |
| `player.monthlyPlays.years` | `list` | - | `online` | The years the axis of `player.monthlyPlays` writes under it, each at its January. |
| `player.monthlyPlays.span` | `text` | - | `online` | The years `player.monthlyPlays` covers. |
| `beatmap.strainCurve` | `list` | - | `performance` | The beatmap’s strain over time, one item per section; empty for fewer than two sections. A map of more than 600 sections is thinned to about 600 points (at most 602) spread over the whole map, each the highest section of its stretch (so the peaks stay), with the first and last section kept; `x` is where the point is along the map. |
| `beatmap.strainCurve.flashlight` | `boolean` | - | `performance` | True when the beatmap’s strain has a flashlight skill (the play has Flashlight), so that a legend lists it. |
| `beatmap.strainCurve.ticks` | `list` | - | `performance` | The ticks of the time axis under `beatmap.strainCurve`: every 15, 30, 60, 120, 300 or 600 seconds from the first strain section (not from time 0 of the play), the shortest step that makes at most six; empty without strain data. |
| `play.judgements` | `list` | - | - | The four judgements of the play: 300, 100, 50 and miss, each with its share of all of them. |
| `play.judgements.total` | `number` | - | - | How many judgements the play has in all: the four counts added up. |
| `play.judgements.used` | `number` | - | - | How many of the judgements have a count. |
| `online.topPlays` | `list` | - | `online` | The player’s best scores, best first, then this play (`live`) once it is over; empty without the osu! API. |
| `online.topPlays.first` | `number` | - | `online` | The row of `online.topPlays` a list of eight starts at so that this play is in it (three rows above it, kept within the list); 0 when this play takes no place among them. |
| `online.topPlays.mods` | `list` | - | `online` | The mods of all the rows of `online.topPlays`, one after the other (`modStart` and `modEnd` of a row say which are its). |
| `beatmap.ar` | `number` | - | - | Approach rate under the play’s mods. |
| `beatmap.arMs` | `number` | ms | - | Approach time at the play’s rate. |
| `beatmap.artist` | `text` | - | - | Artist of the beatmap. |
| `beatmap.base.ar` | `number` | - | - | Approach rate as the beatmap file says it, without the play’s mods. |
| `beatmap.base.bpm` | `number` | BPM | - | Tempo as the beatmap file has it, the main one, without the play’s rate. |
| `beatmap.base.cs` | `number` | - | - | Circle size as the beatmap file says it, without the play’s mods. |
| `beatmap.base.hp` | `number` | - | - | HP drain as the beatmap file says it, without the play’s mods. |
| `beatmap.base.length` | `number` | ms | - | Length from the first object to the end of the last, without the play’s rate. |
| `beatmap.base.od` | `number` | - | - | Overall difficulty as the beatmap file says it, without the play’s mods. |
| `beatmap.bpm` | `number` | BPM | - | Tempo as heard, the main one. Fixed for the scene, unlike `beat.bpm` of a play. |
| `beatmap.creator` | `text` | - | - | Mapper of the beatmap. |
| `beatmap.cs` | `number` | - | - | Circle size under the play’s mods. |
| `beatmap.csPx` | `number` | osu! px | - | Circle radius at the play’s mods. |
| `beatmap.favourites` | `number` | - | `online` | Favourites of the beatmap on the website. |
| `beatmap.hp` | `number` | - | - | HP drain under the play’s mods. |
| `beatmap.length` | `number` | ms | - | Length from the first object to the end of the last, in real time. |
| `beatmap.maxCombo` | `number` | - | `performance` | Combo of a full combo. |
| `beatmap.od` | `number` | - | - | Overall difficulty under the play’s mods. |
| `beatmap.odMs` | `number` | ms | - | Half-width of the 300 window at the play’s rate. |
| `beatmap.passRate` | `number` | - | `online` | Share of plays of the beatmap on the website that passed. |
| `beatmap.playCount` | `number` | - | `online` | Play count of the beatmap on the website. |
| `beatmap.rankedDate` | `text` | - | `online` | The date the beatmap was ranked. |
| `beatmap.stars` | `number` | - | `performance` | Star rating under the play’s mods. Not the `stars` of a play pack, which follows the play. |
| `beatmap.status` | `text` | - | `online` | Ranked status of the beatmap on the website. |
| `beatmap.title` | `text` | - | - | Title of the beatmap. |
| `beatmap.version` | `text` | - | - | Difficulty name of the beatmap. |
| `online.leaderboardFilter` | `text` | - | `online`, `board` | The mods the card’s board is filtered by (`HDDT, HD`), so that `online.leaderboardRank` is a place among the scores of those mods only; no value for the global leaderboard. |
| `online.leaderboardRank` | `number` | - | `online`, `board` | Where the play’s row is on the card’s own board at the end of the play (or at the moment `play.score` is of), in the card’s Data order and mods filter; no value when the place is not known. Read `online.leaderboardFilter` to know whether it is a place among some mods only. |
| `online.totalPp` | `number` | pp | `online` | The player’s total pp with this play. |
| `play.accuracy` | `number` | - | - | Accuracy at the end of the play, or at that moment (see `play.score`). |
| `play.calculator` | `text` | - | `performance` | Version of the pp calculator. |
| `play.count100` | `number` | - | - | Number of 100s, or by that moment (see `play.score`). |
| `play.count300` | `number` | - | - | Number of 300s, or by that moment (see `play.score`). |
| `play.count50` | `number` | - | - | Number of 50s, or by that moment (see `play.score`). |
| `play.countMiss` | `number` | - | - | Number of misses, or by that moment (see `play.score`). |
| `play.failedAt` | `number` | ms | - | When health ran out of a failed play; no value otherwise, nor before it did (see `play.score`). |
| `play.failedFraction` | `number` | - | - | How much of the beatmap a failed play got through, 0 to 1; no value otherwise. |
| `play.fcPp` | `number` | pp | `performance` | pp of the play if it were a full combo, or at that moment (see `play.score`). |
| `play.grade` | `text` | - | - | Grade letter of the play, or at that moment (see `play.score`). |
| `play.maxCombo` | `number` | - | - | Highest combo of the play, or by that moment (see `play.score`). |
| `play.mods` | `text` | - | - | The mods as acronyms. |
| `play.pp` | `number` | pp | `performance` | pp of the play, or at that moment (see `play.score`). |
| `play.score` | `number` | - | - | Score at the end of the play, or at the moment a results card that counts on with the replay is at. |
| `play.ssPp` | `number` | pp | `performance` | pp of a perfect play with the same mods. |
| `play.unstableRate` | `number` | - | - | Unstable rate of the play, or by that moment (see `play.score`); no value before the first hit, nor where the hits are not known. |
| `player.accuracy` | `number` | - | `online` | Ranked accuracy of the player. |
| `player.badges` | `text` | - | `online` | Number of badges of the player. |
| `player.country` | `text` | - | `online` | The player’s country code. |
| `player.countryName` | `text` | - | `online` | The player’s country by name (`Finland`). |
| `player.countryRank` | `number` | - | `online` | Country rank of the player. |
| `player.globalRank` | `number` | - | `online` | Global rank of the player. |
| `player.level` | `number` | - | `online` | Level of the player. |
| `player.name` | `text` | - | - | Name of the player. |
| `player.playCount` | `number` | - | `online` | Play count of the player. |
| `player.playTime` | `number` | - | `online` | Time the player has played. |
| `player.playedAt` | `text` | - | - | The date the play was set; no value for Auto. |
| `player.pp` | `number` | pp | `online` | Total pp of the player. |
| `beatmap.ar.text` | `text` | - | - | The text of `beatmap.ar` as the cards write it, its unit and signs included; no value when the data is missing. Example: `10.33`. |
| `beatmap.arMs.text` | `text` | - | - | The text of `beatmap.arMs` as the cards write it, its unit and signs included; no value when the data is missing. Example: `400 ms`. |
| `beatmap.artist.text` | `text` | - | - | The text of `beatmap.artist` as the cards write it, its unit and signs included; no value when the data is missing. Example: `Lumen Drift`. |
| `beatmap.base.ar.text` | `text` | - | - | The text of `beatmap.base.ar` as the cards write it, its unit and signs included; no value when the data is missing. Example: `9.0`. |
| `beatmap.base.bpm.text` | `text` | - | - | The text of `beatmap.base.bpm` as the cards write it, its unit and signs included; no value when the data is missing. Example: `180`. |
| `beatmap.base.cs.text` | `text` | - | - | The text of `beatmap.base.cs` as the cards write it, its unit and signs included; no value when the data is missing. Example: `4.0`. |
| `beatmap.base.hp.text` | `text` | - | - | The text of `beatmap.base.hp` as the cards write it, its unit and signs included; no value when the data is missing. Example: `6.0`. |
| `beatmap.base.length.text` | `text` | - | - | The text of `beatmap.base.length` as the cards write it, its unit and signs included; no value when the data is missing. Example: `3:12`. |
| `beatmap.base.od.text` | `text` | - | - | The text of `beatmap.base.od` as the cards write it, its unit and signs included; no value when the data is missing. Example: `8.0`. |
| `beatmap.bpm.text` | `text` | - | - | The text of `beatmap.bpm` as the cards write it, its unit and signs included; no value when the data is missing. Example: `270`. |
| `beatmap.creator.text` | `text` | - | - | The text of `beatmap.creator` as the cards write it, its unit and signs included; no value when the data is missing. Example: `Kaelin`. |
| `beatmap.cs.text` | `text` | - | - | The text of `beatmap.cs` as the cards write it, its unit and signs included; no value when the data is missing. Example: `4.0`. |
| `beatmap.csPx.text` | `text` | - | - | The text of `beatmap.csPx` as the cards write it, its unit and signs included; no value when the data is missing. Example: `36 px`. |
| `beatmap.favourites.text` | `text` | - | `online` | The text of `beatmap.favourites` as the cards write it, its unit and signs included; no value when the data is missing. Example: `2,931`. |
| `beatmap.hp.text` | `text` | - | - | The text of `beatmap.hp` as the cards write it, its unit and signs included; no value when the data is missing. Example: `6.0`. |
| `beatmap.length.text` | `text` | - | - | The text of `beatmap.length` as the cards write it, its unit and signs included; no value when the data is missing. Example: `2:08`. |
| `beatmap.maxCombo.text` | `text` | - | `performance` | The text of `beatmap.maxCombo` as the cards write it, its unit and signs included; no value when the data is missing. Example: `1,284x`. |
| `beatmap.od.text` | `text` | - | - | The text of `beatmap.od` as the cards write it, its unit and signs included; no value when the data is missing. Example: `9.78`. |
| `beatmap.odMs.text` | `text` | - | - | The text of `beatmap.odMs` as the cards write it, its unit and signs included; no value when the data is missing. Example: `±21 ms`. |
| `beatmap.passRate.text` | `text` | - | `online` | The text of `beatmap.passRate` as the cards write it, its unit and signs included; no value when the data is missing. Example: `12.00%`. |
| `beatmap.playCount.text` | `text` | - | `online` | The text of `beatmap.playCount` as the cards write it, its unit and signs included; no value when the data is missing. Example: `1,204,331`. |
| `beatmap.rankedDate.text` | `text` | - | `online` | The text of `beatmap.rankedDate` as the cards write it, its unit and signs included; no value when the data is missing. Example: `2025-03-14`. |
| `beatmap.stars.text` | `text` | - | `performance` | The text of `beatmap.stars` as the cards write it, its unit and signs included; no value when the data is missing. Example: `7.21`. |
| `beatmap.status.text` | `text` | - | `online` | The text of `beatmap.status` as the cards write it, its unit and signs included; no value when the data is missing. Example: `Ranked`. |
| `beatmap.title.text` | `text` | - | - | The text of `beatmap.title` as the cards write it, its unit and signs included; no value when the data is missing. Example: `Velvet Horizon`. |
| `beatmap.version.text` | `text` | - | - | The text of `beatmap.version` as the cards write it, its unit and signs included; no value when the data is missing. Example: `Crimson Insane`. |
| `online.leaderboardFilter.text` | `text` | - | `online`, `board` | The text of `online.leaderboardFilter` as the cards write it, its unit and signs included; no value when the data is missing. |
| `online.leaderboardRank.text` | `text` | - | `online`, `board` | The text of `online.leaderboardRank` as the cards write it, its unit and signs included; no value when the data is missing. Example: `#1`. |
| `online.totalPp.text` | `text` | - | `online` | The text of `online.totalPp` as the cards write it, its unit and signs included; no value when the data is missing. Example: `9,872 → 9,901pp`. |
| `play.accuracy.text` | `text` | - | - | The text of `play.accuracy` as the cards write it, its unit and signs included; no value when the data is missing. Example: `98.71%`. |
| `play.calculator.text` | `text` | - | `performance` | The text of `play.calculator` as the cards write it, its unit and signs included; no value when the data is missing. Example: `official calculator, 2026.718.0`. |
| `play.count100.text` | `text` | - | - | The text of `play.count100` as the cards write it, its unit and signs included; no value when the data is missing. Example: `18`. |
| `play.count300.text` | `text` | - | - | The text of `play.count300` as the cards write it, its unit and signs included; no value when the data is missing. Example: `912`. |
| `play.count50.text` | `text` | - | - | The text of `play.count50` as the cards write it, its unit and signs included; no value when the data is missing. Example: `0`. |
| `play.countMiss.text` | `text` | - | - | The text of `play.countMiss` as the cards write it, its unit and signs included; no value when the data is missing. Example: `0`. |
| `play.failedAt.text` | `text` | - | - | The text of `play.failedAt` as the cards write it, its unit and signs included; no value when the data is missing. Example: `0:58`. |
| `play.failedFraction.text` | `text` | - | - | The text of `play.failedFraction` as the cards write it, its unit and signs included; no value when the data is missing. Example: `45%`. |
| `play.fcPp.text` | `text` | - | `performance` | The text of `play.fcPp` as the cards write it, its unit and signs included; no value when the data is missing. Example: `597pp`. |
| `play.grade.text` | `text` | - | - | The text of `play.grade` as the cards write it, its unit and signs included; no value when the data is missing. Example: `S`. |
| `play.maxCombo.text` | `text` | - | - | The text of `play.maxCombo` as the cards write it, its unit and signs included; no value when the data is missing. Example: `1,201x`. |
| `play.mods.text` | `text` | - | - | The text of `play.mods` as the cards write it, its unit and signs included; no value when the data is missing. Example: `HD DT`. |
| `play.pp.text` | `text` | - | `performance` | The text of `play.pp` as the cards write it, its unit and signs included; no value when the data is missing. Example: `584pp`. |
| `play.score.text` | `text` | - | - | The text of `play.score` as the cards write it, its unit and signs included; no value when the data is missing. Example: `52,418,270`. |
| `play.ssPp.text` | `text` | - | `performance` | The text of `play.ssPp` as the cards write it, its unit and signs included; no value when the data is missing. Example: `703pp`. |
| `play.unstableRate.text` | `text` | - | - | The text of `play.unstableRate` as the cards write it, its unit and signs included; no value when the data is missing. Example: `98.2`. |
| `player.accuracy.text` | `text` | - | `online` | The text of `player.accuracy` as the cards write it, its unit and signs included; no value when the data is missing. Example: `98.41%`. |
| `player.badges.text` | `text` | - | `online` | The text of `player.badges` as the cards write it, its unit and signs included; no value when the data is missing. Example: `4`. |
| `player.country.text` | `text` | - | `online` | The text of `player.country` as the cards write it, its unit and signs included; no value when the data is missing. Example: `FI`. |
| `player.countryName.text` | `text` | - | `online` | The text of `player.countryName` as the cards write it, its unit and signs included; no value when the data is missing. Example: `Finland`. |
| `player.countryRank.text` | `text` | - | `online` | The text of `player.countryRank` as the cards write it, its unit and signs included; no value when the data is missing. Example: `#42`. |
| `player.globalRank.text` | `text` | - | `online` | The text of `player.globalRank` as the cards write it, its unit and signs included; no value when the data is missing. Example: `#1,284`. |
| `player.level.text` | `text` | - | `online` | The text of `player.level` as the cards write it, its unit and signs included; no value when the data is missing. Example: `102`. |
| `player.name.text` | `text` | - | - | The text of `player.name` as the cards write it, its unit and signs included; no value when the data is missing. Example: `nightwhisk`. |
| `player.playCount.text` | `text` | - | `online` | The text of `player.playCount` as the cards write it, its unit and signs included; no value when the data is missing. Example: `84,231`. |
| `player.playTime.text` | `text` | - | `online` | The text of `player.playTime` as the cards write it, its unit and signs included; no value when the data is missing. Example: `1,203 h`. |
| `player.playedAt.text` | `text` | - | - | The text of `player.playedAt` as the cards write it, its unit and signs included; no value when the data is missing. Example: `2026-10-12`. |
| `player.pp.text` | `text` | - | `online` | The text of `player.pp` as the cards write it, its unit and signs included; no value when the data is missing. Example: `9,872pp`. |

### Cards of two plays

A card with `"plays": 2` (`formatVersion` 6 or later) is for a video of two plays. It reads what is
above, where a name of a play or a player is of the video’s first play, and these values of each
play with its side before the name: `left.` or `right.`, above or below in a vertical video. A
person chooses which play is on the left, and the values follow. What is above says what each
value is.

- As above: `play.accuracy`, `play.accuracy.text`, `play.auto`, `play.calculator`, `play.calculator.text`, `play.count100`, `play.count100.text`, `play.count300`, `play.count300.text`, `play.count50`, `play.count50.text`, `play.countMiss`, `play.countMiss.text`, `play.failedAt`, `play.failedAt.text`, `play.failedFraction`, `play.failedFraction.text`, `play.fcPp`, `play.fcPp.text`, `play.grade`, `play.grade.colour`, `play.grade.text`, `play.hasModIcons`, `play.judgements`, `play.judgements.total`, `play.judgements.used`, `play.maxCombo`, `play.maxCombo.text`, `play.modBadges`, `play.modList`, `play.mods`, `play.mods.text`, `play.pp`, `play.pp.text`, `play.ssPp`, `play.ssPp.text`, `play.unstableRate`, `play.unstableRate.text`, `player.accuracy`, `player.accuracy.text`, `player.avatar`, `player.badgeImages`, `player.badges`, `player.badges.text`, `player.country`, `player.country.text`, `player.countryName`, `player.countryName.text`, `player.countryRank`, `player.countryRank.text`, `player.cover`, `player.flag`, `player.flag.ratio`, `player.globalRank`, `player.globalRank.text`, `player.level`, `player.level.text`, `player.monthlyPlays`, `player.monthlyPlays.span`, `player.monthlyPlays.ticks`, `player.monthlyPlays.years`, `player.name`, `player.name.text`, `player.playCount`, `player.playCount.text`, `player.playTime`, `player.playTime.text`, `player.playedAt`, `player.playedAt.text`, `player.pp`, `player.pp.text`.
- As a comparison reads them: `pp`, `score`. The pp of a failed play is what it had when it failed, and the score is out of a million for both plays. Each client counts its own score, so `play.score` has no side.

## Thumbnails

A pack for a thumbnail (`thumbnail`) is a still picture of 1280 × 720: it has no time, no
animations and no keyframes. It reads the values below, the theme, its parameters and its box,
and of the values of a play only `play.modList`, `play.hasModIcons`, `player.avatar`, `beatmap.background`; the pictures
`player.avatar` and `beatmap.background` have no value when the thumbnail has none. Any other value
of a play (`hp`, `combo`, `time`…), the clock and the fields of a scene, every event, `since()` and
`transition()` are refused. The `token.…` values are the texts of the thumbnail’s own texts, so a
text typed in the thumbnail’s Data tab reaches the pack.

| Name | Type | Unit | Meaning |
| --- | --- | --- | --- |
| `token.player` | `text` | - | Player name (`Auto` for Auto). The text of the `{player}` token, as the thumbnail’s own texts write it (what was typed in the Data tab, else the source’s); no value when it is empty. |
| `token.artist` | `text` | - | The song’s artist. The text of the `{artist}` token, as the thumbnail’s own texts write it (what was typed in the Data tab, else the source’s); no value when it is empty. |
| `token.title` | `text` | - | The song’s title. The text of the `{title}` token, as the thumbnail’s own texts write it (what was typed in the Data tab, else the source’s); no value when it is empty. |
| `token.diff` | `text` | - | Difficulty name. The text of the `{diff}` token, as the thumbnail’s own texts write it (what was typed in the Data tab, else the source’s); no value when it is empty. |
| `token.mapper` | `text` | - | The difficulty’s creator. The text of the `{mapper}` token, as the thumbnail’s own texts write it (what was typed in the Data tab, else the source’s); no value when it is empty. |
| `token.stars` | `text` | - | Star rating under the mods, rounded down to two decimals. The text of the `{stars}` token, as the thumbnail’s own texts write it (what was typed in the Data tab, else the source’s); no value when it is empty. |
| `token.mods` | `text` | - | Mod acronyms run together (`HDDT`), `NM` without any. The text of the `{mods}` token, as the thumbnail’s own texts write it (what was typed in the Data tab, else the source’s); no value when it is empty. |
| `token.acc` | `text` | - | Accuracy, two decimals, without `%`. The text of the `{acc}` token, as the thumbnail’s own texts write it (what was typed in the Data tab, else the source’s); no value when it is empty. |
| `token.pp` | `text` | - | pp, rounded, without `pp`. The text of the `{pp}` token, as the thumbnail’s own texts write it (what was typed in the Data tab, else the source’s); no value when it is empty. |
| `token.combo` | `text` | - | Highest combo of the play. The text of the `{combo}` token, as the thumbnail’s own texts write it (what was typed in the Data tab, else the source’s); no value when it is empty. |
| `token.maxcombo` | `text` | - | The beatmap’s maximum combo. The text of the `{maxcombo}` token, as the thumbnail’s own texts write it (what was typed in the Data tab, else the source’s); no value when it is empty. |
| `token.misses` | `text` | - | Number of misses. The text of the `{misses}` token, as the thumbnail’s own texts write it (what was typed in the Data tab, else the source’s); no value when it is empty. |
| `token.rank` | `text` | - | Place on the beatmap’s leaderboard, without `#`. The text of the `{rank}` token, as the thumbnail’s own texts write it (what was typed in the Data tab, else the source’s); no value when it is empty. |
| `token.fcpp` | `text` | - | pp of the play as a full combo, rounded, without `pp`. The text of the `{fcpp}` token, as the thumbnail’s own texts write it (what was typed in the Data tab, else the source’s); no value when it is empty. |
| `token.sliderbreaks` | `text` | - | Number of slider breaks. The text of the `{sliderbreaks}` token, as the thumbnail’s own texts write it (what was typed in the Data tab, else the source’s); no value when it is empty. |
| `token.bpm` | `text` | - | The beatmap’s main BPM at the play’s speed, rounded. The text of the `{bpm}` token, as the thumbnail’s own texts write it (what was typed in the Data tab, else the source’s); no value when it is empty. |
| `token.country` | `text` | - | The player’s country code (`NO`). The text of the `{country}` token, as the thumbnail’s own texts write it (what was typed in the Data tab, else the source’s); no value when it is empty. |
| `token.status` | `text` | - | The least notable fact of the play’s status (`FC`, `FAILED` or the misses), or what was typed. The text of the `{status}` token, as the thumbnail’s own texts write it (what was typed in the Data tab, else the source’s); no value when it is empty. |
| `token.grade` | `text` | - | Grade letter (`SS`, `S`, `A`…). The text of the `{grade}` token, as the thumbnail’s own texts write it (what was typed in the Data tab, else the source’s); no value when it is empty. |
| `token.skin` | `text` | - | The skin’s name. The text of the `{skin}` token, as the thumbnail’s own texts write it (what was typed in the Data tab, else the source’s); no value when it is empty. |
| `token.date` | `text` | - | Date of the play, `YYYY-MM-DD`. The text of the `{date}` token, as the thumbnail’s own texts write it (what was typed in the Data tab, else the source’s); no value when it is empty. |
| `token.caption` | `text` | - | The sentence at the bottom of a thumbnail: place, mods and result unless it was typed; words in `{…}` are the accent colour. The text of the `{caption}` token, as the thumbnail’s own texts write it (what was typed in the Data tab, else the source’s); no value when it is empty. |
| `token.beatmap_url` | `text` | - | The difficulty’s page on the osu! website. The text of the `{beatmap_url}` token, as the thumbnail’s own texts write it (what was typed in the Data tab, else the source’s); no value when it is empty. |
| `token.flag` | `image` | - | The flag of the country `token.country` writes; no value when the application has no flag for it. Needs `formatVersion` 6. |
| `token.flag.ratio` | `number` | - | Width over height of the flag: 4:3 for most, 1 for Switzerland, narrower for Nepal; 1 when there is no flag. Needs `formatVersion` 6. |
| `status.top` | `text` | - | The most notable fact of the play’s status (`#1`, `NEW TOP PLAY`, `FC`, `FAILED` or the misses), the text an automatic badge shows; no value when nothing is known. |
| `status.topKind` | `text` | - | What kind of fact `status.top` is: `first`, `topPlay`, `fc` or `miss`; no value when it is none of them. |
| `status.misses` | `text` | - | `FC` or the misses (`2 MISSES`); no value when they are not known. |
| `status.list` | `list` | - | The facts of the play’s status, most notable first, at most three. |
| `result.kind` | `text` | - | How the play went: `fc`, `miss` (it has misses) or `sb` (only slider breaks); no value without a result. |
| `result.text` | `text` | - | The main line of the result: `FC`, the misses (`3x`) or the slider breaks (`2xSB`); no value without a result. |
| `result.sub` | `text` | - | The second line of the result: the slider breaks (`2xSB`) of a play that also has misses; no value for none. |
| `play.comboText` | `text` | - | The label of the combo: `9288x` for a full combo, `2.4K / 9.3K` (reached / possible) for a play that broke; no value without a combo. |
| `caption.parts` | `list` | - | The caption cut into runs, in order: the words inside `{…}` are accent runs. |

## Functions

Operators, from the loosest to the tightest: `a ? b : c`, `??` (the left side, or the right one when the left has no value), `or`, `and`, `==` `!=`, `<` `<=` `>` `>=`, `+` `-`, `*` `/`, then `not` and the minus sign. Parentheses group. A binary `-` needs a space on each side (`a - b`), because names may hold a hyphen; `+` also joins texts. There are no others: the remainder is `mod(a, b)`, not `a % b`; a comparison is `==`, not `=`; and `and`, `or` and `not` take the place of `&&`, `||` and `!`. A number with `%` is a fraction (`50%` is 0.5): only `"50%"` written alone as the `x`, `y`, `width` or `height` of a node, or of a step of its keyframes, is a share of the parent’s box (in `origin`, of the node’s own), so `"100% - 8"` is 1 − 8 = −7.

An argument marked `?` may be left out, `...` may repeat. A function called with a missing
argument gives no value.

| Call | Result | Meaning |
| --- | --- | --- |
| `min(number, number...)` | `number` | The smallest of the numbers. |
| `max(number, number...)` | `number` | The largest of the numbers. |
| `clamp(number, number, number)` | `number` | `clamp(x, low, high)`: x held between low and high. |
| `sin(number)` | `number` | `sin(degrees)`: the sine of the angle, in degrees. |
| `cos(number)` | `number` | `cos(degrees)`: the cosine of the angle, in degrees. |
| `sqrt(number)` | `number` | `sqrt(x)`: the square root of x; no value below 0. |
| `atan2(number, number)` | `number` | `atan2(y, x)`: the angle of the point (x, y) from the positive x axis, in degrees from -180 to 180 (y down the screen turns clockwise, as `rotate` does); no value at (0, 0). |
| `abs(number)` | `number` | The number without its sign. |
| `round(number)` | `number` | The nearest whole number. |
| `floor(number)` | `number` | The whole number at or below. |
| `ceil(number)` | `number` | The whole number at or above. |
| `mod(number, number)` | `number` | `mod(a, b)`: the remainder of a divided by b, with the sign of b. |
| `lerp(number, number, number)` | `number` | `lerp(a, b, t)`: a at t = 0, b at t = 1. |
| `fixed(number, number)` | `text` | `fixed(x, n)`: the number written with n decimals. |
| `thousands(number, text?)` | `text` | `thousands(x, sep)`: the number rounded to a whole number and written with sep (at most 2 characters; a comma when left out) between thousands: `1,284`, or `1 284` with a space. |
| `pad(number, number)` | `text` | `pad(x, n)`: the whole number written with leading zeros to n digits. |
| `ease(number, easing)` | `number` | `ease(t, easing)`: t (held between 0 and 1) put through the easing, which is a name or a call (`cubic-bezier(…)`, `steps(…)`, `out-back(s)`) written out, as an animation does; it may overshoot 0 to 1 (`out-back`). |
| `alpha(colour, number)` | `colour` | `alpha(colour, a)`: the colour with its opacity multiplied by a (0 to 1). |
| `opacity(colour)` | `number` | `opacity(colour)`: the opacity of the colour, 0 (clear) to 1; what `alpha` multiplies. |
| `mix(colour, colour, number)` | `colour` | `mix(a, b, t)`: the colour a at t = 0, b at t = 1. |
| `luma(colour)` | `number` | `luma(colour)`: the relative luminance of the colour, 0 (black) to 1 (white), as WCAG 2.x defines it (the sRGB channels made linear, weighted 0.2126 red, 0.7152 green, 0.0722 blue). The alpha is ignored. |
| `linear-gradient()` | `gradient` | A gradient: an angle, then colour stops (`linear-gradient(90deg, #fff, #000 80%)`). |
| `radial-gradient()` | `gradient` | A round gradient: `circle`, then colour stops (`radial-gradient(circle, #0000 55%, #000000b3 130%)`). Its centre is the centre of the box it fills and its radius reaches the box’s farthest corner; a stop’s position is a share of that radius and may be above 100 %. Used as a fill, or as the colour of a text. |
| `transition(number, number, easing)` | `number` | `transition(value, ms, easing)`: the value glides to each change over ms (only the values listed under Values `transition()` can smooth). |
| `since(text)` | `number` | `since(event)`: milliseconds since the event last happened; no value if it has not. It goes on counting once the play has stopped, on a fail or past its end. |
| `cursorSmooth(text, number)` | `number` | `cursorSmooth(axis, ms)`: where the cursor was over the last ms real milliseconds, averaged with the latest moments weighing the most (the weight falls in a straight line to 0 at ms ago), on the axis `'x'` or `'y'` as `cursor.x` and `cursor.y` give it. The axis is `'x'` or `'y'` written out and ms a number written out, above 0 and at most 1,000. In a failure effect it slows with the picture, and a moment gives the same value however the video got there; no value where `cursor.x` has none. |
| `length(text)` | `number` | The number of characters of a text, or of items of a list. |
| `slice(text, number, number?)` | `text` | `slice(text or list, from, to)`: the part from `from` up to `to`; a negative index counts from the end. |
| `take(list, number, text?)` | `list` | `take(list, n, field)`: the first n items; with a boolean field, the first item that has it true stays among them. |
| `bins(list, number)` | `list` | `bins(list, n)`: the list cut into n (1 to 200) bins when it has more than n items, as it is otherwise; a bin is one item whose number fields are the largest of the bin’s and whose other fields are the first item’s. |
| `indexOf(list, text)` | `number` | `indexOf(list, field)`: the place of the first item with the boolean field true. |
| `ellipsis(text, number)` | `text` | `ellipsis(text, n)`: the text as it is when it has at most n characters, else its first n - 1 and … |
| `initial(text)` | `text` | The first character of the text, in capitals. |
| `initials(text, number)` | `text` | `initials(text, n)`: the first letters of the first n words (1 to 8), in capitals. |
| `upper(text)` | `text` | The text in capitals. |
| `hash(text)` | `number` | The 32-bit FNV-1a hash of the text, 0 to 4294967295: the same text gives the same number on every computer. |
| `pick(number, null, null...)` | `null` | `pick(i, a, b, …)`: the candidate numbered i from 0. |
| `match(null, null, null, null...)` | `null` | `match(x, k1, v1, k2, v2, …, otherwise)`: the result after the key x equals, else the last argument. The keys are numbers, texts, true/false or colours written out (1 to 32 pairs, all the type of x, none twice); the results are all one type (not lists). No value for x gives no value. |
| `countUp(text, number)` | `text` | `countUp(text, t)`: every number in the text multiplied by t (0 to 1), written as it was: the same decimals, with thousands separators if it had them (`#1,284` at 0.5 is `#642`). |
| `cubic-bezier(number, number, number, number)` | `easing` | An easing curve, for an animation or `transition()`. |
| `steps(number)` | `easing` | An easing that jumps in n equal steps. |
| `in-back(number)` | `easing` | `in-back(s)`: the easing `in-back` with the overshoot s (a number written out, 0 to 10; the bare name is 1.70158). |
| `out-back(number)` | `easing` | `out-back(s)`: the easing `out-back` with the overshoot s (a number written out, 0 to 10; the bare name is 1.70158). |
| `in-out-back(number)` | `easing` | `in-out-back(s)`: the easing `in-out-back` with the overshoot s (a number written out, 0 to 10; the bare name is 1.70158). |

A colour stop with a position inside `linear-gradient` or `radial-gradient` is written `#rrggbb 80%` (the program reads it as a call of `stop`, which is not a function a pack writes).

### Easings

`linear`, `ease`, `ease-in`, `ease-out`, `ease-in-out`, `in-quad`, `out-quad`, `out-cubic`, `out-quint`, `in-back`, `out-back`, `in-out-back`, `out-elastic`, `cubic-bezier(a, b, c, d)`, `steps(n)` and the back curves with an overshoot of their own, `in-back(s)`, `out-back(s)` and `in-out-back(s)` (s a number written out, 0 to 10; the bare names use 1.70158).

## Limits

A pack beyond any of them is refused whole when it is installed, never cut, but for
`frameNodes`, `framePoints` and `frameWork`: a frame beyond one of them leaves out the
element, which is not drawn. A limit with no unit counts things.

| Name | Value | Unit | Limits |
| --- | --- | --- | --- |
| `zipBytes` | 20971520 | bytes | The `.ordstyle` file. |
| `unpackedBytes` | 67108864 | bytes | All entries of the archive unpacked, together. |
| `entries` | 64 | - | Entries of the archive. |
| `jsonBytes` | 524288 | bytes | The `style.json` file of a pack of format version 6. |
| `jsonBytesBefore6` | 262144 | bytes | The `style.json` file of a pack of format version 1 to 5. |
| `licenseBytes` | 262144 | bytes | The `LICENSE.txt` file. |
| `previewWidth` | 640 | px | Width of the preview picture. |
| `previewHeight` | 360 | px | Height of the preview picture. |
| `images` | 32 | - | Images in the archive. |
| `imageSide` | 4096 | px | The longest side of an image. |
| `imageBytes` | 8388608 | bytes | One image file. |
| `fonts` | 4 | - | Fonts in the archive. |
| `fontBytes` | 4194304 | bytes | One font file. |
| `nodes` | 500 | - | Nodes of the pack’s tree. |
| `depth` | 16 | - | Levels of nesting of the tree. |
| `repeatItems` | 200 | - | The items a `repeat` draws, and the most its `max` may be. |
| `primitives` | 2000 | - | The shapes one frame may expand to (a `repeat` multiplies the shapes of its item). |
| `edges` | 2000 | - | The edges (`outlineEdge`) one frame may expand to, counted apart from shapes. |
| `frameNodes` | 50000 | - | The nodes one frame draws, each time it draws one (a group that holds texts with `endBefore` is drawn again for them); an element that would draw more is not drawn. |
| `framePoints` | 200000 | - | The points of all the polygons one frame draws, each counting one more for every item of a list and every 100 characters of a text (rounded up; fewer for the text functions that do more with each: `countUp` 3, `initials` 15, `ellipsis` 15, `slice` 20, `length` 50, `initial` 50) its calls and `+` read. A `slice` of a list and `take` count the items they give; the list `indexOf` looks through, and the rest of it past what `take` with a field gives, count one for every 16 items, and `==` and `!=` one for every 1,600 characters of the texts they compare (not rounded). The `length` of a list and what variables read count nothing here (variables count towards `frameWork`). An element that would draw more is not drawn. |
| `frameWork` | 200000 | - | What everything one frame works out (properties, variables, repeats, follow options, keyframes) reads, counted as for `framePoints`, and each call of `cursorSmooth` one for every 8 ms it averages (rounded up); what the points of polygons read counts there instead. A frame that would read more is not drawn. |
| `params` | 32 | - | Parameters of the pack. |
| `vars` | 64 | - | Variables of the pack. |
| `keyframeSets` | 32 | - | Sets of keyframes of the pack. |
| `keyframesPerSet` | 16 | - | Keyframes in one set. |
| `animationsPerNode` | 8 | - | Animations on one node. |
| `expressionChars` | 512 | characters | One expression. |
| `expressionTokens` | 200 | - | Tokens (names, numbers, operators) of one expression. |
| `expressionDepth` | 32 | - | Levels of nesting (brackets, calls) of one expression. |
| `textChars` | 200 | characters | A text a frame draws. |
| `wrappedTextChars` | 2000 | characters | A text that wraps, and a `template` parameter. |
| `textValueChars` | 2000 | characters | A text an expression gives (a function’s result, a join); a longer one is cut. |
| `mods` | 32 | - | The mods `play.modList` lists. |
| `captionParts` | 24 | - | The runs `caption.parts` lists; the rest of a longer caption is left out. |
| `keyPresses` | 400 | - | The key presses `keys.presses` and `keys.usedPresses` list: the newest of the last 10 seconds. |
| `hitErrorBins` | 21 | - | The bins `hitError.bins` lists: the distribution of the hits so far. |
| `leaderboardRows` | 101 | - | The rows `leaderboard.rows` lists: the website’s scores (100 at most) and the player’s own row. |
| `followRows` | 50 | - | The most rows the window of a leaderboard that follows the play may have (the `rows` of `follow`). |
| `strainSections` | 4000 | - | Sections of the strain graph `strains` lists (the first of a longer map). |
| `strainCurvePoints` | 600 | - | Points of `beatmap.strainCurve`: a longer curve is thinned evenly, keeping the highest section of each stretch and the two ends (at most two more). |
| `sceneMonths` | 600 | - | The months `player.monthlyPlays` lists: the newest. |
| `sceneTicks` | 12 | - | The ticks `player.monthlyPlays.ticks` lists. |
| `sceneYears` | 12 | - | The years `player.monthlyPlays.years` lists. |
| `sceneTopPlays` | 101 | - | The rows `online.topPlays` lists: the player’s best scores (100 at most) and this play. |
| `leaderboardRowMods` | 3232 | - | The mods `leaderboard.rowMods` lists: up to 32 for each of the rows; a row’s mods beyond that are not listed. |
| `sceneTopPlayMods` | 3232 | - | The mods `online.topPlays.mods` lists: up to 32 for each row. |
| `historyStates` | 5000 | - | The states the record of a moving list’s changes holds; later changes are not recorded. |
| `pickCandidates` | 32 | - | The most candidates `pick()` takes. |
| `matchCases` | 32 | - | The most key and result pairs `match()` takes. |
| `initialsWords` | 8 | - | The most words `initials()` takes. |
| `bins` | 200 | - | The most bins `bins()` cuts a list into. |
| `separatorChars` | 2 | characters | The separator `thousands()` puts between thousands. |
| `shadowBlur` | 32 | px | The blur of a shadow. |
| `textBleed` | 64 | px | The room a text keeps round its glyphs for its shadow. |
| `outlineWidth` | 32 | px | The width of a text’s outline. |
| `glowBlur` | 64 | px | The blur of a text’s glow. |
| `imageBlur` | 64 | reference px | The blur of an image. |
| `blurredImages` | 4 | - | Images with a `blur`: each costs a filter pass of the frame. |
| `nameChars` | 40 | characters | The pack’s name. |
| `authorChars` | 80 | characters | The pack’s author. |
| `licenseChars` | 80 | characters | The pack’s license. |
| `descriptionChars` | 300 | characters | The pack’s description. |
| `noticeChars` | 500 | characters | The pack’s notice. |
| `helpChars` | 160 | characters | The help text of a parameter. |
| `boxWidth` | 3840 | reference px | Width of the pack’s natural box. |
| `boxHeight` | 2160 | reference px | Height of the pack’s natural box. |
| `errors` | 20 | - | How many errors an install lists. |
