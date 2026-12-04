# Player

The player opens when you play a beatmap with Auto or play a replay. It shows the play the way the
video will be able to show it, and it controls the playback. Press Esc to go back to the library.

<Shot name="player-overview" caption="The player during a replay" />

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

`H` changes only what the player shows. A video you export from the studio is the project as the
studio shows it, whatever the player hides, and the studio does not use `H`.

Click or drag on the timeline to go anywhere. Its shading shows how dense the objects are, and
breaks are marked. F1 lists all the keys of the current screen, and the keys that take a single key
can be changed in **Settings → Keyboard shortcuts**.

## Preview speed

The preview can be watched from 0.25× to 2× slower or faster. This changes only what you watch. It
is not a mod, it does not change the replay, and the music keeps its pitch. The speed of a video is
set by the play's mods, not by this.

## Volume

The volume button in the player opens three sliders: **Master** for everything, **Music** for the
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

The player's top bar chooses the skin the play is drawn with; the choice is remembered, and the
default skin is set in **Settings → Playback**. **Show 300s** in the same category draws the 300
judgements too, which osu! normally hides. Those settings are the defaults for the player and for new
projects: a studio project takes them when it is made and from then on keeps its own, which you
change on each playfield clip in the studio (see [the studio](/guide/studio#skin-gameplay)).

Some beatmaps bring skin elements of their own, which are drawn over the chosen skin. When the
beatmap has any, **Using beatmap skin** (an exclamation mark icon) appears left of the **Skin** menu
(on a narrow window only the icon stays; hover over it for the words), and the menu ends with an
**Ignore beatmap skin** checkbox. Tick it to draw only the chosen skin; it changes the same setting as
**Settings → Playback**. The studio has no Skin menu in its top bar: each playfield clip there has
its own skin.

For an Auto play, the top bar also changes the cursor style, and the play is worked out again at
once. Outside the studio the choice is remembered as the default (**Settings → Playback → Default
Auto cursor**, and the library's Auto tab for the mods), which new projects and the player start
with. Inside the studio the same menu and the **Auto options** panel change the Auto play of the
project you have open, as a step you can undo; the mods it shows are the project's too. A project
keeps its own mods and cursor, whatever the defaults become. With the Natural cursor, **Auto
options** opens its panel:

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
