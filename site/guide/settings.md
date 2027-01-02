# Settings

Click the gear in the library or on the playback screen to open the settings. A change applies right away and is
saved by itself. **Close** is at the top right. The search box looks in all categories.

<Shot name="settings-window" caption="The Playback category" />

## General

| Setting           | What it does                                                                                                 | Default |
| ----------------- | ------------------------------------------------------------------------------------------------------------ | ------- |
| Version           | The version of the app and your system                                                                       |         |
| Library folder    | The folder with your imported files and projects. **Open folder** shows it.                                  |         |
| Cache folder      | Files the app can make again, such as answers of the osu! API                                                |         |
| Log files         | Errors and the steps of each export. Add them to a bug report.                                               |         |
| Check for updates | Looks for a new version on GitHub, at most once a day, and tells you about it. It does not install anything. | On      |

## osu! folders

| Setting          | What it does                                                   |
| ---------------- | -------------------------------------------------------------- |
| osu! stable      | The folder that has `osu!.db`, `Songs`, `Skins` and `Replays`  |
| osu! lazer       | The folder that has `client.realm`                             |
| Read-only access | Tells you that the app never changes anything in these folders |

The app [finds both by itself](/guide/getting-started#how-the-app-finds-osu). **Detect automatically** looks for them
again, **Rescan** reads the folder again, and **Don't read** leaves it out. If the `Songs` folder of stable is
somewhere else, choose **Choose…** next to it.

## Library

| Setting                        | What it does                                                                                                     | Default                 |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------- | ----------------------- |
| Library location               | Moves the library to another folder, with all of its files                                                       | A folder of your system |
| Use an existing library folder | Uses a library from another computer or from before. Nothing is copied or deleted.                               |                         |
| Import beatmap videos          | Keeps the videos of the beatmaps you import, which can be large. The app asks you for each import that has some. | Off                     |
| Ask before deleting            | Asks before you delete a project, a beatmap or a replay. What you delete goes to the trash of your system.       | On                      |
| Settings file                  | Saves your settings to a file, or reads them from one                                                            |                         |
| Disk usage                     | Shows how much space the app uses. **Clear temporary files** and **Clear API cache** free some of it.            |                         |
| Media library                  | Lists the pictures, videos and sounds of all projects, and can delete the ones nothing uses                      |                         |

::: details When the library cannot be moved or found

- You cannot move the library while videos are being exported or files are being imported.
- If moving it fails, the files stay where they were.
- If the drive of the library is not connected when the app starts, the app opens the default library for now and says
  so. Connect the drive and choose **Try again** in the library. Files you import before that go into the default library.
- **Reset to default** moves the library back to the default folder.
- If you chose **Don't ask again** when you imported a video, **Ask on import again** brings the question back.

:::

## Media

These are for the files you [add in the studio](/guide/media#add-a-file).

| Setting                    | What it does                                                                                                 | Default    |
| -------------------------- | ------------------------------------------------------------------------------------------------------------ | ---------- |
| Link files larger than     | Larger files are [linked](/guide/media#where-a-file-is-kept) and not copied, from **All files** to **Never** | All files  |
| Ask when files are dropped | Opens the import panel for every file you drop                                                               | Off        |
| Sound tracks of a video    | Which sounds come with a video: **Each track**, **First only**, **Mixed** or **None**                        | Each track |
| Conversion quality         | For files that have to be converted: **Efficient**, **Balanced** or **High**                                 | Balanced   |
| Pictures last              | How long a picture is on the timeline, from 1 to 600 seconds                                                 | 5 seconds  |

## osu! API

You need a key of your own for these. [Getting started](/guide/getting-started#the-osu-api-optional) shows how to get one.

| Setting                          | What it does                                                                                            | Default |
| -------------------------------- | ------------------------------------------------------------------------------------------------------- | ------- |
| Connect to the osu! API          | The steps for setting it up                                                                             |         |
| Say when website data is missing | The studio tells you when a video needs data from the osu! website and the API is not set up            | On      |
| Auto-load leaderboards           | Loads the online leaderboard of a beatmap as soon as you open its tab                                   | Off     |
| Refresh online data              | How old leaderboards and player profiles can be before they are loaded again, from 15 minutes to 1 week | 1 hour  |

## Appearance

These change how the app looks. Your videos stay the same.

| Setting                 | What it does                                                      | Default              |
| ----------------------- | ----------------------------------------------------------------- | -------------------- |
| Theme                   | **Lazer**, **Tool** or **Monitor**                                | Monitor              |
| Mode                    | **Dark**, **Light** or **System**                                 | Dark                 |
| List style              | How the library lists beatmaps: **Rows**, **Banners** or **Grid** | Banners              |
| Detail panel            | The side the selected beatmap is on                               | Left                 |
| Curved banner list      | Curves the list of banners                                        | On                   |
| Background blur and dim | How the picture of the beatmap looks behind the library           | Depends on the theme |

**Use the theme's layout** next to **Theme** sets the list and the panel the way the theme was designed.

## Playback

These are the values a new project starts with. To change a project you already have, use the
[studio](/guide/skin). The volumes and the **Audio offset** are for everything you hear in the app.

| Setting                               | What it does                                                                               | Default                      |
| ------------------------------------- | ------------------------------------------------------------------------------------------ | ---------------------------- |
| New projects start from               | The [layout of a new project](/guide/layout-presets#new-projects)                          | Default                      |
| New vertical versions start from      | The [layout of a new vertical version](/guide/layout-presets#new-vertical-versions)        | The look of the 16:9 project |
| Follow the last applied layout preset | Changes the two settings above when you apply a layout in the studio                       | On                           |
| New comparisons start from            | The [layout of a new comparison](/guide/layout-presets#new-comparisons)                    | The look of new projects     |
| Default skin                          | The skin                                                                                   | Clean                        |
| Default Auto cursor                   | How the cursor of Auto moves: **Natural**, **lazer** or **Dancer**                         | Natural                      |
| Show 300s                             | Draws the 300 judgements, which osu! normally hides                                        | Off                          |
| Background dim                        | How dark the background is                                                                 | 90 %                         |
| Use the beatmap's video               | Adds the video of the beatmap                                                              | On                           |
| Beatmap storyboard                    | Adds the [storyboard](/guide/skin#storyboard) of the beatmap                               | On                           |
| Cursor size                           | From half to twice the size of the one in the skin                                         | 1×                           |
| Follow circle size                    | Makes the cursor smaller on beatmaps with small circles, as osu! does                      | Off                          |
| Skip intro automatically              | Starts the gameplay where the skip button would go                                         | On                           |
| Ignore beatmap skin                   | Does not use the skin elements of the beatmap                                              | On                           |
| Ignore beatmap colours                | Uses the combo colours of the skin                                                         | On                           |
| Ignore beatmap hitsounds              | Uses the hit sounds of the skin                                                            | On                           |
| Audio offset                          | From -100 to 100 ms. With a positive value you hear the sound later. Videos do not change. | 0 ms                         |
| Master, Music and Effects volume      | How loud you hear them. The volume of a video is set in the [Mixer](/guide/studio#mixer).  | 50, 80 and 80                |

## Video export

These are the values the [export dialog](/guide/export#export-a-video) starts with. When you export a video, what you
chose there is saved here.

| Setting                     | What it does                                                                                                               | Default                                                |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Encoder                     | **Built-in** or **FFmpeg**                                                                                                 | Built-in                                               |
| Video codec                 | H.264 plays everywhere. AV1 files are smaller but take longer to make.                                                     | H.264                                                  |
| Hardware acceleration       | **Auto** uses the graphics card if it can, and **Software only** [never does](/guide/export#hardware-or-software-encoding) | Auto                                                   |
| FFmpeg                      | Where [ffmpeg](/guide/export#ffmpeg-optional) is. It is only shown when **Encoder** is **FFmpeg**.                         | Found by the app                                       |
| Resolution                  | From 1280 × 720 to 3840 × 2160                                                                                             | 1920 × 1080                                            |
| Frame rate                  | 30, 60, 120 or 240 fps                                                                                                     | 60 fps                                                 |
| Quality                     | **Draft**, **Balanced**, **High** or **Archive**                                                                           | High                                                   |
| Motion blur                 | Makes each frame from several others                                                                                       | Off                                                    |
| Music under the intro cards | **None**, or **Song preview** for the song from its preview point. For new projects.                                       | None                                                   |
| Audio codec                 | Opus at 192 kbit/s with the built-in encoder, AAC with ffmpeg                                                              | Opus                                                   |
| Loudness normalisation      | Brings the video to -14 LUFS, which is how loud YouTube plays videos. For new projects.                                    | On                                                     |
| Output folder               | Where videos are saved. Files that exist are not overwritten.                                                              | `osu-replay-director` in Videos                        |
| File name template          | The name of the video. Click a token such as `{player}` to add it.                                                         | `{player} - {artist} - {title} [{diff}] {mods} {acc}%` |
| YouTube files               | Saves the [thumbnail and a text](/guide/export#thumbnail-and-text-beside-the-video) with the video                         | Off                                                    |
| Taskbar progress            | Shows the progress of the export on the taskbar                                                                            | On                                                     |
| Flash when finished         | Flashes the taskbar button when the exports are done                                                                       | On                                                     |
| Keep the computer awake     | Stops the computer from going to sleep during an export                                                                    | On                                                     |

If the layout for new projects is one of your own, it can have its own music and loudness. **Music under the intro
cards** and **Loudness normalisation** are then grey.

## Performance

These are for this computer only, so they are not in the settings file.

| Setting               | What it does                                                                                                   | Default   |
| --------------------- | -------------------------------------------------------------------------------------------------------------- | --------- |
| Media memory limit    | How much [memory the studio uses](/guide/studio#memory) for video and sound, from 512 MB to 4 GB               | 1.5 GB    |
| Library picture cache | How much memory the library uses for pictures, from 32 MB to 512 MB                                            | 128 MB    |
| Preview frame rate    | How often the picture is drawn while you watch: 30 fps, 60 fps, the rate of the export or that of your display | 60 fps    |
| ffmpeg threads        | How many threads [ffmpeg uses](/guide/export#ffmpeg-optional), from 1 to 16                                    | Automatic |

If the studio says that it is skipping frames while you watch, the computer cannot draw them fast enough. Set
**Preview frame rate** to 30 fps. Exported videos are not affected.

## Tutorials

A tutorial shows you what to press on the real screens, one step at a time. It uses sample beatmaps and replays, so your
library, projects and settings stay as they are, and no video is made.

Press **Start** to begin, and **Leave** at the top of the window to stop at any step. The app keeps your place:
**Continue** goes on from there and **Start over** goes back to the first step. Click a tutorial's name to read its
steps.

## Keyboard shortcuts

Click a key and press the new one, or <kbd>Esc</kbd> to cancel. If the key is already used on the same screen, you can
swap the two. **Reset** brings back the default.

For the timeline you can choose between the keys of Premiere and those of DaVinci Resolve, and its shortcuts can use
<kbd>Ctrl</kbd> and <kbd>Alt</kbd>. The others can only be a single key, with or without <kbd>Shift</kbd>. A few keys
cannot be changed, such as <kbd>F11</kbd> and the ones for the volume.

## Privacy

This category shows which connections the app can make. [Privacy](/guide/privacy) explains them.
