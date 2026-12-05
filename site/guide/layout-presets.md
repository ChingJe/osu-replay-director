# Layout presets

A **layout preset** is a saved look for a whole video. It keeps the tracks of the HUD (the score,
the combo, the leaderboard and the other elements), the cards, the playfield and the background,
with every clip's style, options, place and keyframes, and the colours. The **Layouts** tab at the
left of the [studio](/guide/studio) lists the built-in ones and your own.

<Shot name="layout-presets-tab" caption="The Layouts tab: the built-in layout presets, and your own under Mine" />

A layout preset never changes unless you save over it.

## Apply a layout preset

Click a layout preset in the **Layouts** tab. It applies in a single step, and Ctrl+Z undoes it.

- New project: a new project starts from the layout preset you applied last. Apply one once and
  every project you start after it begins with that look.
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

## The Modified badge

Change something a layout preset saves after applying it, and the preset's row shows a **Modified**
badge. The fixed tracks (background, playfield, cards, gameplay audio and card music) keep no eye or
mute state in a preset, so turning one off does not count; for the playfield, only moving or scaling
it does.
A **Modified** box above the list also names what changed, for example "Results 2: Arc → Block". It
has three buttons:

- **Save to layout preset** saves the changes back to the preset in one click. It keeps only the
  parts the preset already had. A built-in layout preset cannot be written over, so for one of
  those the button opens **Save as new…** instead.
- **Save as new…** saves the project's look as a new layout preset.
- **Revert** applies the layout preset again, and so puts the look back. The lengths, transitions
  and music of your cards are not the look: they stay as you have them, and stay listed until you
  save them or change them back.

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
  name (optional). A skin is never packed; only its name is saved.
- **Delete**: the preset goes to the system's trash, where it can be restored.

## Share a layout preset

**Export…** writes an `.ordlayout` file. To use one you received, choose **Import layout preset…**
in the tab, or drop the file on the tab. A preview of what it holds comes first, and
nothing changes until you choose **Import**. The imported layout preset is listed under **Mine**.
