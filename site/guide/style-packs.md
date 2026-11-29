# Style packs

A **style** decides how an element or a card looks: the combo counter, the leaderboard, the player
card at the start, the picture under a thumbnail. The app comes with built-in styles, and **style
packs** add more. A pack is one `.ordstyle` file.

## Choose a style

1. Open the [studio](/guide/studio) and select an element on the monitor, or a card on the timeline.
   For a thumbnail, open the [thumbnail workspace](/guide/export#thumbnail): its styles are the
   tiles at the left.
2. In the inspector, find the **Style** section. It lists the styles of that kind of element
   by name (a card or a thumbnail shows a picture of each).
3. Click a style to use it.

Each element or card has its own style: choosing one changes the clips you selected and no other.
Select several cards of one kind to change them together.

The style's own options appear under the list, with **Reset options** to go back to their defaults.

<Shot name="style-packs-picker" caption="The Style section of the inspector, with the styles to choose from" />

### Built-in looks

The built-in styles come in sets with a common look (for example Arc, Block and Arcade), and each set
is also a layout preset in the **Layouts** tab, which puts all of its elements on the picture at
once. You can mix styles from different sets: each element has its own style.

## Install a pack

1. Select an element or a card of the kind the pack styles.
2. In the **Style** section, choose the **+** next to Style.
3. Pick the `.ordstyle` file. The app checks it and shows what it holds: its id, version, author and
   licence, the licences of its fonts, the number of images, fonts and options, and what it needs.
4. Confirm to install it. The pack then appears in the **Installed packs** group of the tiles, and
   the element uses it.

A pack styles one kind of element or card. If you choose a pack made for another kind, the app says
what it does style.

A file that is not a usable pack is not installed. The dialog lists every problem with its place in
the pack's `style.json`.

### What a pack "needs"

Hover a style in the inspector to see what it says about itself: its id, version, author, licence,
fonts and what it needs. Some styles read data that takes work to prepare. **Needs** lists it:

- `performance`: pp and star ratings (the app calculates them).
- `online`: data from the osu! website, so it needs the
  [osu! API](/guide/getting-started#the-osu-api-optional).
- `keys`: the key presses of the replay.
- `hits`: the judgements as they happen.

A pack runs no code. It only says how to draw values the app gives it, within limits the app checks
before installing.

## Remove a pack

Select an element that uses the pack and choose **Remove pack** in its **Style** section. If the
project or a saved layout preset uses the pack, the dialog lists them first: those elements and cards
(each card clip that is drawn in it) fall back to the default style, and a layout preset that carries the pack will have no pack file to
export. Confirm in the dialog that asks.

## Packs in layout presets

A layout preset remembers the packs it uses. Exporting it (**Export…** in the Layouts tab) writes an
`.ordlayout` file that includes them, and importing it shows what it holds first, so a layout preset
can be shared as one file.

## Make your own

A pack is a zip file named `something.ordstyle` with this inside, and nothing else:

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
call, with the limits it has to stay within. Start there.

The catalogue is part of this site and is also kept in the repository's `docs/reference` folder.

### Format versions

`style.json` says which version of the format it is written for (`formatVersion`). Version 1 is
the first. A pack of version 1 is read and drawn exactly as before; this release's version 2 adds
one thing a pack may read, `item.score.total`, the total score of a row of a leaderboard whatever
the board is sorted by. `item.score` is in the units of the sort order (the pp when sorted by pp),
so a pack that shows a row's score should read `item.score.total` and write `formatVersion` 2. A
pack of version 1 that reads it is refused, with the version it needs. A pack of a later version
than the application knows asks for a newer application.
