# Command line

You can export videos without opening the window of the app, for example to make a video of every replay
in a folder.

## Export from the command line

```text
osu-replay-director --export [options] <input>...
```

An input is a replay (`.osr`) or a job file. A replay is added to the library first, and its beatmap has
to be there already. If you have edited the replay in the
studio, the video is made from that project. Otherwise the app starts a new project with your settings. The export
settings are the ones you have in the app.

For example, this makes a 1080p video in the **Arc** layout and saves it in the folder `videos`:

```text
osu-replay-director --export --layout-preset Arc --resolution 1920x1080 --out videos replay.osr
```

On Windows the program does not write to the console by itself, so add `| more` to see the progress. On Linux without a
display, run the command under `xvfb-run`.

## Options

| Option                     | What it sets                                                                                   |
| -------------------------- | ---------------------------------------------------------------------------------------------- |
| `--out <folder>`           | The folder the videos are saved in                                                             |
| `--name <template>`        | The file name, such as `"{player} - {title}"`                                                  |
| `--layout-preset <layout>` | The layout, as the name of one in the library or as an `.ordlayout` file                       |
| `--resolution <W>x<H>`     | The size, such as `1920x1080` or `1080x1920`. It is turned if the project has the other shape. |
| `--fps <n>`                | 30, 60, 120 or 240                                                                             |
| `--quality <preset>`       | `draft`, `balanced`, `high` or `archive`                                                       |
| `--motion-blur <frames>`   | The number of frames that are blended, from 2 to 16, or `off`                                  |
| `--encoder <encoder>`      | `webcodecs` for the built-in encoder, or `ffmpeg`                                              |
| `--codec <codec>`          | The codec of the built-in encoder: `h264` or `av1`                                             |
| `--ffmpeg-encoder <name>`  | The encoder of ffmpeg                                                                          |
| `--json`                   | Writes the progress, the results and the warnings as lines of JSON                             |
| `--help`                   | Lists all options with their values                                                            |

The options apply to every input. A job file keeps its own settings, except for the folder.

::: details Which layout a name stands for

- If one of your own layouts has the same name as one that comes with the app, yours is used. You can write
  the name in upper or lower case.
- The layout sets the elements, the cards and the theme. The skin still comes from your settings when the
  layout has none.

:::

## Job files

To save the settings of an export as a file, open the **⋯** menu at the top of the
[export dialog](/guide/export#export-a-video) and choose **Save job file…**. Give the file to `--export`
in place of a replay.

A job file from version 0.2.2 or earlier cannot be used any more. Open the project and save a new one.

## Exit codes

| Code | Meaning                                                                                    |
| ---- | ------------------------------------------------------------------------------------------ |
| 0    | All videos were made                                                                       |
| 1    | An export failed                                                                           |
| 2    | An option or a job file is wrong, or the replay, the skin or the layout could not be found |
| 3    | You cancelled with <kbd>Ctrl+C</kbd>                                                       |
| 4    | The beatmap is not in the library                                                          |

The app also has commands for [making your own style](/guide/style-folders#without-the-studio).
