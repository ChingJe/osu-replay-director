# Style folders

A **style folder** holds a style as files you can edit: in a text editor, or with any program that
changes files for you. The [studio](/guide/studio) follows the folder: each time a file is saved, the
video in front of you is drawn again with the new version.

There are two kinds:

| Kind         | Holds                                                                          | Start it from                                |
| ------------ | ------------------------------------------------------------------------------ | -------------------------------------------- |
| One style    | One `style.json`: the look of one kind of element, card or thumbnail           | the **+** next to **Style** in the inspector |
| A whole look | `layout.json` and a folder for each style: the elements, cards and a thumbnail | **Style folders** in the **Layouts** tab     |

Choose a whole look when the parts should match: its main colour, fonts and places are in
`layout.json`, so one change reaches all of them.

## Make a folder

1. For one style, select an element or a card (or open the thumbnail workspace) and choose the **+**
   next to **Style**, then **New style folder…**. For a whole look, open the **Layouts** tab and choose
   **New style folder…** under **Style folders**.
2. Choose what it starts from. The picture shows your video with it.
3. Choose **Create folder**, then a place for it: a folder that is new or empty.

The project now draws the folder's styles. This is one step, so Ctrl+Z takes it back. To go on with a
folder you have, choose **Open style folder…** in the same place.

## Your first change

1. Keep the studio open beside a text editor, and stop the video where the element shows.
2. For a whole look, open `layout.json` in the editor and find the main colour under `theme`:

   ```json
   "accent": "#4aa3df",
   ```

   Change it to `"#ff8a3d"` and save. Every element that uses the main colour turns orange.

3. For one style, open `style.json` and find a `"fill"` or a `"colour"`. `"theme.surface"` there means the
   colour of the theme; put a colour such as `"#3a1c5a"` in its place and save.

The folder also holds `GUIDE.md`, which explains the files and how to check them; read it before a bigger
change, and give it to a program that edits the style for you. `VALUES.md` lists every value a style may
read. `schema` lets an editor complete and check what you type; leave it as it is.

## Work in it

- **Save a file**, and the picture follows in about a second. Every version that works is kept while
  the app is open, the latest 20 of them.
- **A mistake changes nothing.** The video keeps the last version that works, and the studio lists what
  is wrong, with the file and the place in it: under the name of the folder, a couple of seconds after you
  save. The list goes away when it is mended.
- **`‹` and `›`** look at earlier versions. **Use this version** writes the one you see back into the
  folder, so that the work goes on from there. It asks first when the folder has changes that are in no
  version.
- **Your own changes stay.** A place, size, option or colour you set in the studio is kept when the
  folder changes. What you did not touch follows the folder.
- **Ctrl+Z** takes back your own changes in the studio, not the versions of the folder.

Only the open project follows the folder. Other projects, saved layout presets and exports in the
queue keep the version they were made with.

The app looks at the files themselves every half second, so the folder may also be on a network drive or
inside WSL.

### A whole look

Under **Style folders** in the Layouts tab, the look shows **Modified** when you changed something in
the studio that the folder says differently, with the elements it is about. If you moved the combo
counter, for example, it stays where you put it and the line says `Combo: position and size`:

- **Apply folder changes** takes the folder's values and gives up yours. Ctrl+Z brings yours back.
- **Save to layout preset** writes your values into the folder's `layout.json`.

A value you set that is exactly what the version applied before gives is taken as not changed, so it
follows the new version.

When the folder gets a new element, the project gets a track for it. A track you delete does not come
back unless you choose **Apply folder changes**.

A folder does not hold everything a layout preset can: the timing and keyframes of clips, the skin, the
cursor, the export settings and the texts for YouTube stay out. The dialog says what would be left out
before you create the folder.

#### In a vertical project

- A look made from a vertical layout preset, or from a vertical (9:16) project as it looks now, is a
  vertical one: its `layout.json` says `"shape": "vertical"`, and its boxes are places in a frame of
  1080 × 1920. It can be put in vertical projects only. `playfield` is the box of the osu! playfield,
  when the layout puts it somewhere else than usual, as **Arc Vertical** and the other built-in
  vertical ones do. It is 4:3 (give or take a pixel) and for vertical looks only. The play moves with
  it as the elements do with theirs; if you moved the play yourself, it stays and the line says
  `Playfield: position and size`.
- A horizontal look works in a vertical project too. It is scaled down to 56% and centred, as in the
  [Layouts tab](/guide/layout-presets#vertical-projects), and stays so each time you save its files.
  **Save to layout preset** leaves such a folder as it is and saves a new, vertical layout preset.
- When you change `shape` or `horizontalPicture` in a folder that a project follows, the project takes
  nothing of it and the line of the look says so. **Open again** replaces the layout of the project
  with that of the folder, as **Open style folder…** does; Ctrl+Z brings yours back. Change the folder
  back, and the project follows it as before.

## When you are done

- **Save as…** writes one file to share: an `.ordstyle` for one style, an `.ordlayout` for a whole look.
  A whole look can also go to your own layout presets.
- **Install…** shows what would be installed and asks you to confirm. The styles are then in the app like
  any [style pack](/guide/style-packs), a whole look is also one of your layout presets, and the project
  uses the installed ones and stops following the folder.
- **Stop watching** leaves the project as it looks now and stops following the folder.

Closing the app stops following too. To go on later, choose **Open style folder…** in the same project: it
takes up the files as they are now, and your own changes are still yours.

## Writing the files

`GUIDE.md` in the folder is the page to keep open while you write. Besides the files and the commands,
it has:

- **Placing things**: what a share such as `"100%"` is (only a share written alone: `"100% - 8"` is
  not 8 pixels less), how a row or a column places its children, where a group that hugs puts its
  padding, how polygons, strokes and clips behave, and that a node's `id` is unique in the whole
  style.
- **Recipes**, each checked when the folder is made: a number with a smaller unit after it against the
  right edge, a plate with cut corners that fits its text, a picture clipped to a diamond, a value that
  goes to the next line when it is wide, a frame and a mark that follow a box that grows, and for a
  whole look, how to add the mods element, which a folder made from a built-in look does not have.

The operators an expression may use (there is no `%`: the remainder is `mod(a, b)`) open the
functions of `VALUES.md` and of the [style pack catalogue](/reference/style-pack-catalogue#functions).

## Without the studio

The same work can be done from a terminal, also while the app is open:

| Command                                                             | What it does                                                                                                                         |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `--style-new <folder> --from <look or style>`                       | Makes a folder from a built-in look (`arc`, `block`, `hairline`, `arcade`, `riso`, `visor`, `facet`…) or style (`builtin:combo.arc`) |
| `--style-check <folder or file>`                                    | Checks it as installing would, and lists every problem with its file                                                                 |
| `--style-preview <folder or file> [--out <folder>] [--only <type>]` | Draws it as pictures, with sample data in several states, and lists texts that overflow or overlap                                   |
| `--style-pack <folder> [--out <file>]`                              | Checks it and writes the `.ordstyle` or `.ordlayout` file                                                                            |

Each takes `--json` for an answer a program can read, and ends with 0 when all is well, 1 when there are
problems and 2 when it could not do it. `--help` says more.

The program is `osu-replay-director`, with the command after it:

- **Windows**: started from a console it prints nothing there. Read the answer through a pipe:
  `osu-replay-director.exe --style-check my-look | more`.
- **Linux without a display**: start it as
  `osu-replay-director --ozone-platform=headless --style-check my-look`. `--style-preview` draws, so it
  needs a display: run it under `xvfb-run`.
