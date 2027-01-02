# Make your own style

A style folder holds a style as files that you can edit with a text editor or another program. The
[studio](/guide/studio) watches the folder, and when you save a file, it draws your video with the change.

| Kind         | What is in it                                                                                                        | Where to start                               |
| ------------ | -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| One style    | The style of one element, card or thumbnail, in `style.json`                                                         | The **+** next to **Style** in the inspector |
| A whole look | The elements, cards and thumbnail of a [layout](/guide/layout-presets), in `layout.json` and a folder for each style | **Style folders** in the **Layouts** tab     |

If several elements should have the same colours and fonts, make a whole look, because you can change them in one place
there.

## Make a folder

::: steps

1. Choose **New style folder…**. It is under **Style folders** in the **Layouts** tab, or in the menu of the **+** next to
   **Style** when you want only one style.
2. Choose what it should start from. You see your video with it.
3. Choose **Create folder** and pick an empty folder.

:::

Your project now uses the styles of the folder. To continue with a folder you made before, choose **Open style folder…** in
the same place.

## Your first change

Keep the studio open next to your text editor, and stop the video where you can see the element.

In a whole look, open `layout.json` and find the accent colour under `theme`:

```json
"accent": "#4aa3df",
```

Change it to `"#ff8a3d"` and save the file. Everything that uses the accent colour becomes orange.

In a folder with one style, open `style.json` and find a `"fill"`. A value such as `"theme.surface"` is a colour of the
theme. If you write a colour there, such as `"#3a1c5a"`, that part always has this colour.

## Work in it

The studio shows a change soon after you save. That is about a second for most styles, and can be ten seconds or more for a
character, which has many pictures. If there is a mistake in a file, the video stays as it was, and the studio lists what is
wrong and where.

| To                                   | Do this                                                      |
| ------------------------------------ | ------------------------------------------------------------ |
| Look at an earlier version           | Press **‹** and **›** below the name of the folder           |
| Go back to it                        | Choose **Use this version**, which writes it into the folder |
| Undo something you did in the studio | <kbd>Ctrl+Z</kbd>. This does not change the folder.          |

If you change a colour or move an element in the studio, that stays when the folder changes.

::: details How long versions are kept, and which projects use the folder

- The app keeps the last 20 versions that work, until you close it.
- Only the open project follows the folder. Your other projects, saved layouts and videos in the export queue stay as they
  are.
- The folder can also be on a network drive or inside WSL.

:::

### A whole look

If you moved or changed something in the studio, the look shows **Modified** with the elements that are different from the
folder.

- **Apply folder changes** goes back to what is in the folder.
- **Save to layout preset** writes what you did in the studio into `layout.json`.

An element that you add to the folder also gets a track in the project. If you delete the track, it only comes back when you
choose **Apply folder changes**.

A folder cannot have everything that a layout has. Keyframes, the times of the clips, the skin, the cursor, the export
settings and the YouTube text are left out, and the dialog tells you so before it makes the folder.

#### In a vertical project

A look for vertical videos has `"shape": "vertical"` in its `layout.json`, and its places are in a frame of 1080 × 1920. You
can only use it in a vertical project, and a horizontal look only in a horizontal one.

`playfield` is where the gameplay is. It has to be 4:3, and it is only for vertical looks. If you moved the gameplay in the
studio, it stays there.

## When you are done

| Button        | What it does                                                                                                                                  |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Save as…      | Saves a file you can share, which is an `.ordstyle` for one style and an `.ordlayout` for a whole look                                        |
| Install…      | Adds the styles to the app like a [style pack](/guide/style-packs), and a whole look to your layouts. The project stops following the folder. |
| Stop watching | Leaves the project as it is and stops following the folder                                                                                    |

If you close the app, open the same project later and choose **Open style folder…** to go on.

## Writing the files

| File        | What it is for                                                                                                                       |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `GUIDE.md`  | Explains the files and how to place things, with examples you can copy. If a program edits the style for you, let it read this file. |
| `VALUES.md` | Lists every value a style can show, such as the pp or the combo, and the functions you can use                                       |
| `schema`    | Lets your text editor complete and check what you type                                                                               |

Everything a style can use is also in the [style pack catalogue](/reference/style-pack-catalogue).

## Without the studio

You can do the same from a terminal, also while the app is open.

| Command                                                             | What it does                                                                                |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `--style-new <folder> --from <look or style>`                       | Makes a folder from a layout, such as `arc`, or from one style, such as `builtin:combo.arc` |
| `--style-check <folder or file>`                                    | Lists every mistake with its file                                                           |
| `--style-preview <folder or file> [--out <folder>] [--only <type>]` | Draws pictures of it with sample data, and lists texts that overlap or are too long         |
| `--style-pack <folder> [--out <file>]`                              | Makes the `.ordstyle` or `.ordlayout` file                                                  |

Write the command after the name of the program:

```text
osu-replay-director --style-check my-look
```

::: details Windows, Linux without a display, and using the answer in a program

- On Windows the program does not write to the console by itself. Add `| more` to see the answer:
  `osu-replay-director.exe --style-check my-look | more`.
- On Linux without a display, add `--ozone-platform=headless` before the command. `--style-preview` needs a display, so run
  it under `xvfb-run`.
- With `--json` the answer is written as JSON. The exit code is 0 if everything is fine, 1 if there are mistakes and 2 if the
  command could not run.

:::
