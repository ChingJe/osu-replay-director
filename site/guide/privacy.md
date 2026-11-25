# Privacy

The app runs on your computer and keeps what it makes there. This page says what is stored, where,
and the places it can connect to.

## No telemetry

The app has no analytics, no tracking and no crash reporter. There is nothing to opt out of. Your
replays, beatmaps, skins and the videos you make are never uploaded.

## What is stored and where

| What                                                                                                                                                  | Where                                                                          |
| ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Imported beatmaps, skins and replays, projects, media you added, layout presets, the settings that follow the library                                 | The **library folder**                                                         |
| What can be made again: the index of your osu! installations, osu! API answers and profile pictures, computed pp and star ratings, unfinished exports | The **cache folder**                                                           |
| The settings of this computer                                                                                                                         | The application's own settings folder                                          |
| Exported videos and thumbnails                                                                                                                        | The folder you chose (by default, `osu-replay-director` in your Videos folder) |
| The osu! API client secret                                                                                                                            | Your system's keychain                                                         |

**Settings → General** shows the library and cache folders and opens them. On Windows the library is
under `%LOCALAPPDATA%\osu-replay-director\library` and the cache under
`%LOCALAPPDATA%\osu-replay-director\cache`. On Linux they are under `$XDG_DATA_HOME` and
`$XDG_CACHE_HOME` (by default `~/.local/share/osu-replay-director/library` and
`~/.cache/osu-replay-director`).

The cache can be deleted at any time. **Settings → Library** has two rows for this:

- **Disk usage** shows how much space the app's own files take (beatmap sets, skins, replays, the API
  cache and temporary export files; your osu! folders are not counted). **Clear temporary files**
  deletes the temporary files of unfinished exports, and **Clear API cache** deletes the saved osu!
  API answers and pictures. Nothing else is touched, and each button is off when there is nothing to
  clear.
- **Library location** shows where the library folder is. **Change…** moves it to another folder,
  copying and checking every file before the old ones are removed; if anything fails, the files stay
  where they were. **Open folder** shows it in your file manager, and **Reset to default** moves it
  back.

### Your osu! folders

osu! stable and osu!lazer folders are only read. Nothing in them is created, changed or deleted. The
app does not read the files that hold your account name or login, only what it needs to list
beatmaps, skins and replays. Importing copies a file into the library folder; the original stays
where it was.

## The connections the app can make

There are two, and each has a switch.

### The osu! website

The app can connect to the osu! website (**osu.ppy.sh**, and its image hosts **a.ppy.sh** and
**assets.ppy.sh**), and only after you set up the osu! API:

- the online leaderboard of a beatmap,
- downloading a replay from a score link,
- looking up the beatmap of a replay,
- a player's profile and best scores,
- the pictures the cards show: profile pictures, profile covers, badges and the covers of beatmaps.

It sends at most 30 requests a minute to the API and keeps the answers. The pictures are plain
downloads from the image hosts: they need no login, do not count towards that limit, and are kept
in the cache folder. The client secret is encrypted with your
system's key store; it is never written in clear text. **Settings → osu! API** shows whether the
connection is set up, and **Settings → Privacy** lists the connections the app can make.

### GitHub: the update check

When the app starts, at most once a day, it asks **api.github.com** for the newest release of this
project and tells you when a newer version exists. Nothing is downloaded or installed, and GitHub
sees your IP address as any website does. Turn it off with **Check for updates** in
[Settings → General](/guide/settings#general).

With the osu! API not set up and **Check for updates** off, the app makes no connection at all.

## Links that open in your browser

Some buttons open a page of the osu! website, such as a beatmap's page. They open it in your normal
browser.
