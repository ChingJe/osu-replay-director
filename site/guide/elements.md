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

To hide an element without deleting it, select it and turn off **Enable** in the inspector.

::: details Other ways to add one

- You can also double-click a row.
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
kind together, drag a box around their clips on the [timeline](/guide/timeline#select-clips) first.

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

::: details Grey rows, resets, Riso and Facet, and clips that keep their colour

- A grey row is one that the current style does not use. It keeps its value in case you change to a
  style that does.
- The name of a setting is in the accent colour once you have changed it, and a reset button appears
  when you point at the row. The button in the heading resets the whole theme.
- When you change the accent colour of every clip, the clips on locked tracks keep theirs, and so do
  the thumbnail and the options that are set to **Custom**.
- If you choose a style from another set, the theme changes with it unless you have edited the
  theme.
- The Riso styles are on cool grey paper. For the cream paper of earlier versions, choose **Riso cream**
  under **Based on**. Projects that already had it keep it.
- The option **Gem facets** of Facet gives the pp, the leaderboard and the results card cut faces like a
  gem. It is off in projects from before version 0.5.0.

:::

## Change the player's data

A player card, a results card, the player info and other clips that show the player have a **Player**
section in the inspector. It has the name, picture, country, ranks and the other values that the style
shows. They come from the replay and the osu! website, and you can type over each of them.

To use another picture, press **Choose…**. The × next to it (**No picture**) takes the
picture away. The style then draws the first letter of the name or leaves the frame empty. The button at the end of a row
brings back the original value, and the one in the heading does that for the whole section.

::: details Ranks, and what a layout keeps

- You can type numbers with or without their signs, such as `#1,234` or `98.71%`. Type `none` to show no
  rank.
- These values belong to the clip and are not saved in a layout.

:::

### Every clip at once

To change the player in the whole video, right-click a clip on the timeline and choose **Select Clips
That Show the Player**. What you type then goes to all of them.

### The country as a flag

The country in the player info, on a player card or on a thumbnail is drawn as a flag. If you want the two letters
instead, set **Shown as** to **Code**. The Hairline styles start with the code. A country that has no
flag is always written as its code, and so are the ones in projects from before version 0.5.0 until you
change it.

### Use a player you looked up before

The button with a person in the heading of the **Player** section lists the players the app has looked
up before. Pick one, and the name, country, pictures and profile values go into the clips you have
selected. This does not need a connection. The place and the pp gain stay, because they belong to this
play.

### Move and zoom a picture

If you chose a picture yourself, you can move it in its frame. Select the clip, drag the picture on
the monitor and turn the wheel over it to zoom. You can also do this on the small picture in the
inspector. **Reset framing** centres it and fills the frame again.

## The character

The **Character** element is a small figure at a desk that plays along with the replay. The pen or the
mouse follows the cursor, and the other hand presses the keys.

Open the **Elements** tab and drag **Character** onto the picture. No built-in layout has it, so if you
apply one, the character is removed. A layout you save yourself keeps it. Exports take longer with the
character in the video.

::: details Why the pen or the mouse goes the other way, and plays without keys

- The character faces you, so its right is your left. When the cursor goes right, the pen or the
  mouse goes to the left of the picture, and when the cursor goes up, it comes toward you.
- In fast alternating presses the hand stays near the middle and leans toward the key that is down.
- A stable play with Relax has no keys, so that hand rests.
- If the cursor leaves the playfield, the pen or the mouse waits at the edge of its area.

:::

### Ink and Horns

Select the character, open **Style** in the inspector and click **Ink** or **Horns**. The colours you can
change are below the list.

| Style | Who it is         | Its own colours                                      |
| ----- | ----------------- | ---------------------------------------------------- |
| Ink   | A black cat       | Body, outline, eyes and paws                         |
| Horns | A girl with horns | Hair, the inside of the hair, eyes, jacket and horns |

Both also have the colours of the desk, the keys, a pressed key, the tablet with its pen and the mouse with
its pad. If you change to the other style, all colours and **Device** go back to the defaults of that style.

### Tablet or mouse

The character starts with a tablet and a pen. To give it a mouse, select it and set **Device** to **Mouse**
in the inspector. The character stays where it is and keeps its colours.

The colours of the device that is not on the desk are grey in the inspector. They are kept, so the tablet
looks the same when you go back to **Tablet**.

If a stable replay was played with the mouse buttons alone, the character clicks with the mouse and the
other hand rests. In all other stable replays the other hand presses the keys. It does so in every lazer
replay too, because lazer does not record whether a key or a mouse button was pressed.

### Your own character

Horns is drawn from pictures that you can replace with your own.

::: steps

1. Select the character, press the **+** next to **Style** in the inspector and choose **New style folder…**.
2. Under **Start from**, choose **Horns**. Then press **Create folder** and pick an empty folder.
3. Open `style.json` in that folder with a text editor. Near the top, change `"id"` from
   `"mine:character.horns"` to one of your own, such as `"mine:character.kip"`, and save the file.
4. Draw your pictures and save them in `images` in that folder, with the name and size of the ones they
   replace.

:::

It can take the studio about ten seconds to show a picture you saved. Only the pictures of the style can be
in the folder, so keep the file of your drawing program somewhere else.

#### Why it needs its own id

Every folder made from Horns starts with the same id. If you install a style, it replaces the one with the
same id, also in your projects, so your second character would replace the first.

Keep `:character.` in the id. After it you can use small letters, digits and hyphens. If you want to share
the character, put your name, also in small letters, in the place of `mine`.

#### Which pictures to draw

Horns has 29 pictures, but the eight with a yellow border are enough for a character of your own.

<Shot name="elements-character-pictures" caption="The pictures of Horns, with the eight to draw in yellow" />

| Picture      | What to draw in it                                                                                                                    |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| `back-hair`  | The hair behind the head                                                                                                              |
| `body-fixed` | The neck and the clothes, down to about 1500 pixels from the top. Further down they show below the desk.                              |
| `eye-white`  | The white of the eyes, a little larger than the holes in the face                                                                     |
| `iris-fixed` | The coloured part of the eyes, which moves a little                                                                                   |
| `face`       | The face with the mouth, and with two transparent holes for the eyes                                                                  |
| `lashes`     | The lashes and eyebrows. The hair in front of them lets them show through a little.                                                   |
| `shut`       | The closed eyes and the eyebrows for when the character blinks, because `lashes` is not shown then. They have to cover the open eyes. |
| `front-hair` | The hair in front of the face, and anything on the head such as a hat or a pair of ears                                               |

Draw the lines and the shadows of each part in the same picture. For the other 21 pictures, save one
fully transparent picture of 1600 × 1829 pixels under each of their names. If you delete one instead, the
studio reports a missing file.

#### Show the hair in your own colours

The app multiplies `back-hair` and `front-hair` by the **Hair** colour, which is almost black, so blond
hair becomes black too. With white, it shows the pictures as you drew them.

::: steps

1. Open `style.json` in a text editor and find `"key": "hair"` near the top.
2. Change the `"default"` below it to `"#ffffff"` and save the file.

:::

You can also choose white for **Hair** in the inspector, but that is only for this clip. If you share the
style, others get the colour in `style.json`.

#### Arms and sleeves

The arms and the desk are shapes in `style.json`, so there are no pictures of them. To give the arms the
colours of your character, change these in `style.json`:

| Part                        | What to change                                       |
| --------------------------- | ---------------------------------------------------- |
| Sleeves                     | The `"default"` below `"key": "jacket"`              |
| Trim at the end of a sleeve | The `"default"` below `"key": "inside"`              |
| Skin                        | Replace every `#fdf0ea` with the colour of your skin |
| Shadow on the skin          | Replace every `#f0bdb6`                              |
| Lines of the arms           | Replace every `#7b3d4d`                              |

The app makes the shadows on the sleeves from their colour and a dark blue, so they look brown on an orange
sleeve.

#### Where the parts meet

Count these places in pixels from the top left corner of a picture:

| Place                                         | Across | Down |
| --------------------------------------------- | ------ | ---- |
| Neck, which the head turns around             | 789    | 1074 |
| Shoulder of the arm with the pen or the mouse | 662    | 1196 |
| Shoulder of the arm on the keys               | 891    | 1241 |

The head can be larger or smaller than the one of Horns if its chin covers the neck. In the video the head
is about 65 pixels lower than in the pictures, so there is a gap when you lay them on top of each other.

The head turns and the body sways. Continue the neck up behind the chin, and the clothes to under both
sleeves, so that no gap opens.

::: details If a part is too large or in the wrong place

Your drawing program has probably cut off the transparent border when it saved the picture. Turn off
trimming when you export, so that every picture is 1600 × 1829 pixels.

:::

#### Name it and share it

The name, the author, the description and the licence are at the top of `style.json`. Change them before you
share the style, because others see them when they install it. The `license` is `MIT` at first, which lets
everyone use and change your pictures. If you do not want that, write something else there, such as
`All rights reserved`.

Then press **Save as…** in the inspector to make an `.ordstyle` file.

[Make your own style](/guide/style-folders) explains the folder and the rest of `style.json`.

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
