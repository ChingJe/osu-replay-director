# Compare two replays

Two replays of the same difficulty can play side by side in one video, and the video compares their pp
or their score as they play. The comparison is another version of the first replay, so the video you
already have of that replay does not change.

## Start a comparison

::: steps

1. In the library, open the **…** menu of a replay, or right-click the replay, and choose **Compare
   with…**.
2. The dialog lists the other replays of this difficulty in your library. Click the one to put next to
   it. If it is not there, add it with **Choose files…** or **Paste score link…**.
3. Press **Create**. The comparison opens in the studio, and its name ends with the other player's name,
   such as "(vs Mia K.)".

:::

**Compare two…** in the **Local replays** tab starts from the replay at the top of the list. It is there
when the difficulty has two or more replays in your library. In the studio, **Compare with…** is in the
menu of the project's name. A project with one replay has it in the top bar too, if the window is wide.

A new comparison has the layout chosen under
[New comparisons start from](/guide/layout-presets#new-comparisons).

## In the studio

When nothing is selected, the **Project** panel has a **Replays** section. It says who is on the left and
who is on the right. Each player has a group of tracks with their name.

To show the other player in one clip, select the clip and choose the player under **Player** in the
inspector. The clip keeps its place and its style.

- A comparison starts with a card that shows both players, and it ends with a results card of the two.
  There is no player card.
- **9:16** in the top bar makes a vertical version, with the left player at the top.
- A comparison always opens in the studio, because the playback screen shows one replay at a time. So
  **Playback view** is greyed out, and leaving the studio takes you back to the library.

## Change a player

In the **Replays** section, press **Change** with the name of the second player, such as **Change Mia
K.…**. The same dialog opens, and **Change** puts the replay you choose in place of the second one.

The places, styles, skins and sounds stay as they were. The clips of that player move to fit the length of
the new replay, and the cards at the end move with them. Groups and tracks named after the old player get
the new name, unless you renamed them. If the name of the project still ends with "(vs" and the old
player's name, the new player's name takes its place, also when "(Vertical)" comes after it. A name you
changed yourself stays. <kbd>Ctrl+Z</kbd> takes back the whole change, the name too.

The first player cannot be changed. To put another replay first, start a new comparison from that replay.

## Swap sides

**Swap sides** in the **Replays** section puts each player where the other one was. What you moved,
resized or cropped is mirrored as well, but nothing is drawn the other way round. Tracks, skins and
sounds stay with their player, and swapping again brings back what you had.

If one of the clips that would move is on a locked track, nothing is swapped.

The **Comparison** element and the cards of two players also have a **Left** option (**Top** in a
vertical video), which says whose play is on that side. **Swap sides** changes it with the rest.

## Skin and sound of each player

Under the name of each player, the **Replays** section has a **Skin** row. It changes the skin of every clip
of that player: the gameplay, the game sound, the failure effect and the elements drawn with the skin.
The **Skin** menu in the top bar still changes every clip of both players. Clips on locked tracks keep
their skin.

The song plays once, with the game sound of the first player. The game sound of the second player starts
with **Music** and **Hit sounds** at -60 dB and **Effects** at 0 dB. So you hear the combo breaks of both
players, but the song and the hitsounds of one. To change that, select the game sound clip and set the
three rows in the inspector. Each player also has a track in the [Mixer](/guide/studio#mixer).

## Compare pp or score

The **Comparison** element between the two playfields shows the pp of both players. The one who leads is
brighter, and the gap is written too.

To compare the score instead, select the **Comparison** clip and set **Compare** to **Score**. The results
card has the same option. With the score, neither side leads while the gap is under 1,000, except on the
results card. Each clip keeps its own choice, also when you change its style.

If you deleted the element, add **Comparison** again from the **Elements** tab. The tab lists it only in a
video of two replays.

::: details How the score is counted

- The score is out of a million, as osu!lazer counts it, for stable replays too. So it is the same
  measure for both players, but it can differ from the score the game or the website showed.
- Both replays are counted with the mod multipliers of today. Mods can take the score above a million.
- The **Score** element and the cards of one replay still show the score the game gave.

:::

## When a player fails

When one player fails, their half of the picture flashes red and stays dark. The song does not slow
down, and the other player goes on. The numbers of the player who failed stop where they were, and
`Failed` is written next to them with the time in the beatmap, such as `Failed 1:24`. If both fail, their
names and numbers stay on screen until the last failure effect ends.

On the results card, the player who failed has the pp of the moment they failed, and the one who finished
wins. If both fail, there is no winner.

## What cannot be compared

The dialog greys out a replay that cannot be compared, and its row says why:

| On the row                       | Why                                                          |
| -------------------------------- | ------------------------------------------------------------ |
| `This replay`                    | It is the replay you compare with.                           |
| `1.5× · this play is 1.0×`       | It has another speed. Both replays need the same one.        |
| `Another version of the beatmap` | The two were played on different versions of the difficulty. |

If no replay can be used, the dialog says `No replay to compare with` and which speed you need.

A comparison has two replays. Auto cannot be one of them, and the studio of an Auto video has no
**Compare with…**.

::: details What works only with one replay

- The playback screen, and the **Style folders** of the **Layouts** tab.
- The player card.
- A replay given to the [command line](/guide/command-line), which makes the video of that replay on its
  own. To export a comparison from there, save a [job file](/guide/command-line#job-files) in the export
  dialog and use that.
- Versions before 0.5.0 of the app cannot open a comparison, and they do not change its file.

:::
