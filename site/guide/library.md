# Library

The library is the first screen. It lists your beatmaps, your replays and your projects, and it is
where you start everything else.

<Shot name="library-overview" caption="The library with a beatmap selected" />

## Tabs

The tabs in the top bar choose what the list shows:

- **Beatmaps**: one item per beatmap set. The difficulties of the selected set are listed in the
  detail panel.
- **Replays**: every replay the app knows, with its player, mods and result. Click a column's heading
  to sort by it.
- **Projects**: the videos you started in the studio (see [Projects](#projects)).

## Sources

Beatmaps and replays come from osu! stable, osu!lazer and the files you imported. Each item is
tagged with where it comes from. A beatmap set found in more than one place is listed once, with the
other sources as fainter labels.

To show only some sources, open **Filters** and choose them under Source. The numbers say how many
sets or replays each source has.

## Search and filters

Type in the search box (press `/` or Ctrl+F to jump to it). It finds beatmaps by title, artist,
difficulty name, mapper and the players of their replays; every word must be found.

You can also type conditions: a key, an operator and a value, without spaces. For example:

```text
ar>9 stars>=6.5 length<2:30 diff="hard rock"
```

The keys are `stars` (or `sr`), `ar`, `cs`, `od`, `hp`, `length` (seconds or `m:ss`), `bpm` and
`diff`. The operators are `>`, `>=`, `<`, `<=`, `=` and `:`.

**Filters** opens the same conditions as sliders and lists. Every active condition shows as a chip
under the search box; its × removes it, and Clear all removes them all. The search box and the panel
are one filter: a change in one is shown in the other.

The arrow keys move through the list: up and down between difficulties, left and right between
sets. Enter plays with Auto.

## Sorting

The Sort menu above the list orders beatmap sets by title, artist, star rating, date added, when
they were last played or how many replays they have. The arrow button next to it reverses the order.
The tab, the sorts and the filter are remembered for the next start.

## The detail panel

Select a beatmap to see its difficulties in the detail panel. Under them:

- **Play best replay** plays the best replay of the selected difficulty, when it has one.
- **Play with Auto** (or Enter) plays the difficulty perfectly. It uses the mods and the cursor
  style chosen in the Auto tab.
- **Music preview** (the switch in the top bar, F3) plays about 10 seconds of the selected
  beatmap's song, again and again, until you select another beatmap or switch it off. It is on by
  default.
- The tabs **Local replays**, **Online leaderboard** and **Auto** show the replays the library has
  for this difficulty, its top scores on the osu! website (needs the
  [osu! API](/guide/getting-started#the-osu-api-optional)), and Auto's settings.

### Auto

Auto has three cursor styles. **Natural** moves like a human player, **lazer** moves like
osu!lazer's Auto, and **Dancer** moves in curves between the objects. In the Auto tab you also choose
the mods Auto plays with (EZ, HD, DT, NC, HT, HR, FL and NF) and, for DT, NC and HT, the speed.
Mods that cannot go together replace each other: EZ and HR, and DT, NC and HT. The
choices are remembered. They are the defaults: a new project takes them when it is made and from
then on keeps its own mods and cursor (see [Playback](/guide/playback#skin-and-cursor)). A difficulty
that already has a project plays with that project's mods; to change those, use **Mods** in the
studio's top bar.

Every object of an Auto play is a 300, and the same settings always give the same play.

### Online leaderboard

The tab shows the top 100 scores of the selected difficulty. The button on each row downloads that
score's replay into the library, and once it is there, plays it. A leaderboard the app already holds
shows at once; otherwise **Load leaderboard** asks the website. This uses part of the 30 requests a
minute the app allows itself.

## Replays

The Replays tab lists every replay. A replay is judged by the rules of the game that recorded it,
osu! stable or osu!lazer, with its mods. A replay whose beatmap is not in the library is listed as
"(Unknown beatmap)" with its MD5 hash, which you can copy. With the osu! API set up,
**Look up on osu!** asks the website which beatmap has that hash and links to its page; download the
beatmap there and import it.

**Open in studio**, in a replay's panel and its "…" menu, plays the replay with the studio open, on
the 16:9 version you edited last, or the 9:16 one when there is no 16:9 version (a new project if there
is none at all). **Make vertical version**, in the same menu, opens the studio and makes the 9:16
version; once the replay has one, the item is **Open vertical version**. A right-click on a
replay opens this menu too. See [Horizontal and vertical versions](/guide/studio#horizontal-and-vertical-versions).

To download a replay from a score link, choose **Import → Paste score link…** and paste the link of
a score on the osu! website. The dialog shows the score and whether the library has its beatmap.

## Projects

When you edit a play in the studio, the work is kept as a project, with several versions of the same
play. The Projects tab groups them by play, the most recent first. A play's header shows how many
versions it has and a button that opens the 16:9 version you edited last (the 9:16 one when there is no
16:9 version); the arrow lists them all. In the list, **9:16** marks a vertical version, and **Last
edited** and **Opens by default** say which version is which.

A version's menu offers **Open**, **Rename…**, **Save a copy as…**, **Export…** (a `.ordproject` file
that moves the project, with its files, to another computer) and **Delete project**. **Import
project…** brings such a file in.

To do something with several projects, tick their boxes, or select rows as in a file list: Ctrl+click
adds one, Shift+click or Shift+↑ / ↓ takes a range, Space ticks the row the keyboard is on and Ctrl+A
takes all. The box of a play selects all its versions listed. Once two or more are selected, a click
anywhere on a row ticks or unticks it and leaves the others as they are; **Clear** or Esc selects
nothing. The line above the list then says how
many are selected and offers **Export…**, which writes each as a `.ordproject` file into one folder
(its dialog chooses, for all of them, whether media files, replays, beatmap sets and kept website data
go along), and **Delete…** (also Del). The versions of a folded play stay selected; those the search hides do
not.

### Two computers, one library

One library can live in a shared folder, such as a network drive or a synced folder, and two
computers can use it. When both computers change the same project at the same time, both copies are
kept. The project keeps what the first computer saved, and the changes of the second become a new
version with “2” after its name, such as “Final cut 2”. A message on the second computer tells you
its name. Both computers need this version of the app or later, because older versions
still write over the other computer's changes. With a synced folder, let it finish syncing before
you open the project on the other computer.

## Deleting

An imported beatmap set or replay can be deleted from its "…" menu, or with Del. It goes to the
system's trash, and a confirmation asks first, unless you turned off
**Settings › Library › Ask before deleting** or ticked **Don't ask again** in it; the same goes for
projects. Deleting a beatmap set keeps its replays; they are
listed as replays without a beatmap until you import the set again. Items from osu! folders cannot
be deleted here.

## Rescan

**Rescan** reads the osu! folders and the library folder again, in full.

The app also checks for changes by itself, and reads only what changed:

- when the window gains focus,
- every 60 seconds while the library is shown.

Use Rescan when something you changed does not show up.
