# Time line

The time line is at the bottom of the [studio](/guide/studio). It works like the time line of a video
editor. Each **track** draws one layer of the picture, and a **clip** is a piece of a track. This page
is about cutting, moving and trimming clips.

## Tracks and clips

From the bottom up:

- **Background** holds the beatmap's picture, one clip under each scene. Select one to set its dim,
  its blur and **Follow cursor** (0 to 10 %): the picture is enlarged a little and drifts to the side
  the cursor is on while the play shows. A picture that moves makes the exported file larger.
- **Playfield** holds the play, and the failure effect after a failed one.
- Every element of the game's HUD (the score, the combo and so on) and every widget has a track of its
  own.
- **Cards** holds the intro cards and the results.
- **Overlays** holds your own text, pictures and videos.
- Sound tracks hold the game's sound and your own sounds.

A higher track is drawn in front of a lower one, in the monitor and in the export. To put a track in
front, drag it up.

A clip that shows the replay has its own range of it. The inspector shows it as **Replay in**. Drag
the clip's edges to show another part, or drag the right edge past the end to hold the last state.

## Select clips

- Click a clip to select it. The inspector then shows it.
- To select several, drag a box from empty space on the lanes (Shift adds, Ctrl toggles), or click
  clips with Ctrl or Shift.
- A linked clip is selected with the clips it is linked to: click a video and its sound is selected
  too. A box, Shift or Ctrl does the same.
- Hold Alt to select or act on one clip alone, out of its link.
- Ctrl+A selects every clip on the unlocked tracks.

A locked track is never cut or moved. Right-click a track's head to lock it.

## Cut and trim

| What                       | How                                                                                                                              |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Split at the playhead      | Select the clips and press Ctrl+K, or choose **Split** (right-click: **Split at the playhead**)                                  |
| Split every unlocked track | Ctrl+Shift+K                                                                                                                     |
| Razor tool                 | Press `C` or choose **Razor**, then click a clip to split it there. Shift cuts every unlocked track. `V` or **Select** goes back |
| Trim                       | Drag the edge of a clip                                                                                                          |
| Delete, leaving a gap      | Select and press Del                                                                                                             |
| Ripple delete              | Shift+Del: take the time of the selected clips out of every track and close up                                                   |
| Undo and redo              | Ctrl+Z, and Ctrl+Shift+Z or Ctrl+Y                                                                                               |

The keys are the Premiere set, which is the default. **Settings → Keyboard shortcuts** switches to the
DaVinci Resolve set and lets you rebind any key; F1 lists them all. Splitting a clip copies its style,
options and transform, so the two halves can then look different.

To trim several clips together, select them and drag an edge of one: the same edge of every selected clip
moves by the same length, and the drag stops where the first of them can go no further.

<Shot name="timeline-razor" caption="The Razor tool is on: click a clip to cut it" />

<Shot name="timeline-clip-menu" caption="The right-click menu of a clip" />

A split or a delete on a linked clip applies to the whole link. Hold Alt, or choose **Split this
side only** from the right-click menu, to cut one side of a link alone.

Drag an intro or outro card's right edge to set its length. Drag an element's bar ends to choose when it
shows.

### Start or end the video at the playhead

Two buttons after **Split** cut the whole video in one step. Ctrl+Z takes it back.

- **End here** ends the video at the playhead. The results card moves there and keeps its length, and
  every unlocked track ends with the video. When the card has something in **Behind the card** (see
  [the studio](/guide/studio#behind-the-card)), the play goes on under it until the card ends; when it has
  none, the play stops where the card starts. Without a results card the video ends at the playhead
  itself. Move the playhead and press it again to end the video earlier or later. When you end it
  later, the play, its HUD, sound and background, and the clips that start together with the play grow
  back to the end. Other texts, pictures, videos and sounds keep the length they were cut to, and a
  clip that was removed does not come back.
- **Start here** starts the play at the playhead. The time before it is taken out of every unlocked
  track. The cards that start with the play or before it stay as they are; a card later in the play is
  cut like any other clip.

Right-click the time ruler for the same two commands at the time under the pointer: **Start video
here** and **End video here**. A button that can do nothing now is greyed out, and says why when you point at it. Locked
tracks are left alone; a message names those that run past the new end. Neither command has a key at first:
choose one in **Settings → Keyboard shortcuts**.

### Snapping

Clips and the playhead snap to the edges of other clips, to the playhead and to the marks. Choose
**Snap**, or press `S`, to turn it off and on.

## Link and group

- **Link** (Ctrl+L) ties the selected clips together, for example a video and its sound. A linked clip
  moves, cuts and is deleted with the clips it is linked to. The same button takes clips out of
  their links.
- **Group** puts the selected tracks in a folder row that you can collapse. **Ungroup** takes them out.
  Right-click a group to rename, collapse or delete it.
- A video placed without its sound can get it later: right-click the video clip and choose **Add the
  video's sound**. The item is greyed out when the video already has its sound, or when the file has
  no sound track.

## Hide a track

The eye at a track's head switches the track on or off in the monitor and in the exported video.
Hide Playfield and the HUD and the background stay. The same eye on a group switches all its tracks.
The eye is also in the right-click menu of a track (**Hide the track** and **Show the track**).
To switch off one clip only, select it and press Shift+E.

## Speed and duration

Right-click a clip that plays a video or a sound file and choose **Speed/Duration…** (or press Ctrl+R). Two numbers
are shown: **Speed** in percent and **Duration**. By default they are chained: change one and the
other follows. Click the chain to unlink them; then a new speed keeps the clip's length and shows
more or less of its file. For sound, **Maintain audio pitch** keeps the pitch the same at another
speed. Nothing changes until you choose **OK**.

The speed of the replay is set by the play's mods, not here.

<Shot name="timeline-speed" caption="The Speed/Duration dialog of a video clip" />

## Transitions

A transition blends one clip into the next, or fades a clip in or out. Open the **Transitions** tab
and drag **Cross Dissolve** or **Dip to Black** onto the time line. While you drag, every unlocked
video track marks where one can go: the start of a clip, its end, or the cut between two clips that
touch.

<Shot name="timeline-transitions" caption="The Transitions tab, and a transition on the time line" />

Click the transition's block to change its type, length and alignment in the inspector. Del removes
it. A transition never changes the sound: fade a sound clip with its own fade handles, the square
handles at the top corners of a clip.

### The play fades with the cards

A new project puts Cross Dissolve transitions on the play too: the playfield and the HUD clips
that start with the play fade in after the card before it fades out, and the ones that end with the
play fade out before the results card fades in. Each is as long as the card's own transition (a
card's Dip to Black becomes a Cross Dissolve here: a dip would darken every track under it again and
again). The play's sound fades in over the same time. A card with no transition, a card that is switched off, and the end of a play
that failed get no fade. These are ordinary transitions: change or delete them like any other. Change
the card's transition afterwards and the play's stay as they are; change them as well when they should
match. Applying a [layout preset](/guide/layout-presets) leaves them alone too: only the tracks it
adds get these fades, by the transitions the cards have then. The results card's music, when it
carries on from the play, does not fade in.

A new project's intro card fades out, and its results card fades in, with a 0.5 s Cross Dissolve, so
the play's start and end fade over 0.5 s too.

## Move around

| Key                                | What it does                                                        |
| ---------------------------------- | ------------------------------------------------------------------- |
| Left and Right arrow keys          | One frame back or on (with Shift, 5 frames)                         |
| Home and End                       | Go to the start or the end of the video                             |
| Up and Down arrow keys             | Go to the previous or next edit point                               |
| P                                  | Preview the whole video                                             |
| **Zoom in**, **Zoom out**, **Fit** | The tools along the top: zoom the time line, or fit the whole video |

## In and Out

`I` and `O` (or the **Mark In** and **Mark Out** buttons under the monitor) mark a part of the video at the playhead. **Loop**
plays that part over and over, and the [export dialog](/guide/export#writing-only-a-part) can write
only that part.

## Sound

The [Mixer](/guide/studio#mixer) tab next to the time line has a fader for each sound track. How to
bring in sound is in [Media](/guide/media).
