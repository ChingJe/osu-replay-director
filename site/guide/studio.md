# Studio

The studio is where you edit the video of a replay. To open it, choose **Edit video** at the bottom
right of the playback screen. **Playback view** in the top bar goes back. The picture in the middle is
what you get when you export.

<Shot name="studio-overview" caption="The studio, with the tabs on the left, the inspector on the right and the timeline below" />

## The parts of the studio

| Part      | Where            | What you do there                                                                                                                                 |
| --------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tabs      | Left             | Apply a [layout](/guide/layout-presets), and add [elements](/guide/elements), [media](/guide/media) or [transitions](/guide/timeline#transitions) |
| Monitor   | Middle           | See the video, and move or resize what is in it                                                                                                   |
| Inspector | Right            | Change the settings of the clip you have selected                                                                                                 |
| Timeline  | Below            | Cut and move the [clips](/guide/timeline)                                                                                                         |
| Mixer     | A tab next to it | Set the [volume](#mixer) of the music, the hitsounds and the effects                                                                              |

**Video** and **Thumbnail** at the top switch between the video and its
[thumbnail](/guide/thumbnail). The film icon at the top right opens the [export dialog](/guide/export).
To put [another replay next to this one](/guide/compare-replays), choose **Compare with…** in the menu of
the project's name. In a wide window, a project with one replay also has it to the left of **Video**.

When nothing is selected, the inspector shows the **Project** panel. It has **Skip intro**, which
starts the gameplay where the skip button would go, and [Website data](#website-data). In a comparison
of two replays it also has **Replays**.

## The monitor

<Shot name="studio-select-element" caption="The strain graph is selected. The square at its bottom right corner resizes it" />

Click an element in the picture to select it, then drag it to where you want it. It snaps to the
other elements and to the edges of the frame.

To resize an element, drag the handle at its bottom right corner. The play, the cards, the
background and the failure effect have a handle at each corner, and dragging one of those scales the
whole picture.

| To                                      | Do this                                                                                                               |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Select something behind another element | Click the same spot again, or right-click for a list                                                                  |
| Move an element by an exact amount      | Change its **Position** in the inspector                                                                              |
| Move or scale several clips together    | Drag a box around their clips on the timeline. Then drag the frame around them on the monitor, or one of its corners. |

::: details Proportions, keyframes, and placing without snapping

- The score, the combo, the character and similar elements keep their proportions, and so do the elements of your
  skin. The others stretch.
- If the position has keyframes, dragging changes the one at the playhead or adds one there.
- To place an element without snapping, type its **Position** in the inspector, or hold <kbd>Alt</kbd>
  while you drag.

:::

### Zoom in on the picture

Choose a zoom in the menu above the monitor. To see another part of the picture, drag it with the
middle mouse button. **Fit** in the same menu shows the whole picture again.

While the video plays, the monitor draws it in 1080p at most and without motion blur. Pause to
see the frame as it is exported.

### Safe areas

<Shot name="studio-safe-areas" caption="The Safe areas menu over a vertical video, with YouTube Shorts chosen. The shaded parts of the picture are covered" />

Phones cut off the sides of a vertical video, and the app you watch it in puts its buttons over the
picture. To see which parts are covered, open **Safe areas** above the monitor and choose
**YouTube Shorts**, **TikTok**, **Reels** or **All platforms**. Elements you drag then snap to the
free part. The shading is only in the preview.

**Move to edges** moves everything above the gameplay up to the edge of the free part, and
everything below it down to the edge. Sizes and distances stay the same, and <kbd>Ctrl+Z</kbd> takes
it back.

::: details Other apps, and what Move to edges leaves alone

- The sizes were measured on a few phones, so yours may differ a little. If you need other numbers,
  choose **Custom** and type how much is covered on each side, in pixels of a 1080 × 1920 video.
- **Move to edges** leaves pictures, videos, the skip button of the skin and clips on locked tracks
  where they are.
- If there is not enough room, the elements stop at the gameplay, and if one of them already touches
  it, nothing on that side moves. A message says how many pixels are missing and names the elements
  that are still under a covered part.
- It moves things once. If you choose another platform later, press it again.
- In a horizontal video, **Safe areas** shows the title and action safe areas.

:::

### Save a frame

**Save frame** above the monitor saves the frame at the playhead as a PNG in the size of the
exported video. The picture goes into the **Media** tab of
the project, where **Show in library folder** in its menu shows the file in its folder. **Use in thumbnail** in the
message puts it on the [thumbnail](/guide/thumbnail).

If you change the project while the frame is being saved, it is not saved and you have to press the
button again.

## The inspector

The inspector shows the settings of the selected clip: its style and options, its links and fades,
and its **Transform**. To change a number, type a new one or drag it sideways.

| Transform | What it sets                                                                                                                | Keyframes |
| --------- | --------------------------------------------------------------------------------------------------------------------------- | --------- |
| Position  | Where the top left corner of the element is                                                                                 | Yes       |
| Size      | The width and height of its box                                                                                             | No        |
| Scale     | How large the picture is drawn, from the middle of its box                                                                  | Yes       |
| Rotation  | The angle in degrees                                                                                                        | Yes       |
| Opacity   | How transparent it is                                                                                                       | Yes       |
| Crop      | How much is cut off each side                                                                                               | Yes       |
| Anchor    | Whether it stays at the left, the centre or the right when the video is not 16:9. **Auto** decides by where the element is. | No        |

The diamond next to a row adds a keyframe at the playhead or removes the one that is there, and the
arrows go to the previous and the next keyframe. The reset button in the **Transform** heading puts
the clip back in its default place and removes its keyframes.

### Several clips at once

If you select several clips of the same type, the inspector shows their style and changes all of them
together. An option that differs between them is blank or reads **Mixed** until you set it. When the
clips are of different types there is no **Style**, but you can still change what they share, such as
the [theme](/guide/elements#change-the-colours-and-fonts) or the [skin](/guide/skin#choose-the-skin).

**Position**, **Size** and the other rows of **Transform** can only be changed for one clip at a time.
The reset button works for all of them.

## Website data

Avatars, ranks and leaderboards come from the osu! website, so they need the
[osu! API](/guide/getting-started#the-osu-api-optional). If a clip needs data
that is missing, the monitor shows **NO WEBSITE DATA** and the inspector says so under the name of the
clip. Next to it is **Set up…**, which opens the settings of the API, or **Retry** if the website did
not answer.

A leaderboard changes when somebody sets a new score. If your video should keep the scores it has
now, turn on **Keep as it is** in the **Project** panel. **Update now** gets the data again.

::: details When the website cannot be reached

- The video uses the last data the app got, and the monitor shows **WEBSITE DATA OF** with the date.
- If you do not want to use the API, click **NO WEBSITE DATA** and choose **Don’t show again**. You
  can turn the message back on in [Settings](/guide/settings#osu-api).
- Data that you keep is saved in the project, including the names and scores of other players. See
  [Privacy](/guide/privacy#website-data-kept-in-a-project) before you share the project file.

:::

## Mixer

The **Mixer** tab has a volume fader for each sound track. The track with the game sound also has
faders for **Music**, **Hitsounds** and **Effects**. If you have selected some of its clips, those
three faders change only the selected ones.

| Control            | What it does                                                                                               |
| ------------------ | ---------------------------------------------------------------------------------------------------------- |
| M                  | Mutes the track in the preview and in the video                                                            |
| S                  | Plays only this track. The video still has all of them.                                                    |
| Master             | The volume of the whole video                                                                              |
| Normalize loudness | Brings the video to a fixed loudness when you export it. The **Master** volume is not used while it is on. |

Double-click a fader to put it back to 0 dB. The **Listen** volume under the monitor changes only what
you hear in the studio.

::: details Clips with different levels, and exporting a part

- A fader reads _mixed_ when the clips have different levels. Dragging it gives them all the same
  level. Hold <kbd>Alt</kbd> to keep the differences.
- If you export only the part between In and Out, the loudness is measured for that part.
- To fade a sound or a picture, drag the square handles at the top corners of its clip.

:::

## Memory

The studio keeps video frames and sound in memory so that it does not have to decode them again when
you move around the timeline. **Media memory limit** in **Settings → Performance** sets how much it may
use, from 512 MB to 4 GB. The default is 1.5 GB.

If your computer runs out of memory, choose a lower limit. Going back to an earlier place in the video
then takes a little longer. With a higher limit, more of a long project stays ready. The limit is only
for media, so the app as a whole uses more than that.

## The timeline

<Shot name="studio-timeline" caption="The timeline with its tracks and clips" />

Tracks that are higher on the timeline are drawn on top of the ones below. The eye of a track hides it
in the monitor and in the exported video. To cut, trim and move clips, see
[Timeline](/guide/timeline).

## More about the studio

### Elements and styles

[Elements](/guide/elements) explains how to add something to the picture and change its style. Leaderboards have
[a page of their own](/guide/leaderboards).

### Skin & gameplay

To give a clip another skin, see [Skin and gameplay](/guide/skin#choose-the-skin).

### Mod icons

Clips can draw mods with [the icons of a skin](/guide/skin#mod-icons).

### Behind the card

A card can [dim or blur the picture under it](/guide/cards#behind-the-card).

### Layout presets

For the **Layouts** tab, see [Layout presets](/guide/layout-presets).

### Media

You can [add your own pictures, videos and music](/guide/media#add-a-file) to a video.

### In and Out

To mark a part of the video, see [Timeline](/guide/timeline#in-and-out).

### Projects and saving

Your work [is saved as a project](/guide/projects#saving), which can have several versions.

### Horizontal and vertical versions

The steps for making a vertical video are on [Make a vertical video](/guide/vertical-video).

### Two replays in one video

To put two players side by side, see [Compare two replays](/guide/compare-replays).

## Shortcuts

These keys save time if you edit a lot. All of them are listed in
[Settings](/guide/settings#keyboard-shortcuts).

| Key                                                        | What it does                                                                            |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| <kbd>E</kbd>                                               | Opens the studio, or goes back to the playback view                                     |
| <kbd>Ctrl+Shift+E</kbd>                                    | Saves a frame                                                                           |
| Arrow keys                                                 | Move the selection by 1 px, or by 10 px with <kbd>Shift</kbd>. Click the monitor first. |
| <kbd>Ctrl</kbd>+click                                      | Adds an element to the selection or takes it out                                        |
| <kbd>Esc</kbd> while dragging                              | Cancels the drag                                                                        |
| <kbd>Ctrl</kbd> and the wheel                              | Zooms the monitor                                                                       |
| <kbd>Space</kbd> and drag                                  | Moves the picture in the monitor                                                        |
| <kbd>Shift+Z</kbd>                                         | Goes back to **Fit**. With the DaVinci Resolve keys it is <kbd>Alt+Z</kbd>.             |
| <kbd>Shift</kbd> or <kbd>Alt</kbd> while dragging a number | Bigger or smaller steps                                                                 |
