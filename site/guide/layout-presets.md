# Layout presets

A **layout preset** is a saved look for a whole video. It keeps the tracks of the HUD (the score,
the combo, the leaderboard and the other elements), the cards, the playfield and the background,
with every clip's style, options, place and keyframes, and the colours. The **Layouts** tab at the
left of the [studio](/guide/studio) lists the built-in ones and your own.

<Shot name="layout-presets-tab" caption="The Layouts tab: the built-in layout presets, and your own under Mine" />

A layout preset never changes unless you save over it.

## Apply a layout preset

Click a layout preset in the **Layouts** tab. It applies in a single step, and Ctrl+Z undoes it.

- New project: a new project starts from the layout preset chosen in **Settings → Playback → New
  projects start from**. Applying a layout preset to a project chooses it there too (see
  [New projects](#new-projects)).
- Open project: your clips keep their times, cuts and transitions. Their look changes: style,
  options, place and motion come from the layout preset. This works like Paste Attributes in a video
  editor.

The menu of one of your own layout presets (its **…** button) has **Apply…**, which asks first and lets you apply only some of the
parts (see [Choose parts…](#choose-parts)).

### What applying does to a project you have already cut

- Tracks are matched by their id. On a track the project and the layout preset both have, your
  clips keep their times, cuts and transitions. Each element clip takes the style, options, anchor
  and box of the layout preset's clip of the same type: the one that covers its start, otherwise the
  one it overlaps most, otherwise the earliest. A clip with no clip of its type to take from (a text
  you put on a HUD track) is left as it is.
- The motion of a clip (Position, Scale, Rotation, Opacity, Crop) is taken from the layout preset,
  keyframes included. A property you set keyframes on yourself stays yours. The message that appears
  after applying says how many clips kept theirs, and how many tracks were added or removed.
- Tracks only the layout preset has are added. Tracks only your project has are removed when they
  hold nothing but the game's and the application's own elements (the skin's HUD and the widgets).
  A track with any text, picture or video of yours stays, and so do the background, playfield,
  cards and your own sound tracks.
- Every Playfield clip, a cut of the play on a track of its own included, takes the layout preset's
  Playfield position in the same way.
- Of the **Intro, outro, failure & mix** part, an open project takes the failure effect's style and
  the mix: the faders of Gameplay audio and Card music, the levels of the game sound clips, and the
  master. Nothing else of it reaches the project: your cards keep their lengths, their transitions
  and their music, a card you deleted or disabled stays so, and no clip moves. To give an open
  project other card lengths, drag the cards' edges.
- The tracks a layout preset adds fade with the cards next to the play, as in a new project (see
  [The play fades with the cards](/guide/timeline#the-play-fades-with-the-cards)), by the
  transitions your cards have now. The transitions and fades already on your clips stay as they
  are.

### Cards

A layout preset keeps the **look of each card**, kind by kind, in the order of the cards on the
timeline (the earliest first; of two that start together, the lower track first). Applying gives the
first card of a kind the first look, the second card the second look, and so on. Cards past the
last look take the last one, and a look with no card is not used. The background under each card is
put back to what its new style starts with. The cards' times, cuts and places stay.

### Vertical projects

A layout preset is made for one shape of video: that of the project it was saved from.

- In a **vertical** (9:16) project the **Layouts** tab has two groups. **Vertical** holds the layout
  presets made for it, which are applied as they are. **Horizontal** holds the others, marked
  **Shrinks to 56%**: applying one puts the whole horizontal picture, smaller, in the middle of the
  frame. A blurred background fills the rest, with the song and the difficulty above the picture and
  the player and the mods below it; these are ordinary clips you can change or delete. The message
  that appears has an **Undo**, and the layout preset's own file does not change.
- The built-in ones made for vertical videos have the song and the player at the top, the
  playfield under them, and then the hit error, the combo, the pp, the accuracy and your place on
  the leaderboard, with a beatmap card and a results card of the same look. A column on the left
  counts the 100s, 50s, misses and slider breaks. One on the right shows the keys the play uses,
  with each press rising from its key; it is dark, as the buttons of YouTube Shorts, TikTok and
  Reels are drawn over it. In the strain graph the part already played is darker (**Dim the part
  played**), for the title of the video that a phone writes there; in Riso the whole graph is on
  darker paper instead. A speed mod that runs at a rate of its own has it written after it
  (`DT 1.15×`). The combo and the pp are read at a glance: the highest combo so far is written
  under the combo (`/ 1,173×`) only while the combo is below it, the pp of a full combo from here on
  under the pp (`/ 2,105pp`), and a number that stands alone is drawn in the middle, larger where
  there is room. **Labels**, an option of each of the two, writes `BEST` and `IF FC` in place of
  the `/`. Under your place on the leaderboard a bar shows how near the next place is; **Progress
  bar**, an option of the leaderboard, takes it away:
  - **Arc Vertical**: leaning plates with a thin rule, the song and the player on none. **Dark edge**,
    which this layout preset turns on, keeps those two and the accuracy readable on a bright
    background. The words on no plate of the results card have the same option.
  - **Block Vertical**: square black, yellow and white blocks set edge to edge.
  - **Hairline Vertical**: light type and thin lines on no plates. The letters and lines
    have a thin edge, so that they also read on a bright background. On the health bar, the hit
    error, the accuracy and the strain graph it is the option **Dark edge**, which this layout preset
    turns on.
  - **Arcade Vertical**: slanted plates either side of a round picture that pulses with the beat, and
    the largest combo.
  - **Riso Vertical**: sheets of paper printed in pink and blue, the combo and the pp on tickets whose
    stub holds the second number. **Dark paper**, which this layout preset turns on, prints the strain
    graph on darker paper (**Dim the part played** is greyed then).
  - **Visor Vertical**: brackets and thin scales on no plates. The letters and lines have a dark
    edge, so that they also read on a bright background. On the health bar, the hit error and the
    accuracy it is the option **Dark edge**, which this layout preset turns on; on the strain graph
    the same option puts a dark plate behind the lines.
  - **Facet Vertical**: plates with cut corners either side of the player's picture, and the grade in a
    diamond on the results card.
- When the style of a card or an element has a vertical version (see
  [Style packs](/guide/style-packs)), it is drawn in that instead of being made smaller: a card
  fills the frame, and an element goes to the place its vertical style has. An element whose vertical
  style has its place over the picture, like the hit error and the keys of the built-in looks, stays
  in the picture as it was.
- In a **horizontal** project vertical layout presets cannot be applied. They are not listed; the
  last line of the tab says how many there are. You can still import one: it is kept for your 9:16
  projects.
- **Save to layout preset** in a vertical project made with a horizontal layout preset asks for a
  name and saves a new, vertical one, which puts the same picture in the middle of another vertical
  project.

## New projects

A new project (a play you open in the studio for the first time) starts from one layout preset: the
one shown in **Settings → Playback → New projects start from**. **Default** is the look the app
starts with. The list also has the built-in layout presets and those of yours that have tracks; a
layout preset that holds only a thumbnail's style is not listed, and neither is one for vertical
videos. A project you already have keeps its own look whatever you choose here, and a layout preset is
read when the project is made, as it is then. A layout preset that has its own skin, gameplay look or
Auto cursor gives them to new projects; the matching rows of Playback are then dimmed.

**Follow the last applied layout preset**, two rows below, is on by default. While it is on, applying a
layout preset to a project also chooses it in that list:

- These choose it: a click on a layout preset in the **Layouts** tab (yours or a built-in one),
  **Apply…** with every part ticked, and **Import layout preset…** with **Apply** ticked.
- These never choose it: **Save to layout preset**, **Save current as layout preset…** (and **Save
  as new…**), **Revert**, **Apply…** with only some of the parts, a layout preset without tracks, an
  import without **Apply**, **Rename…** and **Duplicate**, or anything applied to a 9:16 project. To
  start new projects from a layout preset you have just saved or imported, apply it once or choose it
  in the list.

Switch it off and only the list changes the choice, so a click on a layout preset in the studio no
longer moves it.

In the **Layouts** tab, the layout preset that new projects start from has a small file-with-plus
icon after its name (and after **Modified**, when both show); point at it for a reminder. With
**Default** chosen, or when the layout preset chosen is gone, no row has it.

If the layout preset chosen is deleted, the list shows **Default**, and the next new project starts
from the default look and says so once.

### New vertical versions

The first vertical version of a replay (see
[Horizontal and vertical versions](/guide/studio#horizontal-and-vertical-versions)) starts from the
layout preset shown in **Settings → Playback → New vertical versions start from**. **The look of the
16:9 project** is the vertical form of the look the project has. The list also has the built-in
vertical layout presets and your own vertical ones that have tracks. What you choose is the first
choice when **9:16** asks what to start from.

One of your own gives the places, styles and colours you saved, on the cards too. The skin and
gameplay look, the player's name and picture, the sound and the cut come from the horizontal version.
An element drawn from the skin you saved the layout preset with takes the skin of the play; one in
another skin keeps it. The video opens and ends as it does with a built-in vertical layout preset.

While **Follow the last applied layout preset** is on, applying a vertical layout preset to a 9:16
project chooses it here. A horizontal one, which is made smaller there, changes neither list. In a 9:16
project the **Layouts** tab marks the one chosen with an icon.

When the layout preset you chose was deleted, cannot be read or is horizontal by now, the vertical form
of the project's look is offered instead, and a notice says so.

### The rules a new project starts with

Besides the look, a layout preset keeps how a new project's timeline is laid out, in its **Intro,
outro, failure & mix** part: which cards there are and how long, the transitions between them, the
music under the intro cards and the results, the failure effect, and the mixer. Set them up in a
project, then save the layout preset: nothing else is needed, and nothing but you changes them.

- A card you disable or delete is saved as off. To bring a card back, add it from **Media →
  Project**; it takes the length the layout preset has.
- A song under the intro cards counts as the intro music, linked to the cards or not.
- The failure effect's style, length and ending transition can only be changed in a project of a play
  that failed. A project of a play that passed saves them back as the layout preset has them.
- The mix is whatever the Mixer shows: the faders of **Gameplay audio** and **Card music**, the
  levels of the game sounds, and the master with its loudness normalisation.

A layout preset without that part (a built-in one, **Default**, or one saved with the part left out)
gives the app's own rules, with **Music under the intro cards** and **Loudness normalisation** from
**Settings → Video export**. When the layout preset chosen has rules of its own, those two rows are
greyed out.

## The Modified badge

Change something a layout preset saves after applying it, and the preset's row shows a **Modified**
badge. The fixed tracks (background, playfield, cards, gameplay audio and card music) keep no eye or
mute state in a preset, so turning one off does not count; for the playfield, only moving or scaling
it does.
A built-in layout preset can change between versions (the boxes of the strain graph, the leaderboard
and the keys of Arc, Block, Hairline and Arcade did). A project that started from one keeps the boxes it
was saved with, and then shows **Modified** until you apply the layout preset again.
A **Modified** box above the list also names what changed, for example "Results 2: Arc → Block". It
has three buttons:

- **Save to layout preset** saves the changes back to the preset in one click. It keeps only the
  parts the preset already had, and what the project cannot say (a failure effect in a project of a
  play that passed, a card that is off) stays as the preset has it. A built-in layout preset cannot
  be written over, so for one of those the button opens **Save as new…** instead.
- **Save as new…** saves the project's look as a new layout preset.
- **Revert** applies the layout preset again, and so puts the look back. The lengths, transitions
  and music of your cards are not the look: they stay as you have them, and stay listed until you
  save them or change them back. Revert does not change which layout preset new projects start from.

The rules are listed as the preset has them, then the project: "Results: 9 s → 12 s" when you
dragged the results card longer.

Right after saving or applying, the box is empty. A card is listed only once you change its look
from what the preset would give it.

<Shot name="layout-presets-modified" caption="The Modified box after a change, with Save to layout preset, Save as new… and Revert" />

## Save your own

Choose **Save current as layout preset…** and type a name. The element and sound tracks you
added go in, with every clip, as it is. Of the fixed tracks, only their place in the stack is
kept here, and the playfield's transform.

- To leave a track out, delete it first, or turn its eye off. A track of your own saved with its eye
  off is off when the preset is applied.
- A link between two clips is kept when both are saved.
- Files too big to pack are only referred to, and the dialog says so.
- If the name is one of your own layout presets (capitals and spaces do not count), the button reads
  **Replace** and saving overwrites that preset. A built-in preset's name does not count.
- A horizontal and a vertical layout preset never overwrite each other. If the name belongs to one
  of the other shape, the dialog says so and asks for another name.
- Saving does not change which layout preset new projects start from (see
  [New projects](#new-projects)).

<Shot name="layout-presets-save" caption="The Save as layout preset dialog, with Choose parts… open" />

Cutting the play before you save: a clip you cut with Shift+Razor is saved as the pieces it
became, each placed by its offset from the start of the play. On another replay the cuts fall at the
same offsets, which are not that replay's cuts. Save before you cut the HUD, or delete the pieces
you do not want kept.

### Choose parts…

**Choose parts…** is folded away in the save, apply and export dialogs. Open it to leave a whole part
out. The parts are:

- **Scene cards**
- **Intro, outro, failure & mix**
- **Elements & tracks**
- **Skin & gameplay look**
- **Auto cursor** (applied to the Auto project you have open; a replay project ignores it)
- **Video export settings**
- **Thumbnail style**
- **YouTube title & description**

The colours of the elements, the cards and the thumbnail belong to those clips, so they go with
**Elements & tracks**, **Scene cards** and **Thumbnail style**; there is no part of their own.
The dialog counts how many parts are ticked. Apply only the parts you want when, for example, the
cards of one layout preset should go with the tracks of another.

## The menu of a layout preset

The **…** button of one of your layout presets opens a menu:

- **Apply…**: ask first, with **Choose parts…**.
- **Rename…**
- **Duplicate**
- **Export…**: write the layout preset as an `.ordlayout` file to share. You can type the author's
  name (optional). A skin is never packed; only its name is saved, and that is also how the skin
  of the skin elements, the mod icons of the clips, the cards and the thumbnail is kept. A layout
  preset saved before the skin elements had a skin of their own gives them the skin of its **Skin &
  gameplay look** part (else the project's), and is not shown as modified for it. When you apply or start from a
  layout preset that names a skin your library lacks, you are told once for each name: the mod icons
  of the clips, the cards and the thumbnail draw text badges, and the skin elements use the skin
  of the layout preset's **Skin & gameplay look** part (else the project's), which the message names.
- **Delete**: the preset goes to the system's trash, where it can be restored.

## Share a layout preset

**Export…** writes an `.ordlayout` file. To use one you received, choose **Import layout preset…**
in the tab, or drop the file on the tab. A preview of what it holds comes first, and
nothing changes until you choose **Import**. If one of your layout presets for the other shape of
video has its name, type another. The imported layout preset is listed under **Mine**.

## Edit one as files

**Style folders**, at the bottom of the Layouts tab, makes a folder of files from a layout preset, or from
the project as it looks now, and shows in the studio what you change in them. See [Style folders](/guide/style-folders).
