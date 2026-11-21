# Privacy

The app runs on your computer and keeps what it makes there. This page says what is stored, where,
and the one place it can connect to.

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

The cache can be deleted at any time; **Settings → Library** also clears parts of it (the API cache
and the temporary files of unfinished exports). **Settings → Library → Location** moves the library
folder for you, copying and checking every file before the old ones are removed.

### Your osu! folders

osu! stable and osu!lazer folders are only read. Nothing in them is created, changed or deleted. The
app does not read the files that hold your account name or login, only what it needs to list
beatmaps, skins and replays. Importing copies a file into the library folder; the original stays
where it was.

## The one connection: the osu! website

The only place the app can connect to is **osu.ppy.sh**, and only after you set up the osu! API:

- the online leaderboard of a beatmap,
- downloading a replay from a score link,
- looking up the beatmap of a replay,
- player avatars.

It sends at most 30 requests a minute and keeps the answers. The client secret is encrypted with your
system's key store; it is never written in clear text. **Settings → osu! API** shows whether the
connection is set up, and **Settings → Privacy** lists the connections the app can make.

Without the osu! API, the app makes no connection at all.

## Links that open in your browser

Some buttons open a page of the osu! website, such as a beatmap's page. They open it in your normal
browser.
