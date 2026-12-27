# Skin and gameplay

Every playfield clip has its own skin, so two plays in one video can look different. A new project
uses the skin and the other values from **Settings → Playback**. If you change those settings later, the
projects you already have stay as they are.

## Choose the skin

<Shot name="skin-section" caption="The Skin & gameplay section of a playfield clip" side />

Select the playfield clip and choose a skin under **Skin & gameplay** in the inspector. The hit sounds
change with it, because the clip of the game sound is linked to it.

To change the skin of the whole video, use the **Skin** menu in the top bar. It changes every clip
that has a skin and is not on a locked track.

The elements of the skin, such as its score and combo, are clips with a **Skin** of their own. They
keep it when you change the playfield. If you want them to match, select them together with the
playfield before you choose.

::: details Linked sound, and how many skins fit in a video

- To use the picture of one skin with the hit sounds of another, hold <kbd>Alt</kbd> and click the
  playfield clip, which selects it without its sound. You can also separate the two with **Link**, the
  chain above the timeline.
- A failure effect has a skin too, and its sound follows it.
- The **Skin** menu also changes the [mod icons](#mod-icons) of clips that take them from a skin.
- A video can use up to four skins in all. Using the same skin with and without the skin or
  the colours of the beatmap counts as two.

:::

## Change how the play looks

| Setting                  | What it does                                                                  |
| ------------------------ | ----------------------------------------------------------------------------- |
| Cursor size              | How large the cursor is, compared to the one of the skin                      |
| Follow circle size       | Makes the cursor smaller on beatmaps with small circles, as osu! does         |
| Show 300s                | Draws the 300 judgements, which osu! normally hides                           |
| Ignore beatmap skin      | Uses your skin where the beatmap has pictures of its own                      |
| Ignore beatmap colours   | Uses the combo colours of your skin                                           |
| Ignore beatmap hitsounds | Plays the hit sounds of your skin. This one is on the clip of the game sound. |

The button in the heading of **Skin & gameplay** sets the skin and the values of the playfield clip back to what
a new project starts with.

## Background

Select the **Background** clip on the timeline to change the picture behind the play.

| Setting       | What it does                                                                                                                                                   |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dim           | How dark the picture is                                                                                                                                        |
| Blur          | How blurred it is                                                                                                                                              |
| Follow cursor | How far the picture moves to the side the cursor is on, from 0 to 10 %. It is enlarged a little for this. A picture that moves makes the exported file larger. |

There is a background clip under each card as well. If you select several of them, you change them together.

::: details The background of a card, and storyboards

- The background under a card is linked to it. Hold <kbd>Alt</kbd> and click it to select it alone.
- A storyboard clip only has **Dim**. That is also the only setting if you select storyboard and background
  clips together.

:::

## Mods

The **Mods** element writes the mods of the play, and the speed next to them when it is not the usual
one. Add it from the **Elements** tab. It shows nothing for a play without mods.

Leaderboards and cards show mods as well. If one of them has the option **Show mods**, you can turn
them off there.

::: details Applying a layout, and long rows

- The layouts that come with the app do not have a **Mods** element, so applying one of them removes
  yours. Save your own [layout](/guide/layout-presets#save-your-own) if you want to keep it.
- **Align** decides which side the row stays at when it gets longer. A row that does not fit is drawn
  smaller.

:::

### Mod icons

If your skin has icons for the mods, you can use them in place of the text. Select a leaderboard, a
card or the **Mods** element and choose the skin under **Mod icons**. **Text badges** goes back to the
text.

::: details When a mod is still shown as text

- The skin has no icon for that mod. The skins that come with the app have no mod icons.
- The mod has its own speed written into its name, such as `DT(1.3x)` on a card. Elements that write the
  speed next to the mods keep the icon.
- The app only uses mod icons made for osu! stable, such as `selection-mod-hidden`.

:::

## Storyboard

To show the storyboard of the beatmap, drag it from **Project** in the **Media** tab onto the timeline.
The parts that belong in front of the hit objects get a clip of their own above the playfield, and the
sounds get one on a sound track. The clips are linked, so they move together.

Each picture clip has a **Dim** and a **Frame**. With **Frame** you can choose the 4:3 part, the 16:9
part or what the beatmap asks for.

::: details Backgrounds, skins, and storyboards that react to the play

- If the storyboard draws the background itself, you do not see the **Background** clip below it, as in
  the game.
- Some storyboards use pictures of the skin. Their clips have a **Skin** and **Ignore beatmap skin**.
- A storyboard can react to hits, or to whether the player is passing. The app takes that from the
  replay.

:::

## When a skin is missing

If the folder of a skin cannot be read, for example because its drive is not connected, the studio
uses the default skin and says so. Your choice is kept, and the skin is used again when the folder is
back. Before you export, the app asks if you want to go on without it.

If a skin was deleted, its clips change to the default skin. <kbd>Ctrl+Z</kbd> undoes that.
