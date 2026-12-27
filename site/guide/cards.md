# Cards

A new video starts with a card about the player and one about the beatmap, and it ends with the
results. Each card is a clip on the timeline, so you can move it, make it longer or delete it.

<ShotRow>
<Shot name="cards-player" caption="The player card" />
<Shot name="cards-beatmap" caption="The beatmap card" />
<Shot name="cards-results" caption="The results card" />
</ShotRow>

To add a card, open the **Media** tab and drag **Player card**, **Beatmap card** or **Results card**
from **Project** onto the timeline. It gets the style of the first card of that kind in your video.

A card has a style, options and a theme like any other [element](/guide/elements#change-its-style).
If some data is missing, the card leaves that part out.

## Player card

The player card shows the cover, the badges, the plays per month and some facts from the profile of
the player. This needs the [osu! API](/guide/getting-started#the-osu-api-optional). Without it, and for
a play by Auto, the card has a title bar with the beatmap that is being played.

In the **Player** section of the inspector you can type over the name, the ranks and the other
values. See [Change the player's data](/guide/elements#change-the-player-s-data).

::: details Badges and plays per month

- Under **Badges** you can remove a badge or add a picture as one.
- Under **Monthly plays** you can change the number for each month. The arrows go to another year.
- What you do not change keeps following the website.

:::

## Beatmap card

The beatmap card shows the CS, AR, OD and HP of the beatmap, its difficulty over time and a row of
facts. If the mods of the replay change one of the values, a white tick marks what it was before.

The **Beatmap** section has **Status**, **Favourites**, **Plays** and **Ranked date**. They come from
the osu! website, and you can type your own. Type the date as `2024-02-29`. The button next to a field
brings back the value of the website.

A vertical beatmap card does not show these four, so it has no **Beatmap** section.

## Results card

A results card counts along with the play below it and shows the final result once the play is over.
You can change that in the inspector.

| Setting      | What it does                                                                                                      |
| ------------ | ----------------------------------------------------------------------------------------------------------------- |
| Source       | **Replay** counts along with the play. **Result** shows the final result from the start.                          |
| Starts at    | The time in the replay the card starts counting from. **Match the play** sets it to the play below the card.      |
| Final result | Writes "Final result" on the card. It is for a card that is set to **Result** and starts before the play is over. |
| Top plays    | Shows the best scores of the player, with this play among them                                                    |
| Credit       | Shows a small "made with osu-replay-director" line in the bottom left corner. It is on for a new card.            |

If you move the card after you have used **Match the play**, press the button again.

### Top plays

The **Top plays** section lists the best scores that the card shows. It works like the
[rows of a leaderboard](/guide/leaderboards#change-a-row): remove the tick of a score to leave it off,
click one to change it, or press **+** to add your own.

::: details How the pp gain is calculated

- The pp that the play adds to the player's total is calculated from the scores in this list, so it
  changes when you leave one off or type another pp. It can be wrong by about 2 pp, because the bonus
  pp for the number of scores is not counted.
- If the style shows the pp gain, you can type your own number in the **Player** section.
- The list belongs to this card and is not saved in a layout.

:::

## How a card leaves

The option **Exit** of a card chooses what happens at the end of its clip. **Fade** makes it
transparent. Each set of styles also has two movements of its own, such as **Slide out** in
Arcade. The cards of a new project use the first of the two. Cards in projects from before version 0.5.0 keep **Fade**. Vertical
beatmap cards do not have this option.

::: details Cards that you cut or that have a transition

- If you cut a card in two and the parts still touch, only the last part leaves. With **Fade**, each part
  fades out at its own end.
- If you trim the last part, the card leaves earlier, and the parts before it can play their animations at
  another speed.
- With one of the two movements, a beatmap card is gone 0.3 seconds before its clip ends and a results
  card 0.6 seconds, so that a transition after it does not cover the movement.

:::

## Behind the card

To make a card easier to read, select it and set **Dim** and **Blur** under **Behind the card**. They
change everything on the tracks below the card for as long as it is shown.

This is useful if the results should cover the end of the play. See
[how to end the video at the playhead](/guide/timeline#start-or-end-the-video-at-the-playhead).

::: details What a new card starts with

- A card from the **Media** tab gets the values of the first card of its kind that uses them, or those
  of its style. In Arc that is a **Dim** of 70 % and a **Blur** of 28 px.
- The cards of a new horizontal video have neither. The results of a new vertical one have a **Blur**
  of 10 px, so that you can still see the play.
- After a failed play, the results have a background of their own, and that is what gets dimmed and
  blurred.

:::
