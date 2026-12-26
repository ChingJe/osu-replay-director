# Export

You can export a video, a thumbnail and the text of a YouTube title and description. Nothing is
uploaded: the app writes files on your computer.

## Export a video

1. Open the play on the [playback screen](/guide/playback) or in the [studio](/guide/studio).
2. Choose the film icon in the top bar (its tooltip reads **Export video…**), or press Ctrl+E.
3. Check the settings in the **Export video** dialog, then choose **Export**.

<Shot name="export-dialog" caption="The Export video dialog" />

The dialog starts from **Settings → Video export**, so you set the usual choices once.

- A value you change here applies to this job, and choosing **Export** also saves it as the new
  default in **Settings → Video export**. Closing the dialog without exporting saves nothing.
- What is saved: **Encoder** (with its codec and ffmpeg options), **Size**, **Frame rate**,
  **Quality**, **Blend**, **YouTube files**, **Folder** and **File name**. **Range** applies to that
  job only.

| Setting                 | What it does                                                                                                                      |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| **Encoder**             | **Built-in** is usually the fastest. **ffmpeg** offers more codecs and options.                                                   |
| **Codec**               | For the built-in encoder: H.264 plays everywhere, AV1 is smaller but slower.                                                      |
| **Size**                | 1280 × 720, 1920 × 1080, 2560 × 1440 or 3840 × 2160, or the same upright in a vertical project.                                   |
| **Frame rate**          | 30, 60, 120 or 240 fps.                                                                                                           |
| **Quality**             | Draft, Balanced, High or Archive: the bitrate, from small to very large.                                                          |
| **Blend** (motion blur) | Averages several frames into each frame. **Frames blended** sets how many, 2 to 16; rendering takes about that many times longer. |
| **Shutter**             | With Blend: the part of each frame's time it covers, 10 % to 100 %. Smaller looks sharper, same cost.                             |
| **Range**               | **Whole video**, or **In to Out** for the part marked in the studio.                                                              |
| **YouTube files**       | Saves the thumbnail and a text beside the video. See [below](#thumbnail-and-text-beside-the-video).                               |
| **Folder**              | Where the video is written. The default is a folder named `osu-replay-director` in your Videos folder.                            |
| **File name**           | A template; click a token such as `{player}` or `{title}` to insert it.                                                           |

A **?** beside a label (Encoder, Range) explains it in short: point at it, or click it to
keep it open.

### Writing only a part

Set the **In** and **Out** marks in the studio with `I` and `O`, then choose **In to Out** for
**Range**. The video starts on the first frame at or after In. A part can start or end in the middle
of a clip, so its first and last frames are hard cuts. The video is exactly what the timeline shows,
so to fade at the ends, put a **Dip to Black** transition or a fade on the clips in the studio.

The dialog also shows:

- the loudness the project's master bus sets (a link opens the Mixer to change it),
- a preview of the file name,
- the video's length, and about how large the file will be (the **?** beside it lists what makes
  it smaller),
- an estimate of the render time,
- for a vertical video longer than 3 minutes, that YouTube will not treat it as a Short,
- for a vertical video at 120 or 240 fps, that Reels and Threads take 60 fps at most.

The last two are only notices: you can export the video all the same.

### Thumbnail and text beside the video

Turn on **YouTube files** (it is off to start with) to get everything an upload needs in one go. When
the video is done, two more files are beside it, with the video's name: the
[thumbnail](#thumbnail) as a 1280 × 720 PNG, and a text file with the
[YouTube title](#youtube-title-and-description) on its first line, an empty line, and the
description. If one of the three names is taken, all three get the same number, such as `(2)`.

The thumbnail and the text are the ones the project has when you choose **Export**; editing the
project afterwards does not change them. They are made before the video joins the queue; closing the
dialog meanwhile stops the export. A cancelled or failed export leaves none of the files. When the
thumbnail's data or one of its pictures cannot be read, the dialog says so and **Try again** reads it once more; when the
thumbnail cannot be drawn, the text is saved without it and the queue says so. The video is not
affected. The command line writes the video only.

### Hardware or software encoding

The built-in encoder uses your graphics card's video encoder when there is one: it is the fastest
way. **Settings → Video export → Hardware acceleration** has two choices:

- **Auto** (the default) lets the encoder use the graphics card. If its driver stops answering (the
  export would otherwise sit at **Rendering 0 / N**), the app waits 10 seconds, then starts the export
  over from the first frame with software encoding and says so in the queue.
- **Software only** always encodes on the processor, which is slower but does not depend on the
  graphics driver. It is kept with the codec when you change the codec, and the export dialog does not
  change it.

If the software encoder stops as well, the export fails and suggests choosing FFmpeg.

### ffmpeg (optional)

The built-in encoder needs nothing else. If you have [FFmpeg](https://ffmpeg.org/) on your computer,
**Settings → Video export → FFmpeg** lets you choose it and tests which hardware encoders work.
That row and **Test encoders** appear only when **Encoder** there is set to **FFmpeg**. Then
the **ffmpeg** encoder offers the encoders it found and an audio bitrate.

The app looks for ffmpeg the first time it needs it, on the `PATH` and in the usual places of the package managers
(winget, scoop, Chocolatey, `C:\ffmpeg`, and `/usr/bin` on Linux), and keeps the answer. If it finds
none, the row says so and shows how to install it:

- **Windows:** run `winget install Gyan.FFmpeg` in a terminal (or `scoop install ffmpeg`, or
  `choco install ffmpeg`), or download a build from [ffmpeg.org](https://ffmpeg.org/download.html).
- **Linux:** install your distribution's ffmpeg package (`sudo apt install ffmpeg` on Debian and
  Ubuntu), or download a build from the same page.

Then choose **Search again** on the row: it looks once more, so you do not have to restart the app.
**Browse…** picks the file yourself when ffmpeg is somewhere else; the app then uses only that one, and
**Find automatically** goes back to searching.

With ffmpeg, each frame is drawn, read back from the graphics card and handed to ffmpeg, which
answers when it has taken it. **Settings → Performance → Frames in flight to ffmpeg** sets how many
frames may be on that way at once: 1, 2, 3, 4, 6, 8, 12 or 16, with 3 to start with. Each takes about 3 MB at 1080p (12 MB at
4K). Encoding is usually the slowest part, so more frames in flight rarely make an export faster;
fewer save a little memory, and more may help a fast hardware encoder that seems to wait for frames.
ffmpeg gets the same frames in the same order at any number.

**Settings → Performance → ffmpeg threads** sets how many threads ffmpeg encodes with: Automatic (the
default), 1, 2, 4, 6, 8, 12 or 16. Most of ffmpeg's own memory comes with its automatic thread count, so fewer threads
use less memory and encode slower (with x264 at 1080p60 on a 20-thread computer, 8 threads took about
half the memory and a little longer, 2 threads about 40% of the memory and twice as long).

### The export queue

**Export** puts the job in the queue. The queue button in the
top bar opens the **Exports** panel with each job's progress. A job can be cancelled, removed, moved
up or down, and the whole queue paused and resumed. A finished job has **Play**, which opens the
video in your system's player, and **Show in folder**. A hidden window draws the frames, so the app
stays usable while a video is made.

When an export fails, a message at the bottom of the window says which video and why; **Show** opens
the queue at that job. Its 8 seconds start when you are back in the app. The queue button has a red
**!** until you open the queue. With several jobs there is one message, and when the queue is done it
says how many videos were exported. Nothing is said when every video was exported.

Jobs queued, and job files saved, by version 0.2.2 or earlier cannot be read by this version. The
queue drops them when the app starts (it tells you how many unfinished jobs it dropped; the videos
already made stay where they are) and a job file of that version is refused with a message to make it
again: open the project and export it again.

Closing the app while a video is being made asks first. **Quit anyway** stops that video and deletes
the unfinished file, and the exports still waiting stay in the queue, which is paused when you open
the app again; **Cancel** keeps the app open and the export running.

#### While you do something else

Three switches in **Settings → Video export**, under **Queue**, are for long exports. All are on to
start with, and a change also applies to an export that is running.

- **Taskbar progress**: the app's button on the taskbar fills as the whole queue goes on. It is yellow
  while the queue is paused, and red after an export failed, until you come back to the app. Many Linux
  desktops cannot show it.
- **Flash when finished**: the taskbar button flashes when the queue is finished or an export failed,
  only while another window is in front, and without a sound.
- **Keep the computer awake**: the computer does not go to sleep while a video is being exported. The
  screen can still turn off. Pausing the queue lets the video being made finish; after that the
  computer can sleep.

To write the job's settings as a file for the command line, open the **⋯** menu at the top of the dialog and choose **Save job file…**.

## Export from the command line

The same export runs without opening the app's windows:

```text
osu-replay-director --export [options] <input>...
```

Each input is a `.osr` replay or a job file saved with **Save job file…**. A replay is exported with
the settings saved in the application (its skin, volumes and export settings, as the export dialog
would start from); its beatmap must be in the library. A replay without a saved project starts a
new project as the studio does, so with **Use the beatmap's video** on it gets the beatmap's video
too (the export waits while the video is brought into the library; when it cannot be used, the
export goes on without it and the output says why). A job file keeps its own settings. `--help`
lists the options: `--out`, `--name`, `--encoder`, `--codec`, `--ffmpeg-encoder`, `--resolution`,
`--fps`, `--quality`, `--motion-blur`, `--layout-preset` and `--json` (progress, results and warnings
as JSON lines; a warning is a line with `"type": "warning"`, such as a beatmap video left out). On Linux without a display,
run the command under `xvfb-run`. With `--layout-preset <file or name>`, every replay in a batch is
exported in that layout preset's look. A name can be one of your own layout presets or a built-in one
such as `Arc`; the capitalization may differ, and one of your own with the same name is used first.
A built-in layout preset sets the elements, cards and theme, so the skin and export settings are the ones
saved in the application (or those of the other options).

`--resolution` takes `1280x720`, `1920x1080`, `2560x1440` and `3840x2160`, and the same upright: `720x1280`,
`1080x1920`, `1440x2560` and `2160x3840`. The project decides whether its video is horizontal or vertical: a
size of the other shape is turned, and the output says which size is exported.

## Thumbnail

The **Thumbnail** workspace of the studio (the switch at its top) designs a thumbnail picture.

<Shot name="export-thumbnail" caption="The thumbnail workspace" />

1. Pick a look under **Style**. A style is a [style pack](/guide/style-packs) of a thumbnail: it
   draws the picture under everything else. Arc, Block, Hairline, Arcade, Riso, Visor and Facet, the seven looks of the
   [layout presets](/guide/layout-presets) of the same names, come with the application; the **+** next to **Style** imports
   another one. The style is the bottom row of
   the layers, locked: it can be hidden but not moved. Select it (or click the canvas where no
   layer of yours is) to change its options in **Properties**, under the **Theme** section: the
   thumbnail's own theme (see [the studio's inspector](/guide/studio)), of which **Accent** above the
   canvas is the same accent. Rows of the theme the style does not draw from are greyed out.
2. **Add** a text, an image, a rectangle, a badge or the mods. These layers are yours: they stay when
   you change the style. **Choose…** in the **Properties** of an image lists the pictures of this
   project, such as a frame kept with [Save frame](/guide/studio#the-monitor), and opens a file from
   your disk with **File on disk…**.
3. Drag layers on the canvas to move and resize them; double-click a text to edit it in place.
   Text can contain tokens like `{pp}`, which stay live and fill in from the data. A piece of text
   wrapped in `{?` and `?}` is written only when every token inside it has a value (see
   [YouTube title and description](#youtube-title-and-description)).
4. The tabs at the right are **Properties** (the selected layer, or the style's options), **Data**
   (the numbers of this project's replay; a value typed there is used by the style and by your
   texts alike) and **YouTube**.
5. A badge whose data takes it out of the picture (an `FC` badge on a play that is not a full
   combo, say) is not drawn in the PNG. In the editor it shows a dashed frame, **Properties** says
   "not drawn", and its row in the layers is muted and marked. The **Export preview** switch hides
   what only the editor shows (those frames, the selection and the guides), so you see the picture
   as it will be exported.
6. Choose an **Export size**, then **Export PNG**. The picture is drawn again at that size, not
   scaled up.

The seven styles draw from the thumbnail's theme: its text, muted and surface colours and its three
fonts (display for the title and the name, body for the small labels, numbers for the big figures),
besides the accent that **Accent** above the canvas picks. Riso writes the name in the body font.
Hairline and Visor also write the accented words of the caption (see below) in the display font.
Only Hairline and Visor use the muted colour. A new thumbnail starts in the Arc theme, which is what the
Arc look has always been drawn with, and it does not follow the accent of the export settings. Picking
another of the seven styles brings that look's theme along as long as you have not changed the theme;
once you have, the theme stays as you made it. A thumbnail made in an earlier version is drawn exactly
as it was: when it is opened, the colours and fonts its look used to draw with are written into its
theme once, and nothing about the picture changes.

The seven styles write how the play went in the top left corner (`FC`, the misses as
`3x`, and the slider breaks as `2xSB`; a miss count and a slider break count typed in the **Data**
tab change it too) and a sentence at the foot, the `{caption}`. The caption starts as the place on
the leaderboard, the mods and the result (`#2 {FL} FC`); type your own in **Data**. Words inside
`{…}` are drawn in the accent colour, and the braces themselves are not drawn. A brace without a
partner stays as you typed it, and an empty caption is not drawn.

The mods row of the seven styles is **Mods size** high (40 to 96 px) in the style's **Properties**:
a new thumbnail starts at 72, **Reset options** and another style give 52, which is what the
thumbnails drew before the option existed, so a thumbnail made earlier is drawn as it was. A row
wider than its room is drawn smaller as a whole, so that it fits. **Mod icons**, after **Accent**
above the canvas, draws each mod of the thumbnail with the icon of a skin of your library instead of
a text badge, in the style's mods row and in every **Mods** layer (the icon is as high as the row or
layer and as wide as its picture; **Filled** and **Outline** then only affect the mods the skin has
no icon for). It is the thumbnail's own choice, and a clip of the video never follows it. A mod the
skin has no icon for, `NM` and a mod typed with its rate (`DT(1.3x)`) keep their text badge. The
exported PNG has the icons too.

While no layer of yours is selected, the **?** at the top of the style's Properties lists the
shortcuts:

- Drag to move a layer, the handles to resize it (hold Alt for no snapping).
- Double-click a text to edit it in place.
- Right-click a layer to reset it, change its order, hide it or duplicate it.
- Ctrl+Z undoes, Ctrl+Y redoes, Ctrl+D duplicates and Del deletes the layer.

Chinese, Japanese and Korean text is drawn in the system's fonts, which differ between computers.

**Save as thumbnail style** keeps the design (the style with its options and your layers, text templates
included) in a layout preset, so another replay gets the same look with its own data. Values you
typed in the **Data** tab belong to this video and are not saved with the style. An imported
style goes into the layout preset with it.

## YouTube title and description

The **YouTube** tab writes the video's title and description from templates. Tokens in braces, such as
`{player}`, `{title}`, `{acc}` and `{pp}`, are filled in with the same data as the thumbnail; click a
token to insert it where the caret was in the field you typed in last.

A piece of text that depends on a value that may not be known can be wrapped in `{?` and `?}`: it is
written only when every token inside it has a value. This works in every text the application
generates (the thumbnail's texts, the texts of the video and the YouTube fields) except the file
name. The default title writes `{? {pp}pp?}`, so a
play with no pp (a failed play, or a calculator that is not available) has no stray `pp` in its
title. `{status}` says `FC`, the misses (`2 MISSES`), or `FAILED`.

The counters show YouTube's limits: 100 characters in a title and 5,000 in a description. YouTube
does not accept `<` or `>` in either. Use **Copy title** and **Copy description**, then paste them
into YouTube Studio. The templates are kept with each video, carried to the next one, and saved with
the thumbnail style in a layout preset. The default description ends with a line linking to the
project; delete it from the template if you would rather not have it. Templates you already have
keep what they say, except one that was still an earlier version's default word for word, which
became today's default when the project was upgraded (a text you edited stays as you wrote it).
