# Settings

Choose the gear button in the library or on the playback screen to open the settings. The categories are on the
left; type in the search box (`/` jumps to it) to find a row in every category at once. A change
applies at once and is remembered: there is no Save button. **Close** (✕) or Esc goes back to where you were.

<Shot name="settings-window" caption="Settings, the Playback category" />

Rows marked with a **?** open the in-app manual. The tables list each row as the app shows it, what
it does and what it starts as.

## General

| Row                   | What it does                                                                                                                                                                                                                | Default |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| **Version**           | The version of the app and the system it runs on.                                                                                                                                                                           |         |
| **Library folder**    | Where imported beatmaps, skins and replays are kept. **Open folder** shows it.                                                                                                                                              |         |
| **Cache folder**      | Where the app keeps what it can make again: the osu! API cache and temporary export files.                                                                                                                                  |         |
| **Log files**         | Where errors, warnings and the steps of each export are written. Attach them to a bug report; they stay on this computer.                                                                                                   |         |
| **Check for updates** | Looks at the project's GitHub releases page when the app starts, at most once a day, and tells you about a newer version. Nothing is installed. **Check now** asks at once; a notice then offers **Open the release page**. | On      |

The **Settings file** row, which exports and imports the settings that go with you, is under
[Library](#library).

## osu! folders

| Row                  | What it does                                                                          |
| -------------------- | ------------------------------------------------------------------------------------- |
| **osu! stable**      | The osu! folder with `osu!.db`, `Songs`, `Skins` and `Replays`.                       |
| **osu! lazer**       | The data folder with `client.realm` and its files.                                    |
| **Read-only access** | The app only reads these folders. It never writes, moves or deletes anything in them. |

Both are found on their own; see [Getting started](/guide/getting-started#how-the-app-finds-osu).
**Detect automatically** looks again, **Rescan** reads the folder again, and **Don't read** leaves it
out. For stable, **Choose…** next to the Songs row picks a Songs folder kept elsewhere.

## Library

| Row                                | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Default               |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| **Library location**               | Moves the library. The files are moved for you; if anything fails they stay where they were. Not possible while videos are exported or waiting in the queue, or files are being imported. If the folder is not there when the app starts (its drive is not connected, say), the default library opens and the library screen says so; connect the drive and choose **Try again** there, or **Reset to default** here to stay with the default library. **Reset to default** moves the library back also when other files are in the default folder, which stay as they are. A library inside an osu! folder opens with a notice that offers to move it out; one that would write among osu!'s own files is not opened. | The platform's folder |
| **Use an existing library folder** | Points the app at a library made on another computer or kept from before. Nothing is copied, moved or deleted.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |                       |
| **Import beatmap videos**          | Keeps the videos of the beatmaps in the `.osz` files you import. They can be large. When an import has videos you are asked each time; **Ask on import again** brings the question back after "Don't ask again".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Off                   |
| **Ask before deleting**            | Asks before projects and imported beatmaps and replays are deleted. They go to the system's trash, asked or not. **Don't ask again** in the question turns it off.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | On                    |
| **Settings file**                  | Exports the settings that go with you (shortcuts, Auto, looks, export defaults) to a file, or imports one.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |                       |
| **Disk usage**                     | How much space the app's own files take, and **Clear temporary files** and **Clear API cache**.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |                       |
| **Media library**                  | Every picture, video and sound the library holds or points to. Delete files, remove links or remove files nothing uses.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |                       |

## Media

How the files you add in the studio are brought in. See [Media](/guide/media).

| Row                            | What it does                                                                                                      | Default    |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------- | ---------- |
| **Link files larger than**     | A file larger than this is linked to the original instead of copied. Choices run from **All files** to **Never**. | All files  |
| **Ask when files are dropped** | Off: a dropped file is added at once when it can be used as it is. On: every drop opens the import panel.         | Off        |
| **Sound tracks of a video**    | Which sound tracks come with a video: **Each track**, **First only**, **Mixed** or **None**.                      | Each track |
| **Conversion quality**         | For a file the app cannot read as it is: **Efficient**, **Balanced** or **High**.                                 | Balanced   |
| **Pictures last**              | How long a picture lasts on the timeline, 1 to 600 seconds.                                                       | 5 seconds  |

## osu! API

Optional and free. You make a key on the osu! website and paste it here: the steps are in
[Getting started](/guide/getting-started#the-osu-api-optional).

| Row                                  | What it does                                                                                                                                                                                                    | Default |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| **Connect to the osu! API**          | A three-step wizard for your own OAuth application. The secret is kept in the system's keychain.                                                                                                                |         |
| **Say when website data is missing** | Shown while the osu! API is not set up. On: the studio marks a video that has no osu! website data, and says so in the Inspector. **Don't show again** in the studio turns it off.                              | On      |
| **Auto-load leaderboards**           | On: the library's Online leaderboard tab loads by itself. Off: it waits for **Load leaderboard**.                                                                                                               | Off     |
| **Refresh online data**              | How long leaderboards, player profiles and top plays are kept before they are fetched again: 15 minutes, 1 hour, 6 hours, 1 day or 1 week. Beatmaps, scores and avatars change rarely and keep their own times. | 1 hour  |

## Appearance

The look of the interface. Videos are not affected.

| Row                         | What it does                                                                 | Default   |
| --------------------------- | ---------------------------------------------------------------------------- | --------- |
| **Theme**                   | **Lazer**, **Tool** or **Monitor**.                                          | Monitor   |
| **Mode**                    | **Dark**, **Light** or **System**, which follows your computer's setting.    | Dark      |
| **List style**              | How the library lists beatmap sets: **Rows**, **Banners** or **Grid**.       | Banners   |
| **Detail panel**            | Which side of the library the selected set's panel is on.                    | Left      |
| **Curved banner list**      | Banners curve like a carousel.                                               | On        |
| **Background blur and dim** | The selected beatmap's picture behind the library; each theme keeps its own. | Per theme |

Each theme comes in a dark and a light mode. The video, the thumbnail canvas and covers with text on them (the banners and the detail panel's cover) stay dark in both, and nothing in an exported video changes with the mode.

**Use the theme's layout** next to **Theme** sets the list style, detail panel and curved list to what the theme was made with.

## Playback

What new projects start with. A project keeps its own values once it is made, and the playback screen
draws the project, so a change here never changes a project you have. See [Playback](/guide/playback#skin-and-cursor).

| Row                                                     | What it does                                                                                                                                                                                                                                     | Default                      |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------- |
| **New projects start from**                             | The layout preset a new project is made from: **Default**, a built-in one, or one of yours that has tracks. See [New projects](/guide/layout-presets#new-projects).                                                                              | Default                      |
| **New vertical versions start from**                    | The layout preset the 9:16 version of a project is made from: **The look of the 16:9 project**, a built-in vertical one, or one of your vertical ones that has tracks. See [New vertical versions](/guide/layout-presets#new-vertical-versions). | The look of the 16:9 project |
| **Follow the last applied layout preset**               | On: applying a layout preset to a project in the studio also sets **New projects start from**, or, in a 9:16 project, **New vertical versions start from**. Saving a layout preset never does.                                                   | On                           |
| **Default skin**                                        | The skin new projects start with: built-in skins, and those of your osu! folders and library. A project keeps its own: use the **Skin** menu above the picture.                                                                                  | Clean                        |
| **Default Auto cursor**                                 | How the cursor moves when Auto plays: **Natural**, **lazer** or **Dancer**. New projects start with it.                                                                                                                                          | Natural                      |
| **Show 300s**                                           | Draws the 300 judgements, which osu! hides.                                                                                                                                                                                                      | Off                          |
| **Background dim**                                      | The Dim a new project's Background clip starts with.                                                                                                                                                                                             | 70%                          |
| **Use the beatmap's video**                             | New projects get the beatmap's video as a clip under the gameplay.                                                                                                                                                                               | On                           |
| **Beatmap storyboard**                                  | New projects get the beatmap's storyboard as a clip above the background and under the playfield, and its front layer as a clip above the playfield.                                                                                             | On                           |
| **Cursor size**                                         | Relative to the skin's cursor, from half to twice.                                                                                                                                                                                               | 1×                           |
| **Follow circle size**                                  | Shrinks the cursor on beatmaps with smaller circles, as osu! does.                                                                                                                                                                               | Off                          |
| **Skip intro automatically**                            | New projects start their gameplay where the skip button would go.                                                                                                                                                                                | On                           |
| **Ignore beatmap skin**                                 | Uses only the skin's images, leaving out the skin elements a beatmap brings.                                                                                                                                                                     | On                           |
| **Ignore beatmap colours**                              | Uses the skin's combo and slider colours instead of the beatmap's.                                                                                                                                                                               | On                           |
| **Ignore beatmap hitsounds**                            | Plays the skin's hitsounds instead of the beatmap's own samples.                                                                                                                                                                                 | On                           |
| **Audio offset**                                        | -100 to 100 ms; positive values play the audio later. Only the preview on this computer moves.                                                                                                                                                   | 0 ms                         |
| **Master volume**, **Music volume**, **Effects volume** | Listening levels only; they never change an exported video, whose mix is set in the [Mixer](/guide/studio#mixer).                                                                                                                                | 50, 80, 80                   |
| **Volume keys**                                         | Alt with the arrow keys picks a level and changes it on every screen.                                                                                                                                                                            |                              |

## Video export

What every export starts from. Choosing **Export** in the Export video dialog saves its encoder,
size, frame rate, quality, blur, folder and file name here as the new defaults. See
[Export](/guide/export).

| Row                             | What it does                                                                                                            | Default                                                |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| **Encoder**                     | **Built-in**, or **FFmpeg** with hardware encoders and AAC audio.                                                       | Built-in                                               |
| **Video codec**                 | H.264 plays everywhere; AV1 is smaller at the same quality but slower.                                                  | H.264                                                  |
| **Hardware acceleration**       | **Auto**: the graphics card's encoder, software if it stops responding. **Software only**: the processor.               | Auto                                                   |
| **FFmpeg**                      | Your own ffmpeg, and **Test encoders** to find which hardware encoders work. Shown only when **Encoder** is **FFmpeg**. | Found on the `PATH`                                    |
| **Resolution**                  | 1280 × 720 to 3840 × 2160.                                                                                              | 1920 × 1080                                            |
| **Frame rate**                  | 30, 60, 120 or 240 fps.                                                                                                 | 60 fps                                                 |
| **Quality**                     | **Draft**, **Balanced**, **High** or **Archive**: the bitrate.                                                          | High                                                   |
| **Motion blur**                 | Blends several rendered frames into each frame of the video.                                                            | Off                                                    |
| **Music under the intro cards** | New projects only: **None**, or **Song preview**, the beatmap's song from its preview point.                            | None                                                   |
| **Audio codec**                 | Opus at 192 kbit/s with the built-in encoder; AAC with ffmpeg.                                                          | Opus                                                   |
| **Loudness normalisation**      | New projects start with the video brought to -14 LUFS, the loudness YouTube plays at.                                   | On                                                     |
| **Output folder**               | Where videos are written. A file that exists is never overwritten.                                                      | `osu-replay-director` in Videos                        |
| **File name template**          | Click a token such as `{player}` or `{title}` to insert it.                                                             | `{player} - {artist} - {title} [{diff}] {mods} {acc}%` |
| **Taskbar progress**            | The app's button on the taskbar fills as the export queue goes on: yellow while paused, red when an export failed.      | On                                                     |
| **Flash when finished**         | The taskbar button flashes when the queue is finished or an export failed, only while another window is in front.       | On                                                     |
| **Keep the computer awake**     | The computer does not go to sleep while a video is being exported. The screen can still turn off.                       | On                                                     |

Of how a new project's time line is laid out, only the music under the intro cards and the loudness normalisation are kept here. The rest (which cards, their lengths and transitions, the failure effect and the mix) is in the layout preset new projects start from: set it up in a project and save the layout preset (see [New projects](/guide/layout-presets#new-projects)). While that layout preset is one of yours with rules of its own, **Music under the intro cards** and **Loudness normalisation** are greyed out, because it decides; hover over the row to see which layout preset. They work as before with **Default** or a built-in layout preset.

## Performance

What this computer spends memory and work on. These are kept for this computer and are not part of
the exported settings file.

| Row                            | What it does                                                                                                                                                                                       | Default   |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| **Media memory limit**         | The most memory the studio and the playback screen keep of decoded video frames, decoders and sound. See [Studio](/guide/studio#memory).                                                           | 1.5 GB    |
| **Library picture cache**      | The most memory the library keeps of decoded pictures: the song list's thumbnails and the Top plays covers. More scrolls back faster; less saves memory. 32 MB to 512 MB.                          | 128 MB    |
| **Preview frame rate**         | How many frames per second the studio's preview and the playback screen draw: 30 fps, 60 fps, the export's frame rate (the playback screen takes 60) or the display's. The export is not affected. | 60 fps    |
| **Frames in flight to ffmpeg** | With the ffmpeg encoder, how many frames may be on their way to ffmpeg at once: 1, 2, 3, 4, 6, 8, 12 or 16.                                                                                        | 3         |
| **ffmpeg threads**             | With the ffmpeg encoder, how many threads it encodes with: Automatic, 1, 2, 4, 6, 8, 12 or 16.                                                                                                     | Automatic |

**Preview frame rate** only changes how often the picture is drawn while you watch; the exported video always has the frame rate of its export settings, and dragging the time line shows every frame whatever the setting. A higher rate is smoother and costs proportionally more drawing work: **Match display** on a 144 Hz display draws 2.4 times the frames of 60 fps, and on a 240 Hz display four times. The display's rate is measured when the app starts, and again when the window is moved to another display. **30 fps** halves the work for a computer that cannot keep up; when the preview cannot keep up, the studio's monitor shows "Skipping N frames/s" and skips frames to stay with the sound. Versions before this setting drew the playback screen at the display's rate; choose **Match display** to keep that.

The two ffmpeg rows trade speed for memory; the numbers measured are in [Export](/guide/export#ffmpeg-optional).

## Keyboard shortcuts

Click a key, then press the new one; Esc cancels. Only shortcuts of a single key can be changed.
**Reset** gives one its default back and **Reset all to defaults** every one. A key that already does
something on the same screen is offered as **Swap**, **Use for both** or **Cancel**. See [Time line](/guide/timeline#cut-and-trim) for the key sets.

## Privacy

Shows what the app does with your data: no telemetry, and the only connections are the osu! website
(after you set up the API) and the update check. The full page is [Privacy](/guide/privacy).
