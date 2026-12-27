# Thumbnail and YouTube text

The studio can also make a thumbnail for your video, and a title and description that already have the
beatmap and the result in them. Choose **Thumbnail** at the top of the studio to open the editor.

## Make a thumbnail

<Shot name="thumbnail-editor" caption="The thumbnail editor" />

1. Choose a style on the left. It draws the background and the text of the thumbnail.
2. To change the options of the style, click a part of the picture that has none of your
   layers. They are in the
   **Properties** tab on the right.
3. Choose an **Export size** and press **Export PNG**.

**Accent** above the picture changes the accent colour. The other colours and the fonts are under
**Theme** in **Properties**. The thumbnail has its own theme, so this does not change the video.

To save the thumbnail together with the video, turn on
[YouTube files](/guide/export#thumbnail-and-text-beside-the-video) when you export.

## Add your own layers

Under **Add** you can place a text, an image, a rectangle, a badge or the mods on the thumbnail. Drag a
layer to move it, and double-click a text to edit it. Your layers stay when you choose another style.

An image can be a picture of the project or a file from your disk. To use a frame of your video, press
**Save frame** above the [monitor](/guide/studio#save-a-frame) and then **Use in thumbnail**.

| To                                            | Do this                               |
| --------------------------------------------- | ------------------------------------- |
| Place a layer freely, without snapping        | Turn off **Snap** above the thumbnail |
| Change the order, duplicate, hide or reset it | Right-click it                        |
| Delete it                                     | <kbd>Del</kbd>, or right-click it     |

::: details A badge that is not drawn, and Asian fonts

- A badge is only drawn when it is true. An **FC** badge on a play with a miss has a dashed frame in the
  editor and is not in the PNG. **Export preview** hides everything that is only in the editor.
- Chinese, Japanese and Korean text uses the fonts of your system, so it can look different on another
  computer.

:::

## Change the text and the numbers

The **Data** tab lists the values of your replay that the thumbnail uses. If you type another value
there, it changes in the style and in your own texts. The button with a person fills in the name, picture
and country of [a player you looked up before](/guide/elements#use-a-player-you-looked-up-before).

The styles that come with the app write a sentence at the bottom, which starts with your place on the
leaderboard. To change it, write your own `{caption}` in the **Data** tab. Words in braces, such as `{FL}`, are drawn in the
accent colour.

::: details Mods and the country on the thumbnail

- **Mods size** in **Properties** sets how high the row of mods is.
- **Mod icons** above the picture uses the icons of a skin. A mod without an icon stays a text badge.
- **Shown as** below the country draws it as a flag or writes its code.

:::

## YouTube title and description

The **YouTube** tab has a template for the title and one for the description. Tokens such as `{player}`
and `{title}` are replaced with the data of your replay. Click a token to add it to the field you typed
in last.

When you are done, press **Copy title** and **Copy description** and paste them in YouTube Studio. The
counters show when a text is too long for YouTube.

| You can write | What it becomes                                                                                           |
| ------------- | --------------------------------------------------------------------------------------------------------- |
| `{pp}`        | The value, here the pp of the play                                                                        |
| `{status}`    | `FC`, `FAILED` or the number of misses                                                                    |
| `{? {pp}pp?}` | The part between `{?` and `?}`. It is left out when the value is not known, for example on a failed play. |

The templates are also used for the next video. The default description ends with a link to this app,
which you can delete.

## Use the design again

**Save as thumbnail style** saves the design in a [layout](/guide/layout-presets), so you can use it for
another replay. The style, its options, your layers and the two YouTube templates are saved. What you
typed in the **Data** tab is not.
