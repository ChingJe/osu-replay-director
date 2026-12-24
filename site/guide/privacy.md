# Privacy

The app runs on your computer and keeps what it makes there.

## No telemetry

The app has no analytics, no tracking and no crash reporter. There is nothing to opt out of. Your
replays, beatmaps, skins and the videos you make are never uploaded.

## What is stored and where

| What                                                                                                                                                  | Where                                                                          |
| ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Imported beatmaps, skins and replays, projects, media you added, layout presets, the settings that follow the library, website data kept in projects  | The **library folder**                                                         |
| What can be made again: the index of your osu! installations, osu! API answers and profile pictures, computed pp and star ratings, unfinished exports | The **cache folder**                                                           |
| The settings of this computer, and the application's log                                                                                              | The **settings folder**                                                        |
| Exported videos and thumbnails                                                                                                                        | The folder you chose (by default, `osu-replay-director` in your Videos folder) |
| The osu! API client id and, encrypted by your system's keychain, its secret                                                                           | The **settings folder**                                                        |

**Settings → General** shows the library and cache folders and opens them. On Windows the library is
under `%LOCALAPPDATA%\osu-replay-director\library` and the cache under
`%LOCALAPPDATA%\osu-replay-director\cache`. On Linux they are under `$XDG_DATA_HOME` and
`$XDG_CACHE_HOME` (by default `~/.local/share/osu-replay-director/library` and
`~/.cache/osu-replay-director`).

The settings folder is `%APPDATA%\osu-replay-director` on Windows and `$XDG_CONFIG_HOME/osu-replay-director`
on Linux (by default `~/.config/osu-replay-director`). It also holds the application's log (its
`logs` subfolder) and the files the app's window engine keeps, such as its caches.

The cache can be deleted at any time. **Settings → Library** has two rows for this:

- **Disk usage** shows how much space the app's own files take (beatmap sets, skins, replays, the API
  cache and temporary export files; your osu! folders are not counted). **Clear temporary files**
  deletes the temporary files of unfinished exports, and **Clear API cache** deletes the saved osu!
  API answers and pictures. Nothing else is touched, and each button is off when there is nothing to
  clear.
- **Library location** shows where the library folder is. **Change…** moves it to another folder,
  copying and checking every file before the old ones are removed; if anything fails, the files stay
  where they were. **Open folder** shows it in your file manager, and **Reset to default** moves it
  back. Other files in the default folder stay as they are; only something there whose name the
  library needs, such as a `songs` folder, has to be moved or renamed first, and the message says
  which.

### Website data kept in a project

**Keep as it is**, under **Website data** in the studio's **Project** panel, saves what the osu!
website has told about the play: the beatmap, the player, their best scores and the leaderboards.
A leaderboard is saved whole, with the name, score and avatar of every player on it, also of those
the video does not show. The data is saved in the project and its pictures in the library folder,
and **Clear API cache** leaves both.

A project file (`.ordproject`) you export can carry them to whoever you give it to. To leave them
out, untick **Website data** in the export dialog: the file then has none of the kept data and none
of its pictures. Some things belong to the project itself and go with the file either way:

- The name of who played the replay, whether or not the replay is ticked.
- The number of the score of a leaderboard row you hid or changed. With that number its player can
  be looked up on the osu! website.
- Names and scores you typed or filled in. A picture you filled in from a player is one of the
  project's pictures: its file name, which has the player's name, is in the file even when the
  picture is not ticked.

### Removing the app and its data

The app has no uninstaller. To remove it completely:

1. Delete the folder you extracted the app to.
2. Delete the library folder, if you moved it (**Settings → Library** shows where it is; do this
   before step 3, which forgets the place). The default one is deleted with the folder in step 3.
3. Delete the app's data folders:

|                   | Windows                              | Linux                                                                   |
| ----------------- | ------------------------------------ | ----------------------------------------------------------------------- |
| Settings folder   | `%APPDATA%\osu-replay-director`      | `~/.config/osu-replay-director`                                         |
| Library and cache | `%LOCALAPPDATA%\osu-replay-director` | `~/.local/share/osu-replay-director` and `~/.cache/osu-replay-director` |

On Linux, use `$XDG_CONFIG_HOME`, `$XDG_DATA_HOME` and `$XDG_CACHE_HOME` instead of the `~/…`
parts if you set them. The library holds your imported files, projects and layout presets, so
this cannot be undone.

The folder of exported videos is yours to keep or delete (it is `osu-replay-director` in your Videos
folder unless you chose another). Your osu! folders are never written to, so nothing there needs
cleaning.

To start again from a clean state but keep the app, delete only the three data folders (and the
moved library, as in step 2). The next start has no settings and an empty library: if the app
finds an osu! installation it lists it at once, otherwise it shows the welcome cards
([First start](/guide/getting-started#first-start)). The osu! API is not set up any more, so you
enter the client id and secret again, and the update check and other settings are back to their
defaults.

### Your osu! folders

The app only reads them (see [osu! folders are read-only](/guide/getting-started#osu-folders-are-read-only)),
and only what it needs to list beatmaps, skins and replays: not the files that hold your account
name or login. Importing copies a file into the library folder; the original stays where it was.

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
in the cache folder (those a project keeps, also in the library folder). The client secret is
encrypted with your system's key store; it is never written in clear text. **Settings → osu! API** shows whether the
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
