# Elements

The score, the combo and the leaderboard are elements. Your video starts with the ones from its
layout, and you can add others or change how each one looks.

<Shot name="elements-selected" caption="The combo is selected, so the inspector on the right shows its settings" />

## Add an element

<Shot name="elements-tab" caption="The Elements tab" side />

Open the **Elements** tab and drag a row onto the picture. You can also point at a row and press the
**+** that appears. The element gets a new track on the timeline.

The tab only lists elements that your video does not have yet. If you want to write something
yourself, add **Text**.

To hide an element without deleting it, select it and press <kbd>Shift+E</kbd>.

::: details Adding with the keyboard, or onto a track

- Move between the rows with the arrow keys, and press <kbd>Enter</kbd> or <kbd>Space</kbd> to add
  the one you are on. Double-clicking a row adds it too.
- If you drag a row onto a track, the clip goes on that track.
- Your own pictures and videos are in the [Media](/guide/media) tab.

:::

## Change its style

<ShotRow>
<Shot name="elements-board-arc" caption="Arc" />
<Shot name="elements-board-block" caption="Block" />
<Shot name="elements-board-riso" caption="Riso" />
<Shot name="elements-board-visor" caption="Visor" />
</ShotRow>

<Shot name="elements-style-list" caption="The Style section of the combo, with Arc chosen" side />

Select the element, open **Style** in the inspector and click a style in the list. The options of
that style are below the list.

This changes only the clips you have selected. If you want to change several elements of the same
kind together, <kbd>Ctrl</kbd>+click each of them first.

To change the style of the whole video, apply a [layout](/guide/layout-presets) instead.

### Second versions of a style

The elements in this table have a second version of most styles. It is right below the first one in
the list, with a name such as **Arc: Combo track**.

| Version          | Element     | What it shows                                                                         |
| ---------------- | ----------- | ------------------------------------------------------------------------------------- |
| Rank chase       | Leaderboard | How far the player is from the row above and the row below                            |
| Combo track      | Combo       | The combo as a bar that is full at the maximum combo of the beatmap                   |
| Histogram        | Hit error   | A bar chart of all hits so far, from early to late                                    |
| Difficulty badge | Stars       | The star rating on the colour of its difficulty. Hairline does not have this version. |

## Change the colours and fonts

<ShotRow>
<Shot name="elements-accent-before" caption="Arc with its own blue accent colour" />
<Shot name="elements-accent-after" caption="Arc with an orange accent colour" />
</ShotRow>

In the inspector, the swatch next to **Theme** changes the accent colour of the element. The other
colours and the fonts are inside the section, so open it if you want to change those. To give the
whole video a new accent colour, press <kbd>Ctrl+A</kbd> to select every clip before you use the
swatch.

<Shot name="elements-theme" caption="The open Theme section" side />

| Part     | What is in it                                                                   |
| -------- | ------------------------------------------------------------------------------- |
| Based on | The built-in theme that the other settings are copied from                      |
| Colours  | The colours of the accent, the text, the surface, the border and the judgements |
| Type     | The fonts, the letter spacing, and the outline and shadow of the text           |
| Plates   | The plate behind an element or a card, and how round the corners of a card are  |

::: details Grey rows, resets, and clips that keep their colour

- A grey row is one that the current style does not use. It keeps its value in case you change to a
  style that does.
- The name of a setting is in the accent colour once you have changed it, and a reset button appears
  when you point at the row. The button in the heading resets the whole theme.
- When you change the accent colour of every clip, the clips on locked tracks keep theirs, and so do
  the thumbnail and the options that are set to **Custom**.
- If you choose a style from another set, the theme changes with it unless you have edited the
  theme.

:::

## Outline and shadow of the text

<ShotRow>
<Shot name="elements-text-plain" caption="Without either" />
<Shot name="elements-text-outline" caption="Outline at 8 %" />
<Shot name="elements-text-shadow" caption="Shadow at 100 %" />
</ShotRow>

If the text is hard to read over the background, give it an outline or a shadow. The settings are
under **Type** in the **Theme** section.

| Setting                                 | What it does                                                                                                                         |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Text outline                            | The width of the outline, from 0 to 12 % of the letter height. There is no outline at 0.                                             |
| Outline colour                          | The colour of the outline. The arrow next to **Text outline** opens separate settings for the text, accent, muted and other letters. |
| Text shadow                             | The strength of the shadow. There is no shadow at 0.                                                                                 |
| Shadow distance, blur, angle and colour | The arrow next to **Text shadow** opens these. They have no effect while the strength is 0.                                          |

::: details When the outline is missing or in another colour

- Text on a coloured plate or key does not get an outline or a shadow.
- If the outline would be too close to the colour of the letters, the app draws it in black or white.
  The tip of the row tells you when this happens.
- In Hairline and Visor, thin lines without a plate get the outline as well.

:::
