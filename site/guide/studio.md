# Studio

The studio is where a play becomes a video. It opens around the player: press `E`, or choose the
**Edit video** button in the player's bottom-right controls. `E` again, or **Player view**, closes it.

What the studio shows is what the video will be. The monitor draws the picture exactly as the
export draws it.

<Shot name="studio-overview" caption="The studio: library at the left, monitor, inspector at the right, timeline below" />

## The parts of the studio

- The **monitor** in the middle is the picture. Elements on it can be picked, moved and resized.
- The panel at the left has four tabs: **Layouts**, **Elements**, **Media** and **Transitions**.
- The **inspector** at the right edits whatever is selected. With nothing selected it shows the
  **Project** panel: **Skin & gameplay** (the skin and how the gameplay looks) and the master level.
- The **timeline** below has two tabs, **Timeline** and **Mixer**.
- The switch at the top, **Video** and **Thumbnail**, changes the workspace. The thumbnail workspace
  is described in [Export](/guide/export#thumbnail).

The studio keeps its work for each replay (or each difficulty played by Auto). A new one starts from
the look you used last. The film icon in the top bar (**Export video…**) exports the project as it
is: the monitor shows exactly that, whatever the player's **Hide UI** (`H`) is set to.

### Skin & gameplay

The project keeps its own **skin** and how the gameplay looks. A new project takes the defaults in
**Settings → Playback** at that moment; after that the project's values are its own, so changing
the settings never changes a project that is open or one you made before. With nothing selected,
the first section of the inspector's **Project** panel is **Skin & gameplay**:

- **Skin** is the same choice as the **Skin** menu of the top bar; each change is a step you can undo.
- **Cursor size** and **Follow circle size** (the cursor also scales with the beatmap's circle size).
- **Show 300s**, which draws the 300 judgements osu! normally hides.
- **Skip intro**, which starts the gameplay where the skip button would go.
- **Ignore beatmap skin**, **Ignore beatmap colours** and **Ignore beatmap hitsounds**, which use the
  skin's images, the skin's colours and the skin's hit sounds instead of the beatmap's own.

Hover a row for what it does. Each change is one step of the history (the cursor size when you let
go of the slider). The **↺** button at the right of the heading sets the whole section back to the
current defaults in **Settings → Playback**; it is greyed out when they already match. How dark the
background is belongs to the **Background** clip, whose **Dim** you set in the inspector. A layout
preset that has a skin part applies it to the project.

## The monitor

Click an element on the picture to select it (click again on the same spot to go a layer deeper,
or right-click to list everything under the pointer). Then:

- Drag it to move it: this changes its **Position**. It snaps to the frame, the safe areas and the
  other elements; hold Alt to place it freely. When the position has keyframes, the drag sets the one
  at the playhead (a new one if there is none).
- An element has one handle, at the bottom-right corner of its box. Drag it to change the **Size** of
  the box. The skin's own elements and the elements that keep their shape (the score, the combo and
  the like) keep their proportions; the others stretch. A size is not a scale and has no keyframes.
  Alt turns snapping off here too.
- The play, a card, the background and a failure effect have a handle at each corner instead: drag one
  to **scale** the picture about the corner across.
- With several clips selected, drag inside the shared box to move them together, or a corner of it to
  scale them about its centre.
- With the monitor in focus (click it), the arrow keys move the selection by 1 px, with Shift by 10.
  Esc takes a drag back.

Each drag is one step of the history, named after what it changed ("Position of Score", "Size of
Score").

To look closely at the picture, choose a zoom in the menu above the monitor, or hold Ctrl and turn
the wheel. Space and drag, or the middle button, pans. Shift+Z goes back to Fit. A zoomed picture is
drawn at a lower resolution while the video plays; paused, it is the exported picture.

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

Select a clip, on the timeline or on the monitor, and the inspector chooses **its** Style and the
style's options (see [The inspector](#the-inspector)). Nothing is shared with
other clips: splitting a clip copies its style, options and transform, and the two halves can then
look different. A clip shows where it lies on the timeline; to hide it, disable it (Shift+E) or
turn its track's eye off. [Style packs](/guide/style-packs) explains how to get more.

The same goes for the cards: the intro cards (the player and the beatmap) and the results card each
have **their own** style and options. Select a card clip and the inspector chooses its Style, as for an
element; select several cards of one kind (Ctrl+click) to change them together. Splitting a card
copies its style and options, so the two halves can then look different, and a second results card
can be in another style than the first. The failure effect is chosen on its own clip.

A card you add from the **Media** tab (the **Project** items) takes the look of the first card of
its kind on the timeline, or, when the timeline has none, the first look the project's layout
preset has for that kind of card. So a style you chose for the player card carries over to one you add later.

The default intro cards are in the **Arc** style, a banner over a panel, in the colours and the
type of the project's theme. The player card shows the player's cover, badges, plays per month and
a few facts (each can be switched off in the style's options) and, without the osu! API or for
Auto, a title bar with what is being played. The beatmap card shows the CS, AR, OD and HP bars (a
white tick marks the value before the replay's mods), the difficulty over time and a row of facts.
Whatever data is missing is left out and the card closes up around the rest. The results card has
the same four looks (Arc, Block, Hairline and Arcade), and the project's theme sets its colours.

A leaderboard's **Data** section sets how it ranks (Score or PP) and which scores it lists: all of
them (Global), the ones with the replay's mods (Same as replay) or the combinations you pick
(Custom).

## Layout presets

A **layout preset** saves a whole look: the element and sound tracks with every clip's style, options,
place and keyframes, with the cards and the colours (the tracks part is called **Elements &
tracks**). The **Layouts** tab lists the built-in ones and your own, and applies one in a single step.

- **Save current as layout preset…** asks only for a name. Everything on the timeline goes in:
  every element and sound track and every clip, as it is. To leave a track out, delete it or turn
  its eye off first (a track saved with its eye off is off when the preset is applied). A link
  between two clips is kept when both are saved. Files too big to pack are only referred to, and
  you are told so.
- If the name is one of your own layout presets (capitals and spaces do not count), the button reads
  **Replace** and saving overwrites that preset. A built-in preset's name does not count.
- **Choose parts…**, folded away until you open it, lets you leave out a whole part (the
  cards, the export settings…) when you save, apply or export.
- When the project differs from the layout preset it was made with, a **Modified** box lists what
  changed. **Save to layout preset** saves back to your preset in one click, with only the parts
  it already had; for a built-in preset it opens **Save as new…**. **Revert** applies the preset
  again.
- **Import layout preset…** reads an `.ordlayout` file. A preview of what it holds comes first.
- A layout preset keeps the **look of each card**, kind by kind in the order of the cards on the
  timeline (the earliest first; of two that start together, the lower track first). Saving takes
  them from the timeline, so what you see is what is saved. Applying a layout preset gives the first
  card of a kind the first look, the second card the second look and so on; cards past the last look
  take the last one, and a look with no card is not used. The background under each card is put
  back to what its new style starts with; the cards' times, cuts and places stay. Right after saving
  or applying, the **Modified** box is empty: it lists a card only once you change its look from
  what the preset would give it (for example "Results 2: Arc → Block").
- A layout preset's menu has **Apply…** (one question, then one step you can undo), **Rename…**,
  **Duplicate**, **Export…** (the author's name and one click, to share it as an `.ordlayout` file)
  and **Delete**.

A saved layout preset never changes unless you save over it.

### What applying does to a project you have already cut

Applying a layout preset changes how the clips look, not where they are, as Paste Attributes does in a
video editor.

- Tracks are matched by their id. On a track the project and the layout preset both have, your
  clips keep their times, cuts and transitions. Each element clip takes the style, options, anchor and
  box of the layout preset's clip of the same type: the one that covers its start, otherwise the one
  it overlaps most, otherwise the earliest. A clip with no clip of its type to take from (a text you
  put on a HUD track) is left as it is.
- The motion of a clip (Position, Scale, Rotation, Opacity, Crop) is taken from the layout preset,
  keyframes included. A property you set keyframes on yourself stays yours, and the message
  that appears after applying says how many clips kept theirs, and how many tracks were added or
  removed.
- Tracks only the layout preset has are added. Tracks only your project has are removed when they
  hold nothing but the game's and the application's own elements (the skin's HUD and the widgets);
  a track with any text, picture or video of yours stays, and so do the background, playfield, cards
  and your own sound tracks.
- Every Playfield clip, a cut of the play on a track of its own included, takes the layout preset's Playfield position in the same way.

A new project made from a layout preset takes everything as saved.

**Cutting the play before you save.** A clip you cut with Shift+Razor is saved as the pieces it
became, each placed by its offset from the start of the play. On another replay the cuts fall at
the same offsets, which are not that replay's cuts. Save before you cut the HUD, or delete the
pieces you do not want kept.

## The timeline

The timeline works like a video editor's. Each **track** draws one layer of the picture, from the
bottom up, and a **clip** is a piece of a track.

- **Background** holds the beatmap's picture, one clip under each scene. Select one to set its dim and
  blur.
- **Playfield** holds the play, and the failure effect after a failed one.
- The element clips (the game's HUD, the widgets) have a track each.
- **Cards** holds the intro cards and the results.
- **Overlays** holds your own text, pictures and videos.
- Sound tracks hold the game's sound and your own sounds.

Things to know about tracks:

- The eye on a video track, and on a group of tracks, switches it on or off in the monitor and in
  the exported video alike. Hide Playfield and the HUD and the background stay.
- A higher track is drawn in front of a lower one, in the monitor and in the export. To put a track in
  front, drag it up.

A clip that shows the replay has its own range of it:

- The inspector shows it as **Replay in**.
- Drag the clip's edges to show another part.
- Drag the right edge past the end to hold the last state.

<Shot name="studio-timeline" caption="The timeline with its tracks and clips" />

### Editing clips

The keys below are the Premiere set, the default. **Settings → Keyboard shortcuts** switches to the
DaVinci Resolve set (shown second where it differs) and lets you rebind any key; F1 lists them all.
The arrow keys, Home and End belong to the studio: they move the playhead, so a focused panel does
not scroll with them.

| Key or tool                                      | What it does                                                                               |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| Ctrl+K (Resolve: Ctrl+\\ or Ctrl+B)              | Split the selected clips at the playhead                                                   |
| Ctrl+Shift+K                                     | Cut every unlocked track at the playhead                                                   |
| V and C (Resolve: A and B)                       | The Selection tool and the **Razor** tool; with Shift, the razor cuts every unlocked track |
| Drag a clip's edge                               | Trim it                                                                                    |
| I and O                                          | Set the In and Out points of the export range at the playhead                              |
| Del                                              | Delete the selected clips, leaving a gap                                                   |
| Shift+Del                                        | Take the time of the selected clips out of every track, and close up                       |
| Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y                   | Undo and redo                                                                              |
| Shift+E (Resolve: D)                             | Enable or disable the selected clips                                                       |
| Ctrl+L                                           | Link the selected clips, or take them out of their links                                   |
| S (Resolve: N)                                   | Snapping on or off                                                                         |
| Left and Right arrow keys                        | One frame back or on (with Shift, 5 frames)                                                |
| Home and End                                     | Go to the start or the end of the video                                                    |
| Up and Down arrow keys                           | Go to the previous or next edit point: where a clip starts or ends                         |
| Ctrl+A                                           | Select every clip on the unlocked tracks                                                   |
| P                                                | Preview the whole video                                                                    |
| **Snap**, **Loop**, **Group**, **Zoom**, **Fit** | The tools along the top of the timeline                                                    |

To select several clips, drag a box from empty space on the lanes (Shift adds, Ctrl toggles) or
click them with Ctrl or Shift, which add a clip to the selection or take it out. Clicking a linked
clip selects the whole link (the video and its sound), and a box, Shift or Ctrl does the same; hold
Alt to select or act on one clip alone. A linked clip is moved, cut and deleted together with the
clips it is linked to. A locked track is never cut or moved.

Drag an intro or outro card's right edge to set its length. Drag an element's bar ends to choose
when it shows.

## Media

The **Media** tab lists the pictures, videos and sounds of your project.

- **Add file…** brings a file in. A long or unusual file is looked at first, and converted if it has
  to be.
- A row's **+** button, or dragging the row onto a track, puts it on the timeline at the playhead or
  where you drop it.
- Right-click a clip that plays a file and choose **Reveal in Media** to find its row in the list.
- You can also drag files from your desktop into the studio. Over the timeline a label says which
  track they will go on.
- A video with several sound tracks, for example a screen recording with the desktop sound and a
  microphone, comes with a clip for each sound track you chose, all linked to the picture.
- A video placed without its sound can get it later: right-click the video clip and choose **Add the
  video's sound**. It is greyed out when the video has its sound already or its file has no sound track.

Each file shows how the library keeps it: **Linked** means it points to the original and uses no disk
space, **Copied** is a private copy, and **Converted** was made from another format on import.
**Settings → Media** sets the defaults, including how long a picture lasts (5 seconds to start with).

A replay, beatmap or skin belongs in the library, not here: a card offers **Open in Library**.

## Memory

The studio and the player keep what they have decoded (video frames, the video decoders themselves, the sound of the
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

## Transitions

A transition blends one clip into the next, or fades a clip in or out. Open the **Transitions** tab
and drag **Cross Dissolve** or **Dip to Black** onto the timeline. While you drag, every unlocked
video track marks where one can go: the start of a clip, its end, or the cut between two clips that
touch.

Click the transition's block to change its type, length and alignment in the inspector; Del removes
it. A transition never changes the sound: fade a sound clip with its own fade handles.

## Mixer

The **Mixer** tab has a strip for each sound track: a fader, **M** (mute) and **S** (solo, for the
preview only), a level meter and a box to type the level. The game's sound has three more faders for
the music, the hitsounds and the effects; they are levels of the track and apply to every game sound clip
on it. Moving a game sound clip to another sound track gives it that track's levels, since the levels belong to the track. The **Master** strip at the right is the whole video, with
**Normalize loudness** to set the final level: with it on, the master volume is not applied. The
final mix is brought to the target when the video is exported. The measure is of the whole video;
an In to Out export is measured on its own. Hover the **Loudness** title in the mixer for the same
note.

Every clip has its own fades: drag the square handles at the top corners of a clip. A picture fades
its opacity and a sound its volume.

The **Listen** volume under the monitor changes only what you hear, never the video.

## In and Out

The In and Out controls under the monitor mark a part of the video. **Loop** plays that part over and
over, and the [export dialog](/guide/export) can write only that part.

## Projects and saving

The studio saves your work as a project with several versions of each play. The library's Projects
tab lists them (see [Library](/guide/library#projects)). Opening a replay again opens the version
edited last. The project menu in the top bar offers
**Export project…**, which writes a `.ordproject` file you can open on another computer.
