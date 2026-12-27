# Leaderboards

A leaderboard lists other scores on the beatmap next to the score of your replay, and your row moves
up as the play goes on. Select the leaderboard in the studio to change which scores it lists and what
each row says.

## Where the scores come from

<Shot name="leaderboards-data" caption="The Data section of a leaderboard" side />

Open **Data** in the inspector and choose one of these under **Scores from**.

| Scores from   | What the leaderboard lists                                                                                   |
| ------------- | ------------------------------------------------------------------------------------------------------------ |
| Website       | The leaderboard on the osu! website. This needs the [osu! API](/guide/getting-started#the-osu-api-optional). |
| Local replays | The replays of this difficulty in your library, from any player                                              |
| Both          | The scores of the website and your local replays together                                                    |

If you have not chosen, a leaderboard uses the website when the osu! API is set up and your local
replays when it is not.

::: details More about local replays

- The replay you are editing is not listed twice, and neither is a replay whose score is already in
  the list from the website.
- A replay file has no profile picture. You can add one to its [row](#change-a-row).
- If the leaderboard is sorted by score, it only lists local replays from the same game, because the
  scores of stable and lazer cannot be compared.

:::

## Which scores are listed

| Setting          | What it does                                                                                                                         |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Order            | Sorts by **PP** or by **Score**. New leaderboards use PP, which can compare plays from stable and lazer.                             |
| Leaderboard size | The first 50 or the first 100 scores. If your play is below all of them, its row has no place.                                       |
| Mods             | **Global** lists every score, **Same as replay** only the ones with the mods of the replay, and **Custom** the combinations you add. |

On loved and qualified beatmaps the website gives no pp, so the leaderboard is sorted by score there
whatever you choose. It says **Sorted by score** at the bottom.

These settings are also in the **Data** section of a results card, of the thumbnail and of a text with
`{rank}`, where they decide which place is shown. Each clip has its own. If you want several to agree,
select them together before you change something.

::: details When Data is grey, and requests to the website

- **Data** is grey on a results card that shows no place. That happens when the card's **Top plays**
  option is off, when the play is by Auto and when the play failed.
- With **Custom**, each combination of mods is asked for once with HD and once without. The section
  shows how many requests to the website that takes. **Order** and **Leaderboard size** do not need
  another request.
- The leaderboard is also sorted by score when the pp of your play cannot be calculated.

:::

## Follow the player

The leaderboard only has room for some of the scores. When **List** is set to **Follow player**, it
scrolls as you pass other scores, so your row stays in view. **Fixed top** always shows the first rows
of the list.

| Setting         | What it does                                                                                                  |
| --------------- | ------------------------------------------------------------------------------------------------------------- |
| Player position | Where your row stays while there are scores above it: at the bottom, second from the bottom, or in the middle |
| Scroll time     | How long it takes to scroll a few places. A longer jump takes up to three times as long.                      |
| Other rows      | How visible the rows of the other players are                                                                 |

If your score is lower than all of the 50 or 100 on the list, your row shows `—` as its place, with
three dots above it.

## Change a row

<Shot name="leaderboards-rows" caption="The Rows section, with one row selected" side />

The **Rows** section lists every score on the leaderboard. Remove the tick of a row to leave it off.

Click a row in the list or in the picture to change its name, picture, mods or any of its other
values. The leaderboard is sorted by what you type, so a row with another pp or score moves to its new
place. The button next to a field brings back the original value.

To add a row of your own, press **+**. It starts with the values your play has at the end.

::: details Your own row, grey fields, and what is saved

- Your play is always listed and cannot be changed here. Its name and picture are in the **Player**
  section.
- Your score on the website that is this replay is marked `= replay` and left off, so that you are not
  listed twice.
- A grey field is one that the current style does not show.
- **Select the rows with the same name** selects all the scores of one player.
- The changes belong to this leaderboard. They are not saved in a layout. If you split the clip, both
  halves keep them.
- Numbers can be typed as `98.12%`, `1,412x` and `1,000,000`, or without the signs. No mods is `NM`.

:::

If the website has no scores for the beatmap, the leaderboard shows your play and the rows you add.

## Players and pictures

The **Player** section has the name, picture, country, ranks and other profile values of whoever
played. They come from the replay and the website, and you can type over each of them. The button with a
person fills them in from a player the app has looked up before. It does not need a connection.

Pictures of players can be PNG, JPEG, WebP or GIF files. A moving GIF starts together with its clip.
