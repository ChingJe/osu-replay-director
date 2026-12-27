# Timeline

The timeline is at the bottom of the [studio](/guide/studio). It works like the one in other video
editors: you cut, move and trim clips on tracks.

## Tracks and clips

A track that is higher on the timeline is drawn in front of the ones below it. Drag a track up to bring
it to the front.

| Track      | What is on it                                                                          |
| ---------- | -------------------------------------------------------------------------------------- |
| Overlays   | Your own texts, pictures and videos                                                    |
| Cards      | The intro cards and the results                                                        |
| Elements   | A track for each element, such as the score or the combo                               |
| Playfield  | The play, and the failure effect after a failed one                                    |
| Background | The picture of the beatmap. You can [darken, blur or move it](/guide/skin#background). |
| Sound      | The sound of the game, and your own music                                              |

The eye of a track hides it in the monitor and in the exported video. To hide a single clip, right-click it and
choose **Disable**. The lock next to the eye keeps the clips of a track from being cut or moved.

## Select clips

Click a clip to select it. To select several, start on an empty part of a track and drag a box
around them. <kbd>Ctrl+A</kbd> selects every clip that is not on a locked track.

Some clips are linked, like a video and its sound, so clicking one selects both. If you only want one of
them, press **Link**, the chain above the timeline, to separate them.

## Cut and trim

<ShotRow>
<Shot name="timeline-razor" caption="The Razor tool" />
<Shot name="timeline-clip-menu" caption="The menu of a clip" />
</ShotRow>

| To                               | Do this                                                                                                     |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Split a clip at the playhead     | Select it and press **Split**, to the right of the scissors                                                 |
| Split all tracks at the playhead | Press <kbd>Ctrl+A</kbd> to select everything, then **Split**                                                |
| Split a clip where you click     | Choose the scissors (**Razor**) and click the clip. The arrow next to them (**Select**) is the normal tool. |
| Trim a clip                      | Drag one of its edges                                                                                       |
| Delete a clip and leave a gap    | <kbd>Del</kbd>                                                                                              |
| Delete a clip and close the gap  | Right-click it and choose **Ripple delete**. This takes the same time out of all tracks.                    |
| Undo or redo                     | <kbd>Ctrl+Z</kbd> or <kbd>Ctrl+Shift+Z</kbd>                                                                |

The tools are in the bar above the timeline. Point at one to see its name. If the window is too narrow for all of them,
the rest are in the **…** menu.

::: details Linked clips, several clips, and showing another part of the replay

- If you split or delete a linked clip, the clips it is linked to are split or deleted too. To split only that
  one, right-click it and choose **Split this side only**.
- To trim several clips by the same length, select them and drag the edge of one.
- A clip that shows the replay has **Replay in** in the inspector, which is the part of the replay it shows.
  If you drag its right edge past the end of the replay, it holds the last moment.

:::

### Start or end the video at the playhead

**Start here** and **End here** are next to **Split**. They change the whole video, and <kbd>Ctrl+Z</kbd>
takes that back.

| Button     | What it does                                                                                                      |
| ---------- | ----------------------------------------------------------------------------------------------------------------- |
| Start here | The play starts at the playhead. What was before it is cut out, but the intro cards stay.                         |
| End here   | The results card moves to the playhead, and the video ends with it. Without a results card, the video ends there. |

You can also right-click the time ruler and choose **Start video here** or **End video here**.

::: details What happens under the results, and ending the video later again

- If the results card uses **Dim** or **Blur** under
  [Behind the card](/guide/cards#behind-the-card), the play goes on under it. Otherwise the play stops where
  the card starts.
- If you press **End here** again further to the right, the play, its elements and its sound get longer
  again. Your own clips keep the length they were cut to, unless they start together with the play. Clips that were
  removed do not come back.
- Locked tracks are not changed. A message says which of them are longer than the video.
- You can give both buttons a key in [Settings](/guide/settings#keyboard-shortcuts).

:::

### Snapping

Clips and the playhead snap to the edges of other clips and to the In and Out marks. **Snap**, the
magnet above the timeline, turns that off and on.

## Link and group

| Button | What it does                                                                                                                        |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| Link   | Links the selected clips, so that they are moved, cut and deleted together. Press it again to separate them.                        |
| Group  | Puts the selected tracks in a folder that you can collapse. The eye of the group hides all of them. Right-click it for **Ungroup**. |

If you added a video without its sound, right-click the clip and choose **Add the video's sound**.

## Speed and duration

<Shot name="timeline-speed" caption="The Speed/Duration dialog" side />

Right-click a video or a sound and choose **Speed/Duration…**. If you change the
speed, the duration changes with it. Click the chain between them to change the speed and keep the length of
the clip.

**Maintain audio pitch** keeps a sound from getting higher or lower.

The speed of the replay comes from its mods and cannot be changed here.

## Transitions

<Shot name="timeline-transitions" caption="The Transitions tab" side />

Open the **Transitions** tab and drag **Cross Dissolve** or **Dip to Black** onto the start or the end of a
clip, or between two clips that touch. Click the transition to change its length in the inspector, or press
<kbd>Del</kbd> to remove it.

Transitions only change the picture. To fade a sound, drag the square handles at the top corners of its
clip.

### The play fades with the cards

<Shot name="timeline-transition-clip" caption="The half-second transition at the end of the Beatmap card" />

In a new project, the intro cards and the results have a transition of half a second, and so do the play
and its elements next to them. If you change the transition of a card, change the ones of the play as well.

::: details Which clips do not fade

- A card without a transition has no fade next to it, and neither has the end of a failed play.
- If you apply a layout later, only the tracks it adds get these transitions.
- The music of the results card does not fade in when it goes on from the play.

:::

## Move around

Click the time ruler or drag along it to go to another time. The two buttons next to the play button go one frame back
or forward, and the arrows next to **Markers** go to the previous or the next marker.

The small play button above the timeline plays the video from the start. **Zoom in**, **Zoom out** and **Fit** are in
the same bar.

## In and Out

To mark a part of the video, move the playhead to its start and press **In** below the monitor. Then move it to the
end and press **Out**. **LEN** shows how long it is, and **Loop** plays it again and again. When you export, you can choose to
[write only that part](/guide/export#writing-only-a-part). The **×** next to the buttons removes the marks.

## Sound

The volume of each sound track is in the [Mixer](/guide/studio#mixer). To add music of your own, see
[Media](/guide/media#add-a-file).

## Shortcuts

These are the keys of Premiere. In [Settings](/guide/settings#keyboard-shortcuts) you can switch to those of
DaVinci Resolve or choose your own.

| Key                                       | What it does                                          |
| ----------------------------------------- | ----------------------------------------------------- |
| <kbd>Ctrl+K</kbd>                         | Splits the selected clips at the playhead             |
| <kbd>Ctrl+Shift+K</kbd>                   | Splits all tracks at the playhead                     |
| <kbd>C</kbd> and <kbd>V</kbd>             | The **Razor** and **Select** tools                    |
| <kbd>Shift</kbd>+click with the **Razor** | Splits all tracks where you click                     |
| <kbd>Shift+Del</kbd>                      | Ripple delete                                         |
| <kbd>Shift+E</kbd>                        | Hides the selected clips or shows them again          |
| <kbd>Ctrl</kbd>+click                     | Adds a clip to the selection or takes it out          |
| <kbd>Alt</kbd>+click                      | Selects a clip without the ones it is linked to       |
| <kbd>I</kbd> and <kbd>O</kbd>             | Set the In and Out marks                              |
| <kbd>←</kbd> and <kbd>→</kbd>             | One frame back or forward, or 5 with <kbd>Shift</kbd> |
| <kbd>↑</kbd> and <kbd>↓</kbd>             | The previous or the next edge of a clip               |
| <kbd>Home</kbd> and <kbd>End</kbd>        | The start or the end of the video                     |
| <kbd>P</kbd>                              | Plays the whole video                                 |
| <kbd>S</kbd>                              | Turns **Snap** off or on                              |
| <kbd>Ctrl+L</kbd>                         | **Link**                                              |
| <kbd>Ctrl+R</kbd>                         | **Speed/Duration…**                                   |
| <kbd>F1</kbd>                             | Shows the list of all keys                            |
