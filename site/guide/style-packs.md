# Style packs

A style pack is a file that adds a style to the app. The styles that come with the app and the ones
from packs are in the same list, so you use them in the same way.

## Choose a style

<Shot name="style-packs-picker" caption="The Style section of the inspector" side />

Select an element or a card in the [studio](/guide/studio) and click a style in the **Style** section of
the inspector. The list has the styles that fit this kind of element and the shape of your video, which
is 16:9 or 9:16.

The options of the style are below the list, and **Reset options** brings back their defaults. See also
[Elements](/guide/elements#change-its-style).

For a thumbnail, the styles are on the left of the [thumbnail editor](/guide/thumbnail).

## Install a pack

::: steps

1. Select an element or card of the kind the pack is for.
2. Press the **+** next to **Style** and choose **Import style pack…**.
3. Choose the `.ordstyle` file. The app shows what is in it, with its author and licence.
4. Confirm, and the element changes to the new style.

:::

You can find the pack again under **Installed packs** in the list.

::: details When a pack is not installed or not used

- If something in the pack is wrong, it is not installed. The dialog lists every problem with its place
  in the file `style.json`.
- If an element is missing in some frames, its style may draw too much for one frame. The **Style** section
  of that element then says so, and a warning after the export names it.
- If the pack is for another kind of element, the app tells you which kind it is for.
- If you install a pack for vertical videos in a horizontal project, the element keeps its style. The
  pack is in the list when you open a vertical project.

:::

### What a pack "needs"

If you point at a style in the list, you see its version, author and licence. **Needs** says which data
the style uses, because the app has to get it first.

| Needs         | What it is                                                                                          |
| ------------- | --------------------------------------------------------------------------------------------------- |
| `performance` | The pp and the star rating, which the app calculates                                                |
| `online`      | Data from the osu! website. This needs the [osu! API](/guide/getting-started#the-osu-api-optional). |
| `keys`        | The keys that were pressed in the replay                                                            |
| `hits`        | The judgements                                                                                      |

A pack cannot run programs on your computer. It only describes how the app should draw something.

## Remove a pack

Select an element that uses the pack and choose **Remove pack** in the **Style** section. A dialog lists
where the pack is used in your project. Those elements and cards go back to the default style.

If one of your saved layouts uses the pack, that layout keeps its own copy.

## Packs in layouts

A layout that you [export](/guide/layout-presets#share-a-layout-preset) contains the packs it uses, so the person you give
it to does not have to install them.

## Make your own

If you want to make a style, start with one you like and change it in a
[style folder](/guide/style-folders). You see each change in the studio when you save the file.

### Format versions

[Style pack format](/reference/style-pack-format#format-versions) lists what each version added.

### A style for vertical videos

See [Style pack format](/reference/style-pack-format#a-style-for-vertical-videos).

### A leaderboard that follows the play

See [Style pack format](/reference/style-pack-format#a-leaderboard-that-follows-the-play).

### A style for two replays side by side

See [Style pack format](/reference/style-pack-format#version-6-two-plays-side-by-side).
