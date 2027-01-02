# Playback

When you play a replay or let Auto play a beatmap, it opens on the playback screen. You can watch it there,
change the skin and open the studio. **Library** at the top left goes back.

<Shot name="playback-overview" caption="The playback screen during a replay" />

## Controls

The buttons are below the picture.

| Button                      | What it does                                                                                 |
| --------------------------- | -------------------------------------------------------------------------------------------- |
| Triangle                    | Play or pause                                                                                |
| Round arrows next to it     | 5 seconds back or forward                                                                    |
| Small triangles with a line | One frame back or forward while paused                                                       |
| **Speed**                   | The [preview speed](#preview-speed)                                                          |
| Speaker                     | The [volume](#volume)                                                                        |
| **Edit video**              | Opens the [studio](/guide/studio)                                                            |
| **Hide UI**                 | Hides or shows the score, the combo and the other elements. They stay in the exported video. |
| Four corners                | Fullscreen                                                                                   |

Click the timeline to go to another place. The shading on it shows where the beatmap has the most objects.

## Preview speed

The **Speed** menu has speeds from 0.25× to 2×. The music keeps its pitch, and the exported video is not
affected.

## Volume

The volume button has sliders for **Master**, **Music** and **Effects**, which are the hit sounds.

This is only the volume you hear. The volume of the video is set in the [Mixer](/guide/studio#mixer) of the
studio.

osu! plays the music of some beatmaps a few milliseconds earlier or later to put it in time with the circles.
If osu! has set this for a beatmap on your computer, the player, the studio and the exported video play the
music the same way.

## Timeline markers

The marks above the timeline show where the replay has a miss, a slider break, a 100 or a 50. Click one to go
there, or use **Previous** and **Next**. The buttons to the left of those choose which marks are shown.

If the player failed, a flag shows where, and the rest of the timeline is grey.

## Skin and cursor

Choose a skin in the **Skin** menu in the top bar. It changes every clip of the project that has a skin, except
the ones on locked tracks. If your clips have different skins, the menu shows **Mixed**.

If the beatmap has its own skin, the menu ends with **Ignore beatmap skin**. It is ticked by default. If you remove the
tick, the skin of the beatmap is used and **Using beatmap skin** is shown next to the menu.

The cursor size and the other values of a project are changed [in the studio](/guide/skin). Those in
**Settings → Playback** are only for new projects.

### Auto

When Auto plays, the top bar has a menu for the way its cursor moves: **Natural**, **lazer** or **Dancer**. With
**Natural** you can open **Auto options** to change how it aims.

| Option      | What it does                                                                                             |
| ----------- | -------------------------------------------------------------------------------------------------------- |
| Cursor feel | Changes all the others together: **Conservative**, **Like players**, **Smooth**, **Snappy** or **Loose** |
| Key style   | **Hybrid**, **Single tap** or **Alternate**                                                              |
| Seed        | Each number is another way to play the beatmap. The same number always gives the same play.              |
| The sliders | Change the movement in detail. Each has a mark for what real players do.                                 |

Auto still hits every object with a 300. The mods can be changed in the studio, under **Mods** in the top bar.
The clips on the timeline are then moved to fit the new speed.

## What the playback screen leaves out

Cards, the storyboard and motion blur are not drawn here. To see the picture as it is exported, choose
**Edit video** and pause.

::: details Other differences, and missing hit sounds

- The rotation and crop of the play, and the crop of elements, are not shown.
- If two plays overlap, only one of them is drawn.
- What **Behind the card** does is not shown.
- If you cut out or mute the game sound in the studio, there are no hit sounds here either.

:::

## Shortcuts

| Key                                             | What it does                                                 |
| ----------------------------------------------- | ------------------------------------------------------------ |
| <kbd>Space</kbd>                                | Play or pause                                                |
| <kbd>←</kbd> and <kbd>→</kbd>                   | 1 second back or forward, or 5 seconds with <kbd>Shift</kbd> |
| <kbd>,</kbd> and <kbd>.</kbd>                   | One frame back or forward while paused                       |
| <kbd>1</kbd> to <kbd>6</kbd>                    | The preview speed                                            |
| <kbd>N</kbd> and <kbd>Shift+N</kbd>             | The next or the previous marker                              |
| <kbd>H</kbd>                                    | Hides or shows the score, the combo and the other elements   |
| <kbd>E</kbd>                                    | Opens the studio                                             |
| <kbd>F11</kbd>                                  | Fullscreen                                                   |
| <kbd>Alt</kbd> with the arrow keys or the wheel | The volume, as in osu!                                       |
| <kbd>Ctrl+F4</kbd>                              | Mutes the sound until you close the app                      |
| <kbd>Esc</kbd>                                  | Goes back to the library                                     |
| <kbd>F1</kbd>                                   | Shows the list of all keys                                   |

You can change most of them in [Settings](/guide/settings#keyboard-shortcuts).
