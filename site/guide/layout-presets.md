# Layout presets

A layout preset, or layout, is the design of a whole video. It has the elements, the cards and the
background, with their styles, colours and places. You can use the ones that come with the app or save
your own.

## Apply a layout preset

<Shot name="layout-presets-tab" caption="The Layouts tab" side />

Open the **Layouts** tab in the studio and click a layout. Your clips keep their times, cuts and
transitions, and <kbd>Ctrl+Z</kbd> takes it back.

If you only want a part of one of your own layouts, such as its cards, choose **Apply…** in its **…**
menu and open **Choose parts…**.

::: details What changes in a project you have already edited

- Tracks that only the layout has are added. A track that is not in the layout is removed, unless it has
  a text, picture, video or sound of yours.
- An element gets the style, options and place of the same element in the layout. If you have set
  keyframes, they stay, and a message says so.
- The cards get their styles in order: the first results card gets the style of the first one in the
  layout, the second that of the second. If there are more cards than in the layout, the rest get the
  last one.
- Your cards keep their lengths, transitions and music, and a card you deleted does not come back.
- If the layout is one of your own, the volumes in the mixer come from it. The layouts that come with the app do not
  change them.

:::

## Vertical projects

<Shot name="layout-presets-vertical" caption="The same moment in Arc Vertical, Hairline Vertical and Facet Vertical" />

A layout is either for horizontal or for vertical videos. The tab only lists the ones for the shape of
your project.

In the vertical layouts that come with the app, the gameplay is in the middle and the song and the
player are above it. The combo, the pp and your place on the leaderboard are below. The number after the `/`
is your highest combo so far, or the pp if you get a full combo from there. Turn on **Labels** in the
options of the combo or the pp to write `BEST` and `IF FC` there.

::: details The strain graph, the keys and the dark edges

- The part of the strain graph that has been played is darker, because phones write the title of the video
  over it. You can turn that off with **Dim the part played**.
- The keys are dark because the buttons of YouTube Shorts, TikTok and Reels are drawn over them.
- The bar under your place shows how close the next place is. **Progress bar** in the options of the
  leaderboard turns it off.
- In **Arc Vertical**, **Hairline Vertical** and **Visor Vertical**, text without a plate has a dark edge,
  so you can read it on a bright background. To remove it, set **Text outline** to 0 in the
  [theme](/guide/elements#outline-and-shadow-of-the-text).

:::

## Comparisons

A layout saved from a [comparison](/guide/compare-replays) is for two replays. The **Layouts** tab of a
comparison only lists those, and that of a project with one replay lists none of them. **Arc**,
**Block**, **Hairline**, **Arcade**, **Riso**, **Visor** and **Facet** have a version for two replays with
the same name.

A layout for two replays keeps the place, skin and sound of each player, but not the players or their
replays. When you apply it, the groups and tracks named after the players get the names of the players in
your comparison. Names you gave them yourself stay. **Style folders** is not in the tab of a comparison.

## Save your own

<Shot name="layout-presets-save" caption="The dialog for saving a layout, with Choose parts… open" />

Change a project until you like it, then choose **Save current as layout preset…** and type a name. If you
use the name of one of your own layouts, the button changes to **Replace** and the old one is
overwritten.

All of your tracks are saved. If you do not want a track in the layout, delete it before you save.
**Choose parts…** leaves out larger parts, such as the cards or the thumbnail.

| Part                        | What is in it                                                                                   |
| --------------------------- | ----------------------------------------------------------------------------------------------- |
| Scene cards                 | The styles and colours of the cards                                                             |
| Intro, outro, failure & mix | Which cards a new project has and how long they are, their music and transitions, and the mixer |
| Elements & tracks           | The elements with their colours, and your own tracks                                            |
| Skin & gameplay look        | The name of the skin, the cursor size and the like                                              |
| Auto cursor                 | How the cursor of Auto moves                                                                    |
| Video export settings       | The settings of the export dialog                                                               |
| Thumbnail style             | The design of the thumbnail                                                                     |
| YouTube title & description | The two templates                                                                               |

::: details Cut clips, large files, and tracks that are hidden

- If you cut an element at certain moments of the song, the layout keeps those cuts, and they will not
  fit another replay. Save the layout before you make such cuts.
- A track that is hidden when you save is hidden in the layout too.
- Files that are too large are not copied into the layout. The dialog tells you when that happens.
- A horizontal and a vertical layout cannot have the same name.

:::

### The Modified badge

<Shot name="layout-presets-modified" caption="The Modified box above the list" side />

When your project no longer matches its layout, the layout is marked **Modified**, and a box above the list
says what is different.

**Save to layout preset** puts your changes into the layout, and **Save as new…** makes another one. A
layout that comes with the app cannot be changed, so there you always get a new one.

**Revert** goes back to the layout. The lengths, transitions and music of your cards stay as you have
them.

::: details Modified, although you changed nothing

A new version of the app can change one of its layouts. Your older projects stay as they were, so the
layout is marked **Modified** in them until you apply it again.

:::

### The menu of a layout preset

The **…** button of one of your own layouts has **Apply…**, **Rename…**, **Duplicate**, **Export…** and
**Delete**. A deleted layout goes to the trash of your system.

## New projects

A new project starts with the layout you applied last. To always start with the same one, open
**Settings → Playback**, choose it under **New projects start from** and turn off **Follow the last applied
layout preset**. In the **Layouts** tab, that layout has a small icon after its name.

If the layout has a skin or a cursor for Auto, new projects get those as well. Projects you already have
do not change.

::: details When applying a layout does not change this setting

- You only applied some of its parts, or applied it to a vertical project.
- You saved or imported a layout but did not apply it.
- If the layout in the setting is deleted, new projects start with **Default**, and a message says so.

:::

### New vertical versions

When you make a [vertical version](/guide/projects#horizontal-and-vertical-versions), it starts with the
layout under **Settings → Playback → New vertical versions start from**. The default is **The look of the
16:9 project**, which is the vertical form of the layout your project has. If you apply a vertical layout,
it is chosen there in the same way as above.

The skin, the sound and the player still come from the horizontal version.

### New comparisons

A new [comparison of two replays](/guide/compare-replays) starts with the layout under **Settings →
Playback → New comparisons start from**. The default is **The look of new projects**. If new projects
start with **Arc**, **Block**, **Hairline**, **Arcade**, **Riso**, **Visor** or **Facet**, the comparison
gets the version of that layout for two replays, and otherwise it gets **Arc**. The list also has the
horizontal layouts for two replays, the built-in ones and yours.

Applying a layout in the studio never changes this setting. How dark the background is comes from
**Background dim** in the same settings.

### The rules a new project starts with

A layout also has the cards of a new project, how long they are, their music and the volumes in the
mixer. To change them, set them up in a project and save it as a layout. If you delete a card before you
save, new projects do not have it.

::: details The failure effect, and layouts without these rules

- You can only change how long the failure effect is, and the transition after it, in the project of a play
  that failed.
- The layouts that come with the app do not have these rules. New projects then use **Music under the intro
  cards** and **Loudness normalisation** from **Settings → Video export**.

:::

## Share a layout preset

**Export…** in the menu of a layout saves it as an `.ordlayout` file. To use a file from somebody else, drop
it on the **Layouts** tab, or choose **Import layout preset…** there. You see what is in it before you import
it, and it is then listed under **Mine**.

Skins are not in the file, because they belong to the people who made them. Only the name of the skin is
saved. If you do not have it, the app tells you and uses another one.

## Edit one as files

**Style folders** at the bottom of the tab saves a layout as a folder of files that you can edit with a text
editor. See [Make your own style](/guide/style-folders).
