# Timeline

The timeline is at the bottom of the [studio](/guide/studio). It works like the one in other video
editors: you cut, move and trim clips on tracks.

## Tracks and clips

A track that is higher on the timeline is drawn in front of the ones below it. Drag a track up to bring
it to the front.

| Track      | What is on it                                                                  |
| ---------- | ------------------------------------------------------------------------------ |
| Overlays   | Your own texts, pictures and videos                                            |
| Cards      | The intro cards and the results                                                |
| Elements   | A track for each element, such as the score or the combo                       |
| Playfield  | The play, and the failure effect after a failed one                            |
| Background | The picture of the beatmap. Select a clip to change how dark or blurred it is. |
| Sound      | The sound of the game, and your own music                                      |

The eye of a track hides it in the monitor and in the exported video. To hide a single clip, select it and
press <kbd>Shift+E</kbd>. A locked track cannot be cut or moved. You can lock one by right-clicking its
name.

## Select clips

Click a clip to select it. To select several, drag a box around them, or hold <kbd>Ctrl</kbd> and click
each of them. <kbd>Ctrl+A</kbd> selects every clip that is not on a locked track.

Some clips are linked, like a video and its sound, so clicking one selects both. If you only want one of
them, hold <kbd>Alt</kbd> while you click.

## Cut and trim

<ShotRow>
<Shot name="timeline-razor" caption="The Razor tool" />
<Shot name="timeline-clip-menu" caption="The menu of a clip" />
</ShotRow>

| To                               | Do this                                                                                                                                      |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Split a clip at the playhead     | Select it and press <kbd>Ctrl+K</kbd>                                                                                                        |
| Split all tracks at the playhead | <kbd>Ctrl+Shift+K</kbd>                                                                                                                      |
| Split a clip where you click     | Press <kbd>C</kbd> for the **Razor** and click the clip. <kbd>Shift</kbd>+click splits all tracks, and <kbd>V</kbd> goes back to **Select**. |
| Trim a clip                      | Drag one of its edges                                                                                                                        |
| Delete a clip and leave a gap    | <kbd>Del</kbd>                                                                                                                               |
| Delete a clip and close the gap  | <kbd>Shift+Del</kbd>. This takes the same time out of all tracks.                                                                            |
| Undo or redo                     | <kbd>Ctrl+Z</kbd> or <kbd>Ctrl+Shift+Z</kbd>                                                                                                 |

These are the keys of Premiere. In [Settings](/guide/settings#keyboard-shortcuts) you can switch to those of
DaVinci Resolve or choose your own. <kbd>F1</kbd> shows the list.

::: details Linked clips, several clips, and showing another part of the replay

- If you split or delete a linked clip, the clips it is linked to are split or deleted too. Hold
  <kbd>Alt</kbd>, or choose **Split this side only** in its menu, to cut only that one.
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

Clips and the playhead snap to the edges of other clips and to the In and Out marks. Press <kbd>S</kbd> to
turn that off or on.

## Link and group

| Button | What it does                                                                                                                               |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Link   | Links the selected clips, so that they are moved, cut and deleted together. Press it again to separate them. The key is <kbd>Ctrl+L</kbd>. |
| Group  | Puts the selected tracks in a folder that you can collapse. The eye of the group hides all of them. Right-click it for **Ungroup**.        |

If you added a video without its sound, right-click the clip and choose **Add the video's sound**.

## Speed and duration

<Shot name="timeline-speed" caption="The Speed/Duration dialog" side />

Right-click a video or a sound and choose **Speed/Duration…**, or press <kbd>Ctrl+R</kbd>. If you change the
speed, the duration changes with it. Click the chain between them to change the speed and keep the length of
the clip.

**Maintain audio pitch** keeps a sound from getting higher or lower.

The speed of the replay comes from its mods and cannot be changed here.

## Transitions

<Shot name="timeline-transitions" caption="The Transitions tab, and a transition on the timeline" />

Open the **Transitions** tab and drag **Cross Dissolve** or **Dip to Black** onto the start or the end of a
clip, or between two clips that touch. Click the transition to change its length in the inspector, or press
<kbd>Del</kbd> to remove it.

Transitions only change the picture. To fade a sound, drag the square handles at the top corners of its
clip.

### The play fades with the cards

In a new project, the intro cards and the results have a transition of half a second, and so do the play
and its elements next to them. If you change the transition of a card, change the ones of the play as well.

::: details Which clips do not fade

- A card without a transition has no fade next to it, and neither has the end of a failed play.
- If you apply a layout later, only the tracks it adds get these transitions.
- The music of the results card does not fade in when it goes on from the play.

:::

## Move around

| Key                                | What it does                                          |
| ---------------------------------- | ----------------------------------------------------- |
| <kbd>←</kbd> and <kbd>→</kbd>      | One frame back or forward, or 5 with <kbd>Shift</kbd> |
| <kbd>↑</kbd> and <kbd>↓</kbd>      | The previous or the next edge of a clip               |
| <kbd>Home</kbd> and <kbd>End</kbd> | The start or the end of the video                     |
| <kbd>P</kbd>                       | Plays the whole video                                 |

**Zoom in**, **Zoom out** and **Fit** are above the timeline.

## In and Out

Press <kbd>I</kbd> and <kbd>O</kbd> to mark a part of the video. **LEN** shows how long it is, and **Loop**
plays it again and again. When you export, you can choose to
[write only that part](/guide/export#writing-only-a-part). The **×** next to the buttons removes the marks.

## Sound

The volume of each sound track is in the [Mixer](/guide/studio#mixer). To add music of your own, see
[Media](/guide/media#add-a-file).
