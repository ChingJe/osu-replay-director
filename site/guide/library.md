# Library

The library lists your beatmaps, your replays and the projects you made in the studio. This is where you
choose what to watch or edit.

<Shot name="library-overview" caption="The library with a beatmap selected" />

## Tabs

| Tab      | What it lists                                                                                           |
| -------- | ------------------------------------------------------------------------------------------------------- |
| Beatmaps | Your beatmap sets. The difficulties of the set you select are next to the list.                         |
| Replays  | Every replay the app knows, with the player, the mods and the result. Click a heading to sort the list. |
| Projects | The videos you started in the studio                                                                    |

## Play a beatmap

Select a beatmap and one of its difficulties.

| To                            | Do this                                                             |
| ----------------------------- | ------------------------------------------------------------------- |
| Watch one of your replays     | Press **Play** next to it, or **Play best replay** for the best one |
| Watch Auto play it            | Press **Play with Auto**                                            |
| See the scores on the website | Open the [**Online leaderboard**](#online-leaderboard) tab          |
| Stop the preview of the song  | Turn off **Music preview** in the top bar                           |

### Auto

In the **Auto** tab you choose the mods Auto plays with and how its cursor moves. With DT, NC and HT you
can also choose the speed.

| Cursor  | How it moves                          |
| ------- | ------------------------------------- |
| Natural | Like a human player                   |
| lazer   | Like Auto in osu!lazer                |
| Dancer  | In curves from one object to the next |

Your choice is used for new projects. If a difficulty already has a project, Auto plays it with the mods
of that project, and you can change them under **Mods** in the top bar of the studio.

### Online leaderboard

This tab has the top 100 scores of the difficulty. It needs the
[osu! API](/guide/getting-started#the-osu-api-optional). If the scores are not there yet, press
**Load leaderboard**. The button on a row downloads the replay of that score into your library, and
plays it once it is there.

## Replays

<Shot name="library-replays" caption="The Replays tab, with the selected replay on the right" />

Each replay is judged by the rules of the game it was recorded in, which is osu! stable or osu!lazer.

**Open in studio** opens the replay for editing. If you want a video for a phone, choose **Make vertical
version** in the **…** menu of the replay. If the replay already has one, it
says **Open vertical version**. Right-clicking the replay opens the same menu.

If you have the link of a score on the osu! website, choose **Import → Paste score link…** to download
its replay.

::: details A replay with an unknown beatmap

If the library does not have the beatmap of a replay, the replay is listed as **(Unknown beatmap)**. With
the osu! API set up, **Look up on osu!** finds the page of the beatmap, where you can download it. Then
import the file. Without the API, you can copy the MD5 hash of the beatmap and look for it yourself.

:::

## Projects

<Shot name="library-projects" caption="The Projects tab" />

The **Projects** tab has one entry for each replay you edited, and the arrow next to it shows its
[versions](/guide/projects#versions). A vertical version is marked **9:16**.

In the menu of a version you can rename it, copy it, delete it, or
[export it](/guide/projects#move-a-project-to-another-computer) for another computer. **Import project…**
adds a project from such a file.

::: details Several projects at once

- Tick their boxes, or press <kbd>Ctrl+A</kbd> to select all of them.
- The box of a replay selects all of its versions in the list.
- **Export…** above the list writes a file for each project into one folder, and **Delete…** deletes
  them.

:::

## Search and filters

The search box is in the top bar. It searches for titles, artists, difficulty names, mappers and the
players of your replays. If you type several words, it lists what matches all of them.

You can also type a condition, such as `ar>9` or `length<2:30`, without spaces. **Filters** has the same
conditions as sliders and lists. The ones in use are shown below the search box, and you can remove each
with its **×**.

| You can write                 | Values                                                                             |
| ----------------------------- | ---------------------------------------------------------------------------------- |
| `stars` or `sr`               | A number                                                                           |
| `ar`, `cs`, `od`, `hp`, `bpm` | A number                                                                           |
| `length`                      | Seconds, or minutes and seconds as `2:30`                                          |
| `diff`                        | The name of the difficulty. Put it in quotes if it has a space: `diff="hard rock"` |
| Between them                  | `>`, `>=`, `<`, `<=`, `=` or `:`                                                   |

## Sorting

The **Sort** menu above the beatmaps sorts them by title, artist, star rating, the date they were added,
when you last played them or how many replays they have. The arrow next to it reverses the order.

## Sources

Beatmaps and replays come from osu! stable, osu!lazer and the files you import, and each of them shows
where it is from. A set that is in both games is listed once. To see only one source, open **Filters** and
choose it under **Source**.

### Two computers, one library

One library can live in a shared folder, such as a network drive or a synced folder, and two
computers can use it. When both computers change the same project at the same time, both copies are
kept. The project keeps what the first computer saved, and the changes of the second become a new
version with “2” after its name, such as “Final cut 2”. A message on the second computer tells you
its name. Both computers need this version of the app or later, because older versions
still write over the other computer's changes. With a synced folder, let it finish syncing before
you open the project on the other computer.

## Deleting

You can delete a beatmap set or a replay that you imported from its **…** menu or with <kbd>Del</kbd>. It
goes to the trash of your system. If you delete a beatmap set, its replays stay in the library.

What is in your osu! folders cannot be deleted here. To delete without being asked each time, turn off
**Ask before deleting** in [Settings](/guide/settings#library).

## Rescan

The app looks for new beatmaps and replays every minute while you are in the library, and also when you
come back to its window. If something is still missing, press **Rescan** to read all folders again.

## Shortcuts

| Key                                              | What it does                         |
| ------------------------------------------------ | ------------------------------------ |
| <kbd>↑</kbd> and <kbd>↓</kbd>                    | The previous or the next difficulty  |
| <kbd>←</kbd> and <kbd>→</kbd>                    | The previous or the next beatmap set |
| <kbd>Enter</kbd>                                 | Plays the difficulty with Auto       |
| <kbd>/</kbd> or <kbd>Ctrl+F</kbd>                | Goes to the search box               |
| <kbd>F3</kbd>                                    | Turns the music preview on or off    |
| <kbd>Ctrl</kbd>+click and <kbd>Shift</kbd>+click | Selects several projects             |
| <kbd>Esc</kbd>                                   | Clears the selection of projects     |

You can change some of them in [Settings](/guide/settings#keyboard-shortcuts).
