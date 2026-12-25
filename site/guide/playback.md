# Playback

The playback screen opens when you play a beatmap with Auto or play a replay. It shows the play the way the
video will be able to show it, and it controls the playback. Press Esc to go back to the library.

<Shot name="playback-overview" caption="The playback screen during a replay" />

## Controls

| Key                       | What it does                                                                   |
| ------------------------- | ------------------------------------------------------------------------------ |
| Space                     | Play or pause                                                                  |
| Left and Right arrow keys | Go 1 second back or on (with Shift, 5 seconds); in the studio they step frames |
| `,` and `.`               | While paused, one frame back or on                                             |
| `1` to `6`                | Choose the preview speed                                                       |
| `H`                       | Hide or show the HUD (score, combo and other elements)                         |
| `N` and Shift+`N`         | Jump to the next or previous timeline marker                                   |
| `E`                       | Open or close the [studio](/guide/studio)                                      |
| F11                       | Fullscreen                                                                     |
| Esc                       | Back to the library                                                            |

`H` changes only what the playback screen shows. A video you export from the studio is the project as the
studio shows it, whatever the playback screen hides, and the studio does not use `H`.

Click or drag on the timeline to go anywhere. Its shading shows how dense the objects are, and
breaks are marked. F1 lists all the keys of the current screen, and the keys that take a single key
can be changed in **Settings → Keyboard shortcuts**.

## Preview speed

The preview can be watched from 0.25× to 2× slower or faster. This changes only what you watch. It
is not a mod, it does not change the replay, and the music keeps its pitch. The speed of a video is
set by the play's mods, not by this.

## Volume

The volume button on the playback screen opens three sliders: **Master** for everything, **Music** for the
song and **Effects** for the hitsounds. Alt with the arrow keys or the mouse wheel changes them on
every screen and shows small round meters in the bottom right corner. Ctrl+F4 mutes the Master
volume until the app closes.

These volumes are what you hear. They never change an exported video. In the studio the preview
plays at the Listen volume beside the In and Out controls instead.

## Timeline markers

Marks above the timeline show where the replay missed, broke a slider, or hit a 100 or a 50. Hover
one for details and click it to go there. Where the player failed, a flag marks the spot and the
rest of the timeline is greyed out. The chips above the timeline choose which kinds are shown.
Auto plays have no markers.

## Skin and cursor

The playback screen draws the project: each moment of the replay looks as the playfield clip that
plays it looks, with that clip's skin, cursor size and 300s, over the Background clip with its
dimming, blur, place, opacity and `Follow cursor`. With the Playfield track hidden you see the background and the HUD
alone, and an element on a track above the failure effect stays over it. The skin HUD elements, the
failure effect and the hit sounds each use the skin of their own clip. The hit sounds follow the
project's game sound as the export does: where a game sound clip is cut out, disabled or on a muted
track, the playback screen plays no hit sounds there (nor the slider and spinner loops, the combo
break or the failsound). The settings in **Settings → Playback** (the default skin, **Show 300s**
and the rest) are only what a new project starts with; a project keeps its own, which you change on
each playfield clip in the studio (see [the studio](/guide/studio#skin-gameplay)).

The playback screen does not draw everything that is in the video: it leaves out the cards (and what
**Behind the card** does), the storyboard, motion blur, the rotation and crop of the play, the crop
of elements, the card shown for a missing file and the cross-fade at the end of a failure effect,
and where two plays overlap it draws one. To see the picture as it is exported, open the
[studio](/guide/studio) and pause.

The **Skin** menu in the top bar shows the skin of the video's playfield clips (**Mixed** when they
differ). Choose one and every clip that has a skin and is not on a locked track takes it (the playfield
clips, failure effects, game sound clips and skin elements, and the mod icons and the thumbnail that
already use a skin; text badges stay), as one step you can undo in the studio (this screen has no undo key). The menu is greyed out while all of them are on locked
tracks. It is the same menu in the studio.

Some beatmaps bring skin elements of their own, which are drawn over the chosen skin. When the
beatmap has any, **Using beatmap skin** (an exclamation mark icon) appears left of the **Skin** menu
(on a narrow window only the icon stays; hover over it for the words), and the menu ends with an
**Ignore beatmap skin** checkbox (half ticked when the clips differ). Tick it to draw only the chosen
skin; it is written to the same clips as the skin that have it (the playfield clips and the skin elements).

For an Auto play, the top bar also changes the cursor style, and the play is worked out again at
once. The menu and the **Auto options** panel change the Auto play of the project you have open, as a
step you can undo in the studio; the default cursor in **Settings → Playback → Default Auto cursor**
is only what a new project starts with. The mods are the project's too: it took the library's Auto
tab when it was made and keeps its own after that, whatever the defaults become. In the studio, the
**Mods** button of the top bar opens the same picker as the library's Auto tab, with the video's
length before and after; **Apply** writes the mods to the project, loads the play again and fits the
timeline to it (what lies over the play stays on the same moment of the beatmap, the beatmap's
video follows the new speed unless you changed its speed), and one **Undo** brings it all back.
With the Natural cursor, **Auto options** opens its panel:

- **Cursor feel** sets every option at once: Conservative (the default), Like players, Smooth,
  Snappy or Loose.
- **Key style** is Hybrid, Single tap or Alternate. The **seed** picks one virtual player: the same
  seed always gives the same play, and **New** tries another.
- The sliders fine-tune the movement, and **Reset all** goes back to the defaults. Each slider marks
  where real players are and the default. Changing any option makes the preset show as **Custom**,
  with a reset back to it.
  - **Main options**: anticipation (how far the cursor heads for an object before it appears), jump
    arc, departure angle spread, wait activity and slider follow.
  - **Advanced**: the share of each kind of wait, the motion at rest, jump speeds and scatter,
    stream jitter and spacing, the lean off a slider and the limits of the anticipation.

The options change how the cursor travels between presses. The scatter options also move where it
presses, always within 0.85 of the circle's radius from its centre. They never change when it
presses, and every object stays a 300. A change works the play out again at once, off the main
thread, and is remembered: as a default outside the studio, as part of the project inside it.

## Next

The **Edit video** button at the bottom right opens the studio around the picture. The film icon in
the top bar (tooltip **Export video…**) exports the video as it is; see [Export](/guide/export).
