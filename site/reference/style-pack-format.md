# Style pack format

A style pack is a zip file named `something.ordstyle`. You do not have to make it by hand: a
[style folder](/guide/style-folders) lets you see your changes in the studio and writes the pack for
you.

## What is in a pack

These files, and nothing else:

| File                                 | Contents                                |
| ------------------------------------ | --------------------------------------- |
| `style.json`                         | The description of the style (required) |
| `images/<name>.png`, `.webp`, `.jpg` | Pictures it draws                       |
| `fonts/<name>.woff2`, `.ttf`, `.otf` | Fonts it uses                           |
| `LICENSE.txt`                        | The licence of the pack                 |
| `preview.png`                        | A picture for its tile                  |

File names use lower-case letters, digits and hyphens. A pack with fonts must state their licences
in `style.json`. Do not include material you have no right to share.

`style.json` is checked against a
[JSON schema](https://github.com/ChingJe/osu-replay-director/blob/main/docs/reference/style-pack.schema.json),
and the [style pack catalogue](/reference/style-pack-catalogue) lists everything it may read or
call, with the limits it has to stay within.
Some limits can only be checked while a frame is drawn. A style over one of them is left out of that frame, and the
**Style** section and the warnings of an export say so.

## Format versions

`style.json` says which version of the format it is written for (`formatVersion`). Version 1 is
the first. A pack of an earlier version is read and drawn exactly as before, so a pack only needs
a later version when it uses what that version added.

A pack that uses something its own version does not have is refused, with the version it needs. A
pack of a later version than the app knows is refused too, and the message says that the pack needs a
newer version of the app.

| Format version | Needs osu-replay-director | What it added                                                                                                                                                                                      |
| -------------- | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1              | Any                       | The first version                                                                                                                                                                                  |
| 2              | Any                       | The total score of a leaderboard row, and a leaderboard that follows the player                                                                                                                    |
| 3              | 0.3.0                     | Five properties of a text, the font JetBrains Mono, and mod icons                                                                                                                                  |
| 4              | 0.4.0                     | The distribution of the hits                                                                                                                                                                       |
| 5              | 0.4.0                     | Styles for vertical videos, the final tag, key lanes, and edges that follow the outline                                                                                                            |
| 6              | 0.5.0                     | The character, the cursor, the time since each key moved, the flag of a country, cards that leave by a movement of their own, styles for two plays side by side, and texts that wrap in even lines |

### Version 2

Version 2 adds two things a pack may use:

- `item.score.total`, the total score of a row of a leaderboard whatever the board is sorted by.
  `item.score` is in the units of the sort order (the pp when sorted by pp), so a pack that shows a
  row's score should read `item.score.total`.
- `follow`, [a leaderboard that scrolls with the player's row](#a-leaderboard-that-follows-the-play).

### Version 3: texts

Version 3 adds five properties of a text:

- `overflow`: `"ellipsis"` ends a one-line text with "…" when it is still wider than its `maxWidth`
  at its `minShrink`. It needs both of those and cannot be used on a text that wraps. The default,
  `"clip"`, leaves the text as it is.
- `textEdge`: `"cap"` places a one-line text by the height of its capital letters instead of the
  font's own box, so a small label sits in the middle of its plate. It needs `valign` `"middle"` or
  `"baseline"` and cannot be used on a text that wraps. The default is `"font"`.
- `fitSpacing`: the letter spacing the text's room was left for, in pixels or `em` like
  `letterSpacing`. A text spaced no wider than that is drawn as if it had not said so. A wider
  one is laid out at `fitSpacing` (so `maxWidth`, `shrink`, `minShrink` and `overflow` decide as
  usual), drawn with its own spacing, and made smaller as a whole to the width it had there: the
  look of the spacing changes, the width and the letters kept do not. It cannot be used on a text
  that wraps. Nothing makes a text smaller for its spacing unless it says `fitSpacing`.
- `endBefore`: `{ "node": "value", "gap": 8 }` ends a one-line text before another node, as that
  node is drawn: the text has at most the room from its own left edge to the left edge of the node
  with that `id` (a node next to the text or under a group around it), less the gap, and is made
  smaller as `maxWidth` does (`shrink`, `minShrink`, `overflow`) when it is wider; with a
  `maxWidth` too, the smaller room holds. A node that is not drawn, or a text with no characters, leaves the limit out; a group counts
  by its own place even when it is empty. The node's place is its own `x` and the place its layout
  gives it: `translate`, `rotate` and `scale` do not count. A node left of the text leaves no room,
  so the text is at its least size. Texts may end before each other in a chain, not in a circle, and
  at most three groups that hold such pairs may stand inside one another. The text and the node
  stand in the same item of a `repeat`, or both in none. `overflow: "ellipsis"` works with
  `endBefore` in place of `maxWidth` (it still needs `minShrink`). The text needs an `id`, must be left-aligned
  and cannot wrap.
- `plate.slant`: a number of pixels that makes the plate behind a text a parallelogram. A slanted
  plate has square corners, and its `stroke` is drawn inside the slanted outline, as on a
  rectangular plate, with pointed corners; where the plate is narrower than the line is wide, the
  line fills the plate.

Writing one of the five properties counts whatever its value, so `"overflow": "clip"` needs version 3
too.

### Version 3: a font and mod icons

Version 3 also adds the font `jetbrains-mono` (JetBrains Mono, the monospaced face the program
ships): a pack that names it in a `font` or as the default of a font parameter needs version 3.

It adds the icons of mods as well. Each item of a list of mods (`play.modList`,
`play.modBadges`, `online.topPlays.mods` and the new `leaderboard.rowMods`) has `icon` and
`icon.aspect` when the clip chose a skin that has an icon for the mod, and `item.modStart` and
`item.modEnd` of a leaderboard row say where its mods are in `leaderboard.rowMods`. A clip whose
pack reads `item.icon` gets the **Mod icons** row in the inspector. `play.hasModIcons` says whether
any mod of the play has an icon. `rate.normal` is the rate the play's speed mod has when it is not
set to a rate of its own (1.5 with DT or NC, 0.75 with HT or DC, 1 without one), so that a pack of
type `mods` can write the speed (`1.30×`) when `rate` is not equal to it.

### Website data on a card

From 0.3.0 `scene.online` is true when the website gave the play's player, or when the clip has a
value typed for a profile figure (a rank, the profile's pp, a cover…); it is no longer true just
because a leaderboard was loaded, so for Auto and for a player the website does not have it is
false. The beatmap's website data (`beatmap.status.text`, `beatmap.favourites`…) does not depend
on it.

A card whose pack shows `beatmap.status`, `beatmap.favourites`, `beatmap.playCount` or
`beatmap.rankedDate` (or their `.text`) has a **Beatmap** section in the inspector with those of
the four it shows, and the names give what is typed there in place of the website's value. A name
that is only compared with `null` does not count.

### Version 4

Version 4 adds the list `hitError.bins`, the distribution of every hit so far over the 50 window:
21 bins from early to late, each with `offset` (the middle of the bin in beatmap ms, early negative, the unit of `hitWindow.*` and of the offsets of `hitError.marks`),
`count` (the hits in it so far), `height` (`count` over the highest count, which counts as at
least 4, so a bar's height is the same share of the box all play), `result` (300, 100 or 50 by the
window the middle of the bin is in) and `lit` (1 for the newest hit's bin as it lands, falling to
0 over 350 ms, 0 for every other bin). It counts the same hits as the unstable rate: circles and
slider heads that were hit.

### Version 5: vertical styles

Version 5 adds `orientation`, for a style made for vertical (9:16) videos:

- `"orientation": "vertical"` says that the style is drawn in a frame of 1080 × 1920: a card's `box`
  is 1080 × 1920, and the `place` of any other style is a place in that frame. A style made for
  horizontal videos leaves it out. A horizontal project does not list vertical styles. A vertical
  project lists a horizontal one only when the app has no vertical drawing of its kind
  (health and text, for example) and no vertical style stands for it; a style drawn with the skin is
  listed in both. A clip that has a style of the other shape keeps it.
- A vertical style whose id is another style's followed by `-vertical` (`mine:text.simple` and
  `mine:text.simple-vertical`) stands for it: a vertical project lists it instead of that one. When
  a [vertical version](/guide/projects#horizontal-and-vertical-versions) is made, the texts and
  pictures you added change to it, unless its `place` is over the picture in the middle of the frame
  (y 656 to 1264). The cards and the other elements are those of the vertical layout preset.

### Version 5: other values

Version 5 also adds `scene.finalTag`, a yes or no a results card can read: yes when the card is to say that
it shows the final result while the play still goes on. A card that reads it gets the “Final result”
switch in the inspector.

And it adds `theme.edited.text`, `theme.edited.muted` and `theme.edited.judgement.miss`: true when
that colour was picked for the clip, false when it is the one of the theme the clip started from. A
style that writes a text in another colour where it could not be read can leave a picked one alone.

For the element `keys` it adds two lists. `keys.used` has the keys the play uses, one to four, each
with `key`, `label` (`K1`, `K2`, `M1` or `M2`) and `pressed`; the keys are the same from the first
frame of the play to the last, so a pack can give each a lane of its own. `keys.usedPresses` has
their presses like `keys.presses`, with `lane`, the place of the key in `keys.used`, for `key`.

### Version 5: outlines and shadows

Version 5 adds `onChip` of a text, true or false or an expression. A user can give every text of a
style an outline (**Text outline** in the Theme section), which takes the place of the node's own
`outline`; 0 takes any away. A text on something the style colours itself would get a ring of another
colour, so say `"onChip": true` on a text that stands on a chip, a badge or a plate drawn as a shape:
it keeps what the style wrote. A text with a `plate` that can be seen is left alone without saying so.
A pack that does not say it works as before.

A thin line or a small mark on no plate can have a dark edge that follows the same setting. Draw
the edge as a rectangle, ellipse or polygon under the line, a little wider, and give it
`"outlineEdge": {}` (format version 5). It is drawn while the **Text outline** has a width, never
at 0, and with `"auto": true` also while no width is set. It is written in the colour you give it;
a chosen **Outline colour** replaces that, and with only a width set it takes the theme's surface
colour, or black or white where `ink`, the colour of the line (`theme.text` when left out), is too
close to it. An edge is as solid as you write it: under a faint line, write it as faint, with
`opacity(colour)`, the opacity of a colour (also new in format version 5), as in
`"fill": "alpha(#000000, opacity(theme.faint))"`. The horizontal styles of the built-in styles do
so, and give graphs such as the strain graph and the hit error histogram no edges: a graph is many
shapes side by side, which edges would turn into a dark block. An edge takes no room: it cannot
stand directly in a row or column layout, no `endBefore` can name it or a `repeat` of it, and it
does not count among the shapes of a frame, as edges have a limit of their own.

**Text shadow** in the Theme section takes the place of every text's own `shadow`, and a text with
`onChip` or a plate then has none; where a `shadow` draws a second ink of the letters rather than a
shadow, say `"shadowIsPrint": true` so that it stays.

The user can set the outline apart by the colour of the letters. A text in `theme.text`,
`theme.accent` or `theme.muted` is in that group, `theme.soft`, `theme.faint` and a `mix` of text and
muted in that of muted, with any opacity, and so is an option that holds `text`, `accent` or `muted`.
White letters (`#ffffff`) under a tint of one of these colours are in the tint's group. Every other
text is in one group of its own: a fixed colour, even one that is the same as a theme colour, another
name of the theme, a mix of other colours, a gradient or another tint. An animation of the colour
does not move a text to another group; a colour expression that picks another colour of the theme in
another state of the play does.

### Version 6: the character, the cursor and the flag

Version 6 adds the `character` element, which a pack of an earlier version cannot style. It also adds these:

- `cursor.x` and `cursor.y`: where the cursor is on the playfield, from -1 at its left (top) edge to
  1 at its right (bottom) edge, 0 in the middle, held at the edge outside it. The replay records the
  cursor at moments; between two of them the place is worked out from both. A clip cut in two, a play
  at another speed and the slow motion of a failure read it at the same moment as the playfield.
  Without a cursor (an element that shows the result, a play with no cursor) it has no value. A card
  and a thumbnail cannot read it. The playfield is wider than it is high (4:3), so multiply
  `cursor.y` by 0.75 before you work out an angle or a distance:
  `atan2(cursor.y * 0.75, cursor.x)`.
- `cursorSmooth('x', 300)`: where the cursor was over the last 300 real milliseconds, averaged with
  the latest moments weighing the most. The axis is `'x'` or `'y'` and the length a number written
  out, at most 1,000. At 1.5x the same length covers 1.5 times as much of the beatmap. Each call
  counts towards `frameWork`, one unit for every 8 ms it averages.
- `k1.sinceDown` and `k2.sinceDown`, `k1.sinceUp` and `k2.sinceUp`: how many real milliseconds ago
  the first or the second key last went down, or last came up. They measure as `since(key.down)`
  and `since(key.up)` do, but of one key, and presses that are not counted (in a break, before the
  first object) are measured too. A key that has not moved yet has no value, so write what to use
  then: `k1.sinceUp ?? 10000`.
- `sqrt(x)` and `atan2(y, x)`, the angle of a point in degrees (turning the way `rotate` does). A
  square root of a number below 0, and the angle of (0, 0), have no value.
- `player.flag` (`token.flag` in a thumbnail): the flag of the player's country, a picture, with
  its width over its height in `player.flag.ratio` (`token.flag.ratio`). A country with no flag has
  no picture, and its code can still be written.
- `"under": "country"` of a parameter: its row is shown below **Country** where the player's data
  are typed, not with the style's other options. A parameter of kind `asset` cannot be
  placed there.
- `scene.fade` of a card: with `false` the program does not fade the whole card out and enlarge it
  at its end, so how the card leaves is up to the animations on `scene.exit`. It and `scene.out`
  may be expressions of the parameters.
- `play.unstableRate` of a card: the unstable rate of the play, with its text in
  `play.unstableRate.text`. It has no value before the first hit, or where the hits are not known.
- `"optional": true` of a child of a group with `hug`, `fitWidth` and a layout in a row: when the row is
  wider than `fitWidth`, every optional child is left out before anything is drawn smaller. A child with
  a place or size in percent cannot have it.

### Version 6: how a card leaves

This card leaves by a movement of its own or fades, as its **Exit** option says. `scene.out` is
how long before the end of the clip `scene.exit` happens, in milliseconds:

```json
"scene": {
  "natural": 4500,
  "out": "var(--exit) == 'slide' ? 700 : 400",
  "fade": "var(--exit) == 'fade'"
},
"params": [
  {
    "key": "exit",
    "label": "Exit",
    "kind": "enum",
    "default": "slide",
    "choices": [
      { "value": "fade", "label": "Fade" },
      { "value": "slide", "label": "Slide out" }
    ]
  }
],
"keyframes": {
  "slide-out": {
    "57%": { "translate": [1400, 0] },
    "100%": { "translate": [1400, 0] }
  }
}
```

and on the node that leaves:

```json
"animations": [
  {
    "keyframes": "slide-out",
    "on": "scene.exit",
    "duration": "var(--exit) == 'slide' ? 700 : 0",
    "easing": "ease-in"
  }
]
```

When an animation has run, its node is as it was before. So what is to stay gone runs until the clip
ends: here over all 700 ms of `scene.out`, out after the first 400 (`57%`) and held there.

### Version 6: two plays side by side

A video can [compare two replays](/guide/compare-replays). Version 6 adds the styles for it:

- The element type `comparison`, which draws both plays at once. Its clip reads no play of its own.
  `left.pp` and `right.pp` are the pp so far of the play on the left and on the right (above and below in
  a vertical video). `left.score` and `right.score` are their scores out of a million, counted for both
  plays by the formula of osu!lazer. `left.failed.time` and `right.failed.time` are `failed.time` of each
  play. A value without a side, such as `pp`, is the first play's, whichever side it is on.
  `transition()` can smooth the four numbers.
- `failed.time`: the time in the beatmap at which the play failed and stopped, on the same clock as
  `beatmapTime`. It has no value until the play fails, and none for a play that goes on after failing.
- `"plays": 2` of a card (`playerCard`, `beatmapCard` or `results`) for a video of two plays. It reads
  the `player.` and `play.` values of each play with its side before the name: `left.player.name`,
  `right.play.pp`. It also reads `left.pp`, `right.pp`, `left.score` and `right.score` as a comparison
  does, and `play.score` has no side, as each game counts it its own way. A name without a side is of the
  first play, and the `beatmap.` values are the same for both. When a play failed is in
  `left.play.failedAt` here, in real milliseconds from the first object, and not in `left.failed.time`.
  `plays` on any other kind of style is refused, and a card of one play leaves it out.
- `"balance": true` of a text that wraps: the lines are broken at the narrowest width that gives no more lines,
  so they are about as long as each other and no word stands alone under a full line.

A video of one play does not list these styles, and a video of two plays does not list cards of one.
The app gives every comparison and every card of two plays an option of its own, `left-play`, which says
which play is on the left. The inspector shows it as **Left** (**Top** in a vertical video), with the
names of the players. It is not written in `style.json`, and no parameter can have its name, as a key
cannot hold a hyphen. A parameter with the key `compare` in these styles keeps its value when the clip
changes to another style and when its options are reset. The built-in styles use it to choose `pp` or
`score`.

To start from a built-in style, run `--style-new <folder> --from builtin:comparison.arc`, or
`--from builtin:results.arc-pair` for the results card. Their ids for vertical videos end with
`-vertical`. A built-in element that draws one play beside the other, such as
`builtin:accuracy.arc-pair`, cannot start a folder. Start from a style of one play instead.

### Version 6: limits and previews

The `style.json` of a pack of version 6 may be up to 512 KB, that of an earlier version up to 256 KB.

The previews of a style that reads the cursor draw a made-up cursor that goes round a circle, stops,
then goes fast back and forth.

## A style for vertical videos

A vertical video is narrow, and people watch it on a phone. The quickest start is a built-in one:
`--style-new <folder> --from arc-vertical` makes a [folder](/guide/style-folders) of the whole Arc
Vertical layout, and `--from builtin:combo.arc-vertical` of one style of it. **Block Vertical**,
**Hairline Vertical**, **Arcade Vertical**, **Riso Vertical**, **Visor Vertical** and **Facet
Vertical** are there in the same way (`--from block-vertical`).

- Set `"formatVersion": 5` and `"orientation": "vertical"`, and measure `box` and `place` in the
  1080 × 1920 frame.
- Keep what must be read inside x 72 to 1008 and y 230 to 1590, and left of x 880 from y 790 down: in
  YouTube Shorts, TikTok and Reels a phone cuts off the rest, or the app's texts and buttons cover it.
  **Safe areas**, above the monitor, shows it when it is set to **All platforms**.
- Write larger than for a horizontal video. The smallest text of the built-in vertical styles is 26
  pixels high, but for the names of the keys when a play uses three or four, which are 24.
- For the vertical form of a horizontal style of yours, give it that style's id followed by
  `-vertical`, and give an option the same `key` and `kind` in both: a clip that changes from one to
  the other then keeps the value the user chose.

## A leaderboard that follows the play

The pack of a leaderboard draws the website's scores of the difficulty with the player's own row
among them. By default it draws the top rows and the player's row last. A pack of version 2 or later can
instead declare `follow`: the pack then draws a window of a few rows onto the whole list (up to 100
scores), and the window moves with the player's row as it climbs past scores.

```json
"follow": {
  "rows": "var(--rows)",
  "anchor": "var(--anchor)",
  "duration": "var(--scrollTime)"
}
```

| Option     | Meaning                                                                                                            |
| ---------- | ------------------------------------------------------------------------------------------------------------------ |
| `rows`     | How many rows the window has (1 to 50).                                                                            |
| `anchor`   | Where the player's row stands while the list scrolls: `bottom`, `second` (second from the bottom) or `middle`.     |
| `duration` | Real milliseconds a change of the player's place of up to 4 places takes to scroll (0 to 5000); 0 does not scroll. |
| `places`   | Optional, default 4: how many places one `duration` covers. A longer change takes longer in proportion.            |
| `stretch`  | Optional, default 3: the most times `duration` a change may take.                                                  |

`rows`, `duration`, `places` and `stretch` are numbers or expressions of the pack's parameters;
`anchor` is one of the three keywords or `var(--key)` of an enum parameter whose choices are them.
A pack that declares `follow` may read these values, which no other pack can:

| Value                | Meaning                                                                                                                         |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `follow.rows`        | The rows in the window right now: the fields of `leaderboard.rows` and `item.slot` and `item.fade`.                             |
| `follow.height`      | How high the window is, in rows (fewer than `rows` while the list is shorter).                                                  |
| `follow.liveSlot`    | Where the player's row stands in the window.                                                                                    |
| `follow.scrolled`    | From 0 (the first score is at the top) to 1 (a whole row or more is above the window).                                          |
| `follow.gap.slot`    | Where to draw a break between the last of the board's scores and a player whose place is not known; no value while it is known. |
| `follow.gap.opacity` | How visible that break is, from 0 to 1.                                                                                         |

A row's `item.slot` is where its top is in the window, counted in rows from the top, and its
`item.fade` is how visible it is: rows fade at the bottom of the window and a row that the player's
row passes goes under it. Multiply `item.slot` by the height of a row to place it. A window is cut
to `follow.height` rows (a group with `clip`), so a row that scrolls out at the top or the bottom
is cut off. The window has up to `rows + 2` rows at a time (a part of a row at each end, and the
player's row, which is listed last), so the `max` of a `repeat` over `follow.rows` must be at least
`rows + 2`: a lower `max` cuts the rows from the end, the player's row first. The rank of a row (`item.rank`, `item.rank.text`) is the place it is shown at, which
changes as the player passes it. The board is the first 50 or 100 scores the osu! API gave (the
leaderboard's size) and the player's place is its position among them. Where the place is not known (the player is below all of them and the API had more) the
player's rank is `—` and there is no value in `item.rank`; a board that came back with fewer scores
than its size gives the player the place after the last one.

The scrolling is worked out from the whole play, so a frame depends only on its time: seeking, the
preview and an exported video show the same picture at any frame rate. A pack that wants both the
top rows and a following window can draw each in a group and switch between them with `visible`.
A pack that declares `follow` needs the website's scores and the pp, like any leaderboard.
