# Studio

The studio is where a play becomes a video. It opens around the playback screen: press `E`, or choose the
**Edit video** button in the bottom-right controls of the playback screen. `E` again, or **Playback view**, closes it.

This page tours the screen. For the shortest path to a video, see
[Make your first video](/guide/first-video); [Time line](/guide/timeline),
[Layout presets](/guide/layout-presets) and [Media](/guide/media) have the how-to.

What the studio shows is what the video will be. The monitor draws the picture exactly as the
export draws it.

<Shot name="studio-overview" caption="The studio: library at the left, monitor, inspector at the right, timeline below" />

## The parts of the studio

- The **monitor** in the middle is the picture. Elements on it can be picked, moved and resized.
- The panel at the left has four tabs: **Layouts**, **Elements**, **Media** and **Transitions**.
- The **inspector** at the right edits whatever is selected. With nothing selected it shows the
  **Project** panel: **Skip intro**, **Website data** and the master level. A playfield clip has the **Skin & gameplay**
  section, and a game sound clip **Ignore beatmap hitsounds**.
- The **timeline** below has two tabs, **Timeline** and **Mixer**.
- The switch at the top, **Video** and **Thumbnail**, changes the workspace. The thumbnail workspace
  is described in [Export](/guide/export#thumbnail).

The studio keeps its work for each replay (or each difficulty played by Auto). A new one starts from
the look you used last. The film icon in the top bar (**Export video…**) exports the project as it
is: the monitor shows exactly that, whatever **Hide UI** (`H`) is set to on the playback screen.

### Mod icons

A clip that draws its mods one by one (a leaderboard, the Broadcast bar, the Classic player info,
and the results and player cards) can draw them as the icons of a skin instead of text. Select the clip and choose a skin in the **Mod icons** row
under its style's options: the first choice, **Text badges**, is what the clip draws until you choose
a skin. A mod the skin has no icon for and `NM` keep their text badge, and the icons are the ones of
the stable skin elements (`selection-mod-hidden` and the like). The built-in skins have none, so choose
one of your own; a skin with no mod icons gets a yellow mark beside the list, and the mods stay text
badges.

A mod at another speed than its usual one keeps its icon where the speed is written beside the mods
(`1.30×`: the Mods element, the leaderboards of the seven looks, the Broadcast bar, the Classic player
info and the player of the vertical layouts). Where the speed is part of the mod (`DT(1.3x)`, on the
cards and thumbnails) or is not written at all, such a mod is a text badge.

The Classic, Compact rows and Showcase cards leaderboards and the Broadcast bar have a **Show
mods** switch among their options. It is on in a new clip, and off in the projects and layout presets made before
these looks could show mods. When the
Broadcast bar has no room for the mods and their speed on one line, the speed goes on a line under them.

Like everything else in a clip, **Mod icons** is the clip's own: changing the skin of the playfield
clip, or the Mod icons of another clip, never changes it. With several clips selected (a leaderboard
and a results card, say) the row writes to each clip that draws icons, says **Mixed** when their
choices differ, and is one step you can undo. A new clip starts with **Text badges**. If the skin
is no longer in the library when you open the studio, the clips go back to text badges in one step
you can undo, with a warning; for a skin that cannot be read just now see
[Skin & gameplay](#skin-gameplay). A [layout preset](/guide/layout-presets) keeps the skin by its name.
The thumbnail has a **Mod icons** choice of its own (see [Thumbnail](/guide/export#thumbnail)).

### Skin & gameplay

Every playfield clip keeps its own **skin** and how the gameplay looks, so two plays in one video can
be drawn in different skins. A new project's clips take the defaults in **Settings → Playback** at that
moment; after that each clip's values are its own, so changing the settings never changes a project
that is open or one you made before, and changing one clip never changes another. Select a playfield
clip or a failure effect; its **Skin & gameplay** section in the inspector has:

- **Skin**: each change is a step you can undo.
- **Cursor size** and **Follow circle size** (the cursor also scales with the beatmap's circle size).
- **Show 300s**, which draws the 300 judgements osu! normally hides.
- **Ignore beatmap skin** and **Ignore beatmap colours**, which use the skin's images and the skin's
  colours instead of the beatmap's own.

The **↺** button at the right of the heading sets the skin and the gameplay look of the selected
playfield clips back to what new projects start with (the skin part of the layout preset they start
from, else the values in **Settings → Playback**), in one step; it is greyed out when they already
match.

With several playfield clips selected the section edits all of them: a row where they differ says
**Mixed**, and setting a value sets it for every selected clip. A video can draw at most four
different skin settings (a skin, with or without the beatmap's skin and colours) at once, because each
is kept on the graphics card (the skins after the first count against **Media memory limit** in
**Settings → Performance**, so the preview keeps less video cached); an edit that would need a fifth is
refused with a message. A skin that only a game sound clip uses counts among the four, but only its
sounds are loaded, never its pictures.

Every other clip that draws or plays with a skin has a **Skin** of its own too: an element that draws
the skin's images (the score, the combo, the accuracy and the like, in a skin style) has **Skin** and
**Ignore beatmap skin** in its style section, and a game sound clip has **Skin** in its **Game sound**
section (the skin whose hit sounds and effects it plays). A clip takes the skin of the playfield clip
it covers when you put it in (or the one drawn first), and keeps it. Clicking a playfield clip selects
the game sound clip linked to it too, so one **Skin** change there writes both (hold Alt to select the
playfield clip alone); the skin elements and the failure effect are not in that link and stay as they
are. A failure effect is linked to its own sound the same way: change it by selecting the failure
effect (its **Skin** writes its sound too), by selecting it together with the playfield clip, or with
the **Skin** menu of the top bar. Every clip is drawn and heard with its own skin: a skin HUD
element in its skin, a failure effect with its own look, a game sound clip with its skin's hit
sounds.

With clips of several kinds selected a **Skin** row appears that writes the skin to each clip that
has one, says **Mixed** when they differ, and is one step you can undo; the **Mod icons** are not
changed by it.

A game sound clip has **Ignore beatmap hitsounds**, which plays the skin's hit sounds instead of the
beatmap's own samples. **Skip intro**, in the **Project** panel with nothing selected, starts the
gameplay where the skip button would go; it belongs to the project, as it decides which part of the
replay the video is cut from. The **Skin** menu of the top bar is the same as on the playback screen: choosing
a skin there writes it to every clip that has a **Skin** and is not on a locked track (the playfield clips,
the failure effects, the game sound clips and the skin elements), and takes the **Mod icons** of the clips
and the thumbnail that already use a skin to it too, as one step you can undo; clips on **Text badges** stay.
It does what changing **Skin** in this panel does with all those clips selected, plus the mod icons. Hover a row for what it does. How dark the background is belongs to the **Background**
clip, whose **Dim** you set in the inspector. A layout preset that has a skin part gives its skin and
gameplay look to every playfield clip and game sound clip once; the clips keep their own copies
afterwards.

**Keep as it is**, under **Website data** in the same panel, puts the leaderboards, player and beatmap
data of the video into the project. The preview and every export then show it as it was, also
offline, and each version of the project keeps its own. **Data of** is when the oldest of it was
had. **Update now** asks the osu! website again. Undo takes back either of them. It has other players'
names and scores in it, and a project file takes it along unless you say otherwise
([Privacy](/guide/privacy#website-data-kept-in-a-project)).

A yellow mark under a clip's name says that something is missing which is no fault: rest the pointer
on it, or reach it with Tab, to read what. **No osu! website data** means that the clip shows values
only the website has; **Set up…** opens the settings where you connect the osu! API, and **Retry**
asks again when the website could not be reached. **Don't show again**, behind the **NO WEBSITE DATA** mark above the
preview, hides both on this computer while the API is not set up, and
[a setting](/guide/settings#osu-api) brings them back.

When the website cannot be reached or does not answer, the preview and the export use the last
answer the app got, and the mark above the preview reads **WEBSITE DATA OF** with its date. The
library's leaderboard and lookups show the error instead.

A skin can be out of reach for a while: its osu! folder is off in **Settings → osu! folders**, on a
drive that is not plugged in, or not the one that is read now (you chose another one there). The
studio then says so and uses the default skin (and text badges for **Mod icons**), while the project
keeps your choice; the skin is shown again as soon as it can be read. **Export** asks first when the
video would be made without it. A skin that was deleted, from the library or from its osu! folder,
is replaced with the default one, in one step you can undo.

## The monitor

Click an element on the picture to select it (click again on the same spot to go a layer deeper,
or right-click to list everything under the pointer). Then:

- Drag it to move it: this changes its **Position**. It snaps to the frame, the safe areas and the
  other elements; hold Alt to place it freely. When the position has keyframes, the drag sets the one
  at the playhead (a new one if there is none).
- An element has one handle, at the bottom-right corner of its box. Drag it to change the **Size** of
  the box. The skin's own elements and the elements that keep their shape (the score, the combo,
  the character and the like) keep their proportions; the others stretch. A size is not a scale and
  has no keyframes. Alt turns snapping off here too.
- The play, a card, the background and a failure effect have a handle at each corner instead: drag one
  to **scale** the picture about the corner across.
- With several clips selected, drag inside the shared box to move them together, or a corner of it to
  scale them about its centre.
- With the monitor in focus (click it), the arrow keys move the selection by 1 px, with Shift by 10.
  Esc takes back a drag that changes the project, here and everywhere else in the studio: a clip, a
  slider, a fader of the mixer or a picture being framed goes back to where it was. A drag of the
  playhead changes nothing in the project, so the playhead stays where you dragged it.

Each drag is one step of the history, named after what it changed ("Position of Score", "Size of
Score").

To look closely at the picture, choose a zoom in the menu above the monitor, or hold Ctrl and turn
the wheel. Space and drag, or the middle button, pans. Shift+Z (Alt+Z with the DaVinci Resolve keys) goes back to Fit. A zoomed picture is
drawn at a lower resolution while the video plays; paused, it is the exported picture.

**Safe areas** above the monitor draws the title and action safe areas over the picture. In a
vertical project it is a list instead: choose **YouTube Shorts**, **TikTok**, **Reels** or **All
platforms** to shade what a phone does not show of the video. That is a strip at each of the four
sides, which the phone cuts off or the app writes over, and a block at the lower right, which the
app's buttons stand on; beside and above that block the picture is free. The sizes were measured on a
few phones (the platforms publish numbers for ads only), so another phone may differ a little. For
another app, or when one has moved its buttons, choose **Custom** and type how much is covered at the
**Top**, **Bottom**, **Left** and **Right**, in pixels of a 1080 × 1920 video. Custom has no block:
the first time it takes the numbers of the platform chosen before, with its buttons counted in
**Right**. A drag on the picture snaps to the edges of what the chosen platform leaves free, and to
the left edge of its buttons when what you drag reaches into their height; while the list is on
**Off**, to those of **All platforms**. The choice is remembered on this computer, and nothing of it
is in the video.

**Move to edges**, beside the list, makes the most of the room the platform leaves: everything above
the gameplay moves together to the top edge of the safe area, and everything below it to the bottom
edge. Sizes and the distances within each group stay, and one Ctrl+Z takes it all back. Pictures,
videos and the skin's skip button are left alone. A group that is too tall for its room stops at the
edge of the gameplay, and the notice says how many pixels it lacks. When an element of a group that
is too tall already touches the gameplay, that whole group stays where it is, and the notice names
the element. It happens once: choose another platform later and nothing moves until you press it
again. The notice names what had to stay behind: elements on locked tracks, and those in the covered
part that there is no room for. Of the elements above and below
the gameplay it also names those that still reach into the covered left or right side or into the
block of the buttons, which you move yourself. An element at the height of the gameplay is
never named, nor is one that stands wholly inside that block; and a side does not count for an element that touches
the edge of the picture there.

**Save frame** above the monitor (Ctrl+Shift+E) keeps the frame at the playhead as a PNG picture, at
the size the video is exported at and the same as that frame of the video. While the video plays, it
pauses first. It waits for the files and the leaderboard the frame shows, and tells you when a file is
missing from it. A change to the project while it waits gives the frame up: save it again. The picture goes into this project's **Media**, named after its time and the song
(`1m02-345 Song.png`); **Show in library folder** in its menu finds the file. **Use in thumbnail** in
the notice puts it on the project's [thumbnail](/guide/export#thumbnail).

<Shot name="studio-select-element" caption="Selecting an element on the monitor" />

## The inspector

Select a clip and the inspector shows what belongs to it, from the top: its file (when it has one),
**Enable**, where it lies in time, its group, the replay it reads, its **Style** and the style's
options, its links and fades, and its **Transform**.

**Transform** has these rows. **Position**, **Scale**, **Rotation**, **Opacity** and **Crop** have
keyframe buttons (the diamond adds a keyframe at the playhead or removes the one there, the arrows
jump to the previous and next one); **Size** and **Anchor** have none.

| Row      | What it sets                                                                                                                                                                                                              |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Position | Where the top-left corner of the element's box is on the 1920 × 1080 picture. You are shown the corner; what is kept (and keyframed) is the offset from where the style puts the box.                                     |
| Size     | The box's width and height. Where the clip has no box of its own yet, it starts from the one the style draws. Styles that keep their proportions (the skin's, and types such as the score) change the other side with it. |
| Scale    | Scales the picture about the middle of its box.                                                                                                                                                                           |
| Rotation | Turns it, in degrees.                                                                                                                                                                                                     |
| Opacity  | How see-through it is.                                                                                                                                                                                                    |
| Crop     | Cuts a share away from each side of the box.                                                                                                                                                                              |
| Anchor   | How the box keeps its place in an output that is not 16:9: to the left, the centre or the right of the picture, or **Auto** to choose by where it is.                                                                     |

A number field can be dragged sideways to change its value (hold Shift for ten times as much, Alt
for a tenth).

The button at the right of the **Transform** heading is **Reset**. It puts the clip back in the
default place of its type: no box of its own, no offset, 100 %, not turned, fully opaque, not cropped,
anchor Auto, and all its keyframes removed. Hover over it to see the default values. A play, a card,
the background and a failure effect go back to the whole picture. Reset is one step of the history.

### Several clips at once

Select several clips (Ctrl+click on the timeline or the monitor). When they are all elements of one
type, the inspector shows their **Style**, and a change is made to all of them in one step:

- If they are in different styles, no style is marked in the picker. Choosing one gives it to all.
- If they are in the same style, its options are shown. An option whose value differs between the
  clips is left blank; setting it sets it for all of them.
- Clips of different types show no Style.

When they are all background clips, the inspector shows **Dim**, **Blur** and **Follow cursor**. With
storyboard clips among them, or storyboard clips alone, it shows **Dim**. A value that differs reads **Mixed**, and
setting it sets it for all of them in one step. The background under a card is linked to the card: hold
Alt as you click to select it alone.

The **Transform** heading's Reset applies to every selected clip that has a transform. The values of
Position, Size and the other rows are edited for one clip at a time.

## Elements and styles

An **element** is one thing on the picture: the score, the combo, the leaderboard, the pp counter.
Every element on the time line is a **clip** that owns its look. The **Elements** tab lists the
ones the time line has no clip of yet: click a row to select it, double-click it, press its **+**
button or press Enter or Space to add it (the arrow keys move between rows), or drag it onto the
picture or a track. Adding makes a new track with a clip over the play, in the element's default
style and place. **Text** adds your own words.
Pictures and videos of your own are added from the **Media** tab.

Select a clip, on the timeline or on the monitor, and the inspector chooses its Style and the
style's options (see [The inspector](#the-inspector)). **Style** starts folded to the style in use; open
it once and it stays open for every element and card. Nothing is shared with
other clips: splitting a clip copies its style, options and transform, and the two halves can then
look different. A clip shows where it lies on the timeline; to hide it, disable it (Shift+E) or
turn its track's eye off. [Style packs](/guide/style-packs) explains how to get more.

Every element and card has a theme of its own, which gives its style its colours,
fonts and plate. Under the style picker the inspector has a **Theme** section, folded to one line
by default: the arrow, **Theme**, the name of the built-in theme it is based on (in the accent
colour once something is edited), a swatch that sets the accent colour without opening the section,
and a reset. Open it (the arrow, or Enter on it) for **Based on**, which copies one of the
built-in themes into the clip (**Riso** is on cool grey paper, **Riso cream** on cream paper), and
every item that something draws from, in three groups: **Colours**
(accent, text, muted, surface and its opacity, border and its opacity, the four judgement colours),
**Type** (the three fonts, letter spacing, capital labels, text outline and its colour, text shadow) and **Plates** (the widget
plate, the card plate, card corners). A row the clip's style does not draw from is greyed out, with
its value kept, and says so in its tip. An item you changed has its label in the accent colour and a
reset that appears when the pointer or the keyboard is on the row and puts it back to the built-in
value; the reset in the heading puts back the whole theme. When the letter spacing is wider than
the style was made for, a label that would run into its neighbours or past its edge gets smaller
instead of wider. Whether the section is open is remembered on this computer, not in the project.

**Text outline** draws a line round the letters of the clip's style, in place of any outline of the
style's own, so that they read over a busy picture. It is a share of the letter height (up to 12%),
grows with the element and takes no room. The field shows the width that is drawn: 0 for a style
that has no outline of its own, and the style's own width where it has one; setting 0 takes every
outline away. A style that draws edges under its lines and no words, such as Visor's health bar,
shows 2 %: those edges are as wide as the style made them at any width, so 2 % is the style as it
is, and 0 takes them off.

The same rows govern the dark edges under thin lines and small marks that have no plate. The styles
of the built-in vertical layout presets that need them have them with no width set, as do Visor's
health bar and combo track in any video. With a width set, the built-in element styles that draw
them are those of Hairline and Visor wherever a thin line or a small mark has no plate, and the
vertical ones that have them already, Arc's Map info and Player info among them. No other built-in
style does: the Classic hit error bar, for one, has none. The edges are as wide as the style made
them, and at 0 there are none, though a hit error histogram still edges its mean line where the line
would be lost. The results and player cards of horizontal videos gain no edges. **Outline colour**
gives the edges its colour.
In the styles for horizontal videos the edge under a faint line is as faint as the line, and graphs
such as the strain graph and the hit error histogram have no edges: only their letters follow
**Text outline**.

**Outline colour** shows the colour of the style's own outline until you set a width
(of its edges, for a style that draws no words), and the theme's surface colour for a style without
one. With a width set, the outline takes the
surface colour, and letters too close to it take black or white, which the row's tip names.

The arrow beside **Text outline** unfolds four groups by the colour the letters are drawn in:
**Text**, **Accent** and **Muted** for the theme's colours of those names, and **Others** for
judgements, mods, grades and the style's own colours, gradients included. A group follows the two
rows above until it has a width or a colour of its own. Clearing the field makes it follow again,
and so does typing the value it would have anyway where that draws the same picture. The reset of a
row above puts its groups back with it.

**Text shadow** likewise gives the letters one shadow in place of the style's own, 0 taking every
shadow away (the second ink of the Riso cards is a print and stays), and the arrow beside it unfolds
**Shadow distance**, **Shadow blur**, **Shadow angle** and **Shadow colour**, which wait for a
strength above 0.

Letters that stand on a coloured plate or key (in Block, Riso, Facet and Arcade's leaderboard, for
example) take no outline and no shadow you set.

A colour option of a style (an **Accent**, say) is a role of the theme or **Custom**, a colour of your
own; for a custom colour the field beside the swatch takes `#rgb`, `#rrggbb` or `#rrggbbaa`, the last
with an opacity (`80` is half). A colour picked from the swatch keeps the opacity it has, and typing
`#rrggbb` makes the colour opaque.

With several clips selected the section edits all of them: a value that differs reads **Mixed**,
and what you set goes to every one of them in one step. Choosing a style of one of the seven sets
(Arc, Block, Hairline, Arcade, Riso, Visor, Facet) also brings that set's theme when the clip's theme has not been
edited and is not one of that set's already (a clip on **Riso cream** stays on cream), and keeps it otherwise. A clip you add starts with the theme of the first clip of the
video, and each clip keeps its own after that. To change the main colour of the whole video, select
every clip (Ctrl+A) and change the colour in **Theme**. A colour option set to **Custom**, the clips on
a locked track and the thumbnail's **Accent** stay as they are. The thumbnail has a theme of its own too: its
**Theme** section is in the style's **Properties**, and its **Accent** (in the thumbnail's header)
is the same value; neither changes the video.

The same goes for the cards: the intro cards (the player and the beatmap) and the results card each
have their own style and options. Select a card clip and the inspector chooses its Style, as for an
element; select several cards of one kind (Ctrl+click) to change them together. Splitting a card
copies its style and options, so the two halves can then look different, and a second results card
can be in another style than the first. **Exit** says how a player card, a beatmap card of a
horizontal video or a results card leaves at the end of its clip: **Fade**, or one of two movements
of its own look. A new card takes the first of those two. On a beatmap card and a results card
those two are over 0.3 s and 0.6 s before the clip ends, so that the fade of a join has the time
after them.

With one of those two, the pieces of a card you cut are still one card for as long as each follows
the one before it directly: together they move as the whole card would, and leave once, at the end of
the last piece. So trimming the last piece changes when the card leaves, and can change how fast the
earlier pieces play their animations. Moving it away or deleting it makes the piece before it the end
of the card, which then leaves there. With **Fade** each piece is on its own and fades out at its own
end.

A card you add from the **Media** tab (the **Project** items) takes the look of the first card of
its kind on the timeline, or, when the timeline has none, the first look the project's layout
preset has for that kind of card. So a style you chose for the player card carries over to one you add later.

The default intro cards are in the **Arc** style, a banner over a panel, in the colours and the
type of the card's own theme. The player card shows the player's cover, badges, plays per month and
a few facts (each can be switched off in the style's options) and, without the osu! API, for
Auto or for a player the website does not have, a title bar with what is being played. The beatmap card shows the CS, AR, OD and HP bars (a
white tick marks the value before the replay's mods), the difficulty over time and a row of facts.
Whatever data is missing is left out and the card closes up around the rest. The results card has
the same seven looks (Arc, Block, Hairline, Arcade, Riso, Visor and Facet), and the card's theme sets its colours.
Its **Credit** option draws a small "made with osu-replay-director" line in the bottom left corner;
it is on for new cards; a card in a project saved before the option existed has it off. Switch it
on or off in the card's options.

A new results card counts with the play under it (**Source**: **Replay**), from the moment in
**Starts at** (**Match the play** puts it in step), and shows the result once the play is over. With
**Source** set to **Result**, as on cards made before 0.4.0, it shows the result of the whole play,
however early it starts. Switch on **Final result** there to have the card say so; the tag shows
only when the card starts before the play is over.

A beatmap card has a **Beatmap** section with what the osu! website says of the beatmap: its
**Status** (Ranked, Loved, Graveyard…), **Favourites**, **Plays** and **Ranked date** (typed as
`2024-02-29`). Each field shows the website's value as a hint until you type your own over it, and
the button beside it, or emptying the field, goes back to the website's. A status of Pending, WIP or
Graveyard that you type is drawn without the website's date; a date you type is drawn with any
status. What you type is drawn
without the osu! API too, so a card of a beatmap the website does not have can show these values as
well. They belong to that card: another card keeps its own, splitting a card copies them to both
halves, and a layout preset does not keep them. With several cards selected an edit sets the value
in all of them. A vertical beatmap card draws none of the four, so it has no such section.

A clip that shows the player's place on a leaderboard has a **Data** section of its own: a
leaderboard, a results card, a text that writes `{rank}` and the thumbnail (its Data tab). It sets how
the clip ranks (PP or Score), how many scores it lists
(**Leaderboard size**: the first 50 or the first 100 scores the osu! API gave, 100 by default; the
website and the game show 50) and which scores it lists: all of them (Global), the ones with the
replay's mods (Same as replay) or the combinations you pick (Custom). The size, the order and the
mods belong to the clip: another leaderboard, a card or the thumbnail keep theirs. A results card that draws no place (its **Top
plays** option is off, the play is Auto's, or the website gave no data or no best scores) has nothing to rank: its
Data section and its **Place** row are greyed out, with a tip that says why, and keep what they
held for when the place is drawn again; the Data section of a failed play's results card is greyed
out too, since a failed play has no place on the map; its **Place** row stays editable. Select several
clips to see what they have in common (**Mixed** where they differ) and to set them all at once; the Data section of a selection is greyed out only when none of the selected clips draws a place, and an edit
still reaches every one of them. The
website is asked once for each set of scores, however many clips need it: clips that differ only in
their order or size add no request, and the section shows how many requests the clip's scores take. The scores the API gave
come best score first; the board keeps the first 50 or 100 of them and then sorts those by the
order you chose. The player's place is its position among them. A new leaderboard ranks by PP, which compares scores from stable and from lazer. The
website gives no PP on beatmaps that are not ranked or approved (loved and qualified ones): a
leaderboard of such a beatmap is ranked by score whatever you choose, and so is one for a play
whose own PP cannot be worked out (the PP calculation is unavailable or failed); the footer says
**Sorted by score** then. A project or a layout preset saved by an earlier version opens with its
leaderboards, cards and thumbnail ranking the way the project's first leaderboard did, each now
keeping its own settings. A new text with `{rank}` takes the place by PP, among all scores, from its
own Data: it is filled in when the text is made, so writing `{rank}` later does not follow a
leaderboard.

A leaderboard's Data section also says where its scores come from (**Scores from**): the
**Website** (the osu! leaderboard), your **Local replays** or **Both**. Until you choose, it is the
website while the osu! API is set up or the project keeps its website data, and your local replays
otherwise; the button beside the row goes back to that. Local replays
are the replays of the same difficulty in your library, from stable, lazer or imported, anyone's,
except the one being played. Each is listed with what its file says (the name, the score, the
accuracy, the combo, the mods) and the pp the library worked out for it; none has a picture, which you can
set on its row. Local replays are read from the library, never asked of the website, so a leaderboard
of them alone takes no request; with **Both** a local replay of a score the website lists shows once. The
mods filter limits the local replays like the website's scores, and when the leaderboard is ranked by
score a replay recorded by the other game (stable or lazer) is left out, since their scores are not
comparable. The choice belongs to the leaderboard clip and a layout preset keeps it; an export carries the replays' values, so
the video lists what the preview did.

A leaderboard also has a **Rows** section that lists the scores it shows, with the place each has on the board. Untick a row to leave it
off, or tick it again; your own score on the website that is this replay is left off by default
(marked `= replay`), and ticking it lists it next to the replay's row. Select a row (Ctrl or Shift for more rows), in the list or by clicking it on the monitor, to change what it shows (by keyboard, Tab goes into the list, the up
and down arrow keys move between rows, and Space or Enter selects): its
name, picture, grade, mods, accuracy, combo, misses, pp and score, the same nine for every row. A field shows
the value the row started with (the website's, or the replay file's) until you type one over it; a typed value
wins, the button beside the field gives the starting value back, and **Reset the row** does so for all nine. A
value the clip's style does not draw is greyed (hover says so) and cannot be typed, since typing it would change
nothing; the value the board is ranked by can always be typed, and what was typed before a change of style is
kept and cleared by **Reset the row**. The
board is ranked by the values it shows, so a typed score or pp moves the row. The **+** button adds a row of
your own that starts with the values the play ends on (its grade, mods, accuracy, combo, misses, pp and score),
right next to the replay's row, and says where the play stands at its end: type over what you want to differ. Numbers are written as `98.12%`, `1,412x` and `1,000,000`, and no mods as `NM`; a field takes a value typed that way or bare (`98.12`, `1412`). The delete button removes a row you added; a row of the website or of a local replay can only be left off with its tick. **Select the rows with the same name** picks every row of one player, and the reset button
puts the leaderboard back to the scores as they come. The replay's own row is always listed, among the scores in the place its value gives it (its tick is always on; last, with no place, when several leaderboards are selected),
and cannot be changed here: its
name and picture are the clip's Player values, and so are those of the player's other scores unless
you type them in the row. The rows belong to the leaderboard clip: another leaderboard, a layout
preset and a project that never touched them keep the website's scores, and a split copies them
into both halves. Where the website has no leaderboard to give (the osu! API is not set up, the website
cannot be reached and the app has no earlier answer, or the beatmap has none), a leaderboard of the website draws the rows you added and the
replay's own, ranked among themselves; without added rows it draws the replay's row alone, with no place. With several leaderboards selected the list holds the rows of all of them and a
change is written to the leaderboards that list the row.

A results card has a **Top plays** section that lists the player's best scores the card shows, with this play among them in the place its pp gives it (its own line, **This play**, is always listed). It works like the leaderboard's Rows: untick a score to leave it off, select one (Ctrl or Shift for more) to change its beatmap name, difficulty, cover, grade, mods, accuracy, combo, pp and date (typed as `2024-02-29`), with the same greyed fields and reset buttons (the built-in cards draw no difficulty, accuracy or combo), and add a score of your own with the **+** button: it starts with this play's grade, mods, accuracy, combo and pp, right below this play, with no difficulty, cover or date until you give it one. The pp the play adds to the player's total is worked out from exactly the scores the card lists (the best first, each counting 95% of the one above it, up to the hundredth) and this play's pp, so leaving a score off or typing a pp changes it (the bonus pp, which osu! raises slightly with more scores, is left as it is: the figure is an approximation, by about 2 pp at most); a style that shows the player's total pp with this play also gets a **pp gain** row in the Player section, where you can type the gain yourself. No request is made for any of this: the best scores come from the one request the card already makes, and the covers of the scores in view are pictures downloaded from the website's picture host. The scores belong to the card, like a leaderboard's rows. A player card's Player section can also take a badge off (or add a picture of your own as a badge) and change the number of plays in a month under **Monthly plays**, which shows one year at a time and turns to any year from 2007 to this one; what you do not change follows the website.

Pictures of a player (the avatar, the cover, badges), of a leaderboard row and the covers of best
scores can be GIF files, as well as PNG, JPEG and WebP. A moving picture follows its own clip's
time: it starts with the clip, not with the video.

The leaderboards of the application's styles (Classic, Avatar + grade, Compact rows, Showcase cards
and the Arc, Block, Hairline, Arcade, Riso, Visor and Facet styles) can follow the player. With **List**
set to **Follow player** (the default) the leaderboard shows a window of the whole list, up to 100
scores (the **Leaderboard size**), and the window scrolls as the player passes scores: the player's row stays at the position
you choose (**Player position**: bottom, second from the bottom or middle) while there are scores
above it, then walks up the window as it nears the top. **Scroll time** is how long a change of a
few places takes to scroll (300 ms by default; a jump of many places takes up to three times as
long). A player below every score of a full board (one the API gave the whole 50 or 100 of, with
more below) has no rank (`—`), with three dots above the player's row; a board with fewer scores
than its size ranks the player after the last one, with no dots. **Fixed top** keeps the first rows of the list, as earlier versions did. A
project or a layout preset made with an earlier version opens with the leaderboard following the
player.

The Facet pp counter, leaderboards and results card have **Gem facets**, cut faces in the accent colour like a gem: on
in what you add now, and off in what was saved before the option existed.

The Arc, Block, Hairline, Arcade, Riso, Visor and Facet leaderboards have an **Other rows** option, how strongly the rows
of the other players show next to the player's own (100% leaves them as they are). A new leaderboard
dims them by its style's default; one saved before the option existed keeps showing them as they were.
The Arc leaderboard also has **Mods gap**, the space between the pp and the mods column (0 to 20 px).
A new Arc leaderboard has 4 px; the built-in Arc layout preset sets 13 px, to match its wider box. A
clip saved without the option keeps the 4 px it always had.

Some elements have a second way to be drawn, listed right after the look's own style in **Style**.
**Rank chase** (the leaderboard, in every look) adds how far the player is behind the row above and
ahead of the row below; a gap under **Near level** stands out. **Chips** turns the two marks off,
and they are not drawn when a board of many rows leaves no room for them. **Difficulty badge** (the
stars, in every look but Hairline) shows the rating with the colour of its difficulty, or with the
theme's accent with **Difficulty colour** off. **Combo track** (the combo, in every look) shows the
combo against the full combo of the beatmap, with a mark at the best so far and **FC** while nothing
has been missed; **Best notch** and **FC tag** turn those two off. **Histogram** (the hit error, in
every look) counts every hit of the play so far in bars from early to late, and the bar of the newest
hit lights up for a moment. **Mean line** turns off the line at the average, and **Counts** the row
with the 100s, 50s, misses and slider breaks. The built-in layout presets use none of them.

The **Mods** element writes the mods of the play, one mark each in the order players write them (HDDTHR), and
after the speed mod its speed (`1.30×`) when that is not the usual one. It draws nothing
for a play with no mods (no "NM"). **Speed**
turns the speed off, and **Align** (Left, Center or Right; Right by default) says which edge of its
box the marks keep. A clip that has a skin chosen under **Mod icons** draws that skin's icons
instead of the marks; a mod the skin has no icon for keeps a mark of the style's own. A row wider
than its box is drawn smaller as a whole. A new project does not have the element and the built-in
layout presets do not place it: add it from the Elements tab (it stands at the right, above the
keys). Applying a built-in layout preset replaces a Mods track; save your own layout preset to keep it.

The **Character** element draws a small figure at a desk that plays along with the replay. Its one
style, **Ink**, is a black cat with a pen on a drawing tablet and a paw on two keys. The pen's tip
follows the cursor exactly, and waits at the edge while the cursor is outside the playfield. The cat
faces you, so its right is your left: when the cursor goes to the right of the playfield, the pen
goes to the left of the picture, and when it goes up, the pen goes away from the cat, toward you.
The first key is the right one of the picture. The head and the eyes follow the cursor a moment
later, so quick jumps look calm. The paw on the keys presses the key that is held and rises over the
last one it let go of. With both keys held it stays between the two; in fast alternating presses, in
a break too, it stays near the middle and leans toward the one that is down. The cat blinks and
breathes by the clock alone, so the same moment always looks the same, in the preview and in the
export. Without a cursor the pen rests in the middle of the tablet. Without key data (a stable play
with Relax) only the paw on the keys rests; the pen still follows the cursor.

Ink's options are colours, in two groups: **Cat** (Body, Outline, Eyes, Paws) and **Desk** (Desk,
Tablet, Keys, Pressed key, Pen). Every colour is drawn as you pick it; the edges and shadows are
worked out from it, and two parts given the same colour still keep a line between them. A new
project does not have the element and the built-in layout presets do not place it: add it from the
Elements tab (it stands at the right, below the keys, 380 pixels wide). Applying a built-in layout
preset replaces a Character track, as it does a Mods track; save your own layout preset to keep it.

The strain graph, the leaderboard, the keys and the mods of these styles fill their box: they draw at the
scale the box's height gives them and spread their columns across its width, so a narrow box keeps
its text at its size. A leaderboard in a box taller than 400 pixels (in the 1920 by 1080 frame) may be
laid out up to about 2% narrower than its natural width, so that its columns end at the box's right
edge; a box 400 pixels high or less keeps its natural width, as it always did.
In the same frame, the built-in layout presets of these six looks put the strain graph and the
leaderboard in a column 316 pixels wide at the left. The keys are in a box 296 pixels wide that
starts at x 1604, so that both sides are 316 pixels from the frame's edge. The leaderboard is 424
pixels high, which spaces its rows about 50 pixels apart. The Showcase layout preset's leaderboard is
315 by 408 pixels. A project or a layout preset you saved earlier keeps the boxes it has.

### Behind the card

A card can dim and blur what is under it while it shows. Select the card and set **Dim** (0 to 100 %)
and **Blur** (0 to 100 px) in **Behind the card**. It covers every track below the card, and comes and
goes with the card. Tracks above the card are not changed. With several cards selected the values go to
each of them, and a field says **Mixed** when theirs differ.

A card you add from the **Media** tab starts with the values of the first card of its kind that has
them on. When none has, it starts with those of its style: 70 % and 28 px in the Arc style. The built-in
results cards of a 9:16 project start with 0 % and 10 px instead, so that the play stays in view under
them. That does not cover a card with a background clip of its own, as the results of a failed play
have: there the background clip is dimmed and blurred as the style says. The cards of a new 16:9 project
have none. This is what lets the results lie over the end of the
play: see [Start or end the video at the playhead](/guide/timeline#start-or-end-the-video-at-the-playhead).

## The player's data

A clip that shows the player, such as a player card, a results card or the player info, has a
**Player** section in the inspector. It lists what that clip's style shows: **Name**, **Picture**,
**Country** and numbers such as **Global rank**, **Profile pp**, **Accuracy** and **Play count**.

Each value comes from the replay or the osu! website until you give your own. Type a name or a number,
choose a country, or press **Choose…** for a picture. With **No picture** beside it, the look draws the
first letter of the name or leaves the frame empty. A number can be typed with or without its signs (`#1,234`, `98.71%`), and `none` shows no rank.

Below **Country**, **Shown as** draws the country as its flag or writes its code (in the thumbnail's
**Data** tab it is below `{country}`). A country with no flag is written as its code.

To give one value back to the replay or the website, press the reset button at the end of its row, or
empty its field. The reset button in the section's heading does it for every value. These values belong
to the clip: another clip keeps its own, and a layout preset does not keep them.

### Every clip that shows the player

To change the player everywhere in the video, select every clip that shows them. There are two ways:

- Press **Select every clip that shows the player**, the button with a pointer in the heading of the
  **Player** section.
- Right-click a clip on the timeline and choose **Select Clips That Show the Player**.

The section then edits all of them. A value that differs reads **Mixed**, and what you set goes to each
selected clip that shows it. One undo takes it back.

### A player looked up before

**Fill in from a player looked up before**, the button with a person in the section's heading, lists
the players whose data the app has kept. Type in **Find a player** to search the list. The one you pick
is copied into the selected clips: name, country, profile numbers, pictures, badges and monthly plays.
**Place** and **pp gain** belong to this play and are left as they are. It asks the website nothing,
works without the osu! API, and one undo takes it back.

The same button is in the thumbnail's **Data** tab. There it fills in the thumbnail's name, picture and
country.

### Frame a picture

A picture of your own sits under the frame the look draws, for **Picture** and for **Cover**. With the
clip selected, drag it on the monitor to move it, and turn the wheel over it to zoom. The inspector has
the same under the row: drag or wheel on the small picture, type **X** and **Y**, or move **Scale**.
**Reset framing** fills the frame again, centred. With several clips selected, a change goes to each of
them that has a picture of your own.

## Layout presets

A **layout preset** saves a whole look: the element and sound tracks with every clip's style,
options, place and keyframes, with the cards and the colours. The **Layouts** tab lists the
built-in ones and your own. Click one to apply it in a single step; your clips keep their times.
A **Modified** badge shows when something the preset saves has changed since. A new project starts from
the layout preset chosen in **Settings → Playback → New projects start from**, which applying a layout
preset also sets.

Saving, applying, sharing and the rest are in [Layout presets](/guide/layout-presets).

## The timeline

The timeline works like a video editor's. Each **track** draws one layer of the picture, from the
bottom up, and a **clip** is a piece of a track: **Background**, **Storyboard**, **Playfield**, the element clips
(the game's HUD and the widgets), **Cards**, **Overlays** and the sound tracks. The eye on a video
track switches it on or off in the monitor and in the exported video alike.

A **Storyboard** clip draws the beatmap's storyboard: its **Dim** darkens what it draws, and its **Frame** shows the beatmap's own choice, the 4:3 part or the 16:9 part. It follows the beatmap's time like the playfield does. When the storyboard draws the background picture itself, its clip covers the frame with black under the storyboard, as the game does, so a Background clip under it shows only where the clip is faded, moved or cropped. What the storyboard draws in front of the objects is a second clip, **Storyboard (front)**, on a track right above the playfield; it has its own Dim, Frame and place, and is linked to the first, so moving, trimming, splitting or deleting one takes the other along. The sounds a storyboard plays are one more clip linked to them, **Storyboard sounds**, on a sound track of its own with its own volume. Add the storyboard to a project from **Media › Project**: the first clip goes where you drop it, the front one above the playfield. A storyboard that asks for the skin's pictures looks each picture up in a skin first (the skin elements in the beatmap's folder, then the skin, then the built-in one) and uses the beatmap's own file only when none has it; its clips then have their own **Skin** and **Ignore beatmap skin**, which start as those of the playfield clip under them. What the storyboard does when something happens in the play (a hit sound, a hit, the play passing or failing) is drawn as the game draws it, from the hits, sounds and health of the replay or Auto play; the Pass and Fail layers show only while the play is passing or failing.

<Shot name="studio-timeline" caption="The timeline with its tracks and clips" />

Cutting, trimming, moving, linking, snapping, transitions and speed are in
[Time line](/guide/timeline).

## Media

The **Media** tab lists the pictures, videos and sounds of your project, with **Add file…** to bring
a file in. A row's **Add** button, or dragging the row onto a track, puts it on the timeline. See
[Media](/guide/media).

## Memory

The studio and the playback screen keep what they have decoded (video frames, the video decoders themselves, the sound of the
video files on the timeline and the parts of those files it has read) so that playing and moving
around the timeline does not decode the same thing again. **Settings → Performance → Media memory
limit** sets how much memory that may take in all: 512 MB to 4 GB, 1.5 GB to start with. When the
limit is full, what has gone unused longest or is farthest from the playhead is let go of first, and
never the picture on show, the sound being played or a video decoder used in the last few seconds.

- A **lower** limit uses less memory; jumping back to a place you left then decodes it again, which
  takes a moment.
- A **higher** limit keeps more of a long project ready, if your computer has the memory to spare.
- The change applies at once, with no restart. The app's other memory (the interface, the beatmap,
  the skin) is not counted, so the studio uses more than the limit in all.

## Mixer

The **Mixer** tab has a strip for each sound track: a fader, **M** (mute) and **S** (solo, for the
preview only), a level meter and a box to type the level. The game's sound has three more faders for
the music, the hitsounds and the effects. Each game sound clip keeps its own three levels (they are
also in the Inspector when a game sound clip is selected). The faders change the game sound clips of
that track that are selected, or the track's game sound clips when none is selected; a line under the
faders says which, and a fader says _mixed_ where those clips differ. Dragging sets those clips to
the same level, **Alt** with the drag keeps the differences between them, and a double-click puts
them back to 0 dB. A game sound clip moved to another track keeps its levels. The **Master** strip at the right is the whole video, with
**Normalize loudness** to set the final level: with it on, the master volume is not applied. The
final mix is brought to the target when the video is exported. The measure is of the whole video;
an In to Out export is measured on its own. Hover the **Loudness** title in the mixer for the same
note.

Every clip has its own fades: drag the square handles at the top corners of a clip. A picture fades
its opacity and a sound its volume.

The **Listen** volume under the monitor changes only what you hear, never the video.

## In and Out

The **Mark In** and **Mark Out** buttons under the monitor (keys `I` and `O`) mark a part of the video.
**Loop** plays that part over and over, and the [export dialog](/guide/export#writing-only-a-part)
can write only that part. See [Time line](/guide/timeline#in-and-out).

## Projects and saving

The studio saves your work as a project with several versions of each play. The library's Projects
tab lists them (see [Library](/guide/library#projects)). Opening a replay again opens the
16:9 version edited last, or the 9:16 one when there is no 16:9 version.

Work is saved by itself. Next to the project's name the header says what state it is in:
**Unsaved draft** (the play has no project file yet; one is made at your first change), **Saving…**,
**Saved · just now** (the time moves on), or **Save failed · Retry**. Ctrl+S writes at once.

Choose the project's name in the header to open the version menu. It lists the
versions of this replay; choose one to switch to it. **Save as…** (Ctrl+Shift+S) keeps the work so
far as a new version and carries on in it, **Rename…** (F2) renames the version you are in, and
**Show all versions in Library › Projects** opens the library's list. Each version is saved on its
own, so a new one is a safe place to try something.

The project menu in the top bar offers
**Export project…**, which writes a `.ordproject` file you can open on another computer. Its dialog
says what the file can take along: the files the project uses, the replay, the beatmap set and, for a
project that keeps it, the **Website data**, ticked to start with.

### Horizontal and vertical versions

A replay can have a horizontal (16:9) and a vertical (9:16) version, for YouTube Shorts, TikTok and
Reels. Each is a version of its own: a change of one never changes the other.

1. Choose **9:16** in the header, beside the save state. The first time, the vertical version is
   made at once, from the layout preset chosen in **Settings → Playback → New vertical versions start
   from** (see [New vertical versions](/guide/layout-presets#new-vertical-versions)). With none
   chosen it is a built-in vertical layout preset: **Block Vertical** for a project that has
   the **Block** layout preset, and the same for the other layout presets that have a vertical
   one. For any other (**Stable+**, **Showcase**, **No HUD**, your own, or none) it is **Arc
   Vertical**. A message says which one was used. The [Layouts tab](/guide/layout-presets) of the
   new version has the other vertical ones.
2. The version lays the video out for a phone. It opens on the play, with the beatmap card over its
   first 2 seconds, and ends with the results card over the play for 5 seconds, from just after
   the last object. After a failed play the results come once the failure effect is over. There is
   no player card. A storyboard is on or off as in the horizontal version; it fills the frame, so
   that its left and right sides are cut off, as those of the beatmap's picture and video are. Your
   own texts, pictures and videos keep their place in a picture 0.5625 times as large, in the middle
   of the frame. The opening stays as it is when anything of your own is before the play, a picture
   or a song too, when a card of the opening is on the track of the play or reaches into it, and
   when a track with clips is locked. The end stays as it is when you moved the results card, when
   it is on the track of the play, or when a clip of yours would lose a part of itself. Only one
   that runs along the whole video, such as a watermark or music, is cut where the video ends now,
   unless its track is locked.
3. The new version, named after the one it was made from with "(Vertical)" added, is open. Change it
   as you like.

<Shot name="studio-vertical" caption="The vertical version of a replay, with the vertical layout presets at the left" />

After that, **16:9** and **9:16** switch between the two; with several versions of a shape, the one
edited last opens. When the replay has no horizontal version, for example because you made the
vertical one without changing anything first, **16:9** starts a new one, the same as when you open the
replay for the first time. It is saved once you change it; the vertical version stays as it is.

You can also start from the library: **Make vertical version** in a
[replay's menu](/guide/library#replays). What you change in the horizontal version later is not
carried over to the vertical one.
