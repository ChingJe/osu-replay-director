# Privacy

The app runs on your computer and saves everything there. It does not upload your replays, beatmaps, skins or videos.

## No telemetry

The app does not collect any data about how you use it, and it does not send reports when it crashes.

## What is stored and where

| Folder          | What is in it                                                                                                                                                |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Library folder  | Your imported beatmaps, skins and replays, your projects and layouts, the media you added, and the website data that projects keep                           |
| Cache folder    | What the app can make again: the list of what is in your osu! folders, answers and pictures of the osu! website, pp and star ratings, and unfinished exports |
| Settings folder | The settings of this computer, the log files, and the client id and encrypted secret of the osu! API                                                         |
| Videos          | The videos and thumbnails you exported, in `osu-replay-director` unless you chose another folder                                                             |

You can open the library and the cache folder from **Settings → General**.

| Folder          | Windows                                      | Linux                                        |
| --------------- | -------------------------------------------- | -------------------------------------------- |
| Library folder  | `%LOCALAPPDATA%\osu-replay-director\library` | `~/.local/share/osu-replay-director/library` |
| Cache folder    | `%LOCALAPPDATA%\osu-replay-director\cache`   | `~/.cache/osu-replay-director`               |
| Settings folder | `%APPDATA%\osu-replay-director`              | `~/.config/osu-replay-director`              |

On Linux, the app uses `$XDG_DATA_HOME`, `$XDG_CACHE_HOME` and `$XDG_CONFIG_HOME` if you have set them.

To free some space, use **Disk usage** in **Settings → Library**. **Clear temporary files** deletes what is left of
unfinished exports, and **Clear API cache** deletes the saved answers and pictures of the osu! website. You can also
delete the whole cache folder. To move the library to another drive, use **Library location** in the same place.

### Website data kept in a project

If you turn on [Keep as it is](/guide/studio#website-data) in the studio, the data from the osu! website is saved in the
project. For a leaderboard that is the name, score and picture of every player on it, including the ones that are not in
the video.

When you export the project as a file, you can leave this out by removing the tick from **Website data**.

::: details What is in the file even without the tick

- The name of the player of the replay.
- The number of each score on a leaderboard that you changed or left off. Its player can be found with it on the osu!
  website.
- Names and scores you typed or filled in. If you filled in the picture of a player, its file name has the name of the
  player in it, and it is in the file even if you leave out the picture itself.

:::

### Removing the app and its data

There is no uninstaller. This deletes everything, including your projects, and cannot be undone.

::: steps

1. If you moved the library, delete its folder. **Settings → Library** shows where it is.
2. Delete the folder you extracted the app to.
3. Delete the library, cache and settings folders in the table above.

:::

Your exported videos and your osu! folders are not affected.

If you only want to start again with an empty app, leave out step 2. You then have to connect the osu! API again.

### Your osu! folders

The app reads your beatmaps, skins and replays there. It [never changes anything](/guide/getting-started#osu-folders-are-read-only)
in these folders, and it does not read the files with your account name or login.

## The connections the app can make

The app can connect to the osu! website and to GitHub, and you can turn off both. If you have not set up the osu! API
and **Check for updates** is off, the app makes no connections.

### The osu! website

The app only connects to **osu.ppy.sh** and its image hosts **a.ppy.sh** and **assets.ppy.sh** after you set up the
[osu! API](/guide/getting-started#the-osu-api-optional). It uses them for these things:

- online leaderboards
- the profile and best scores of a player
- the replay of a score link, and the beatmap of a replay
- profile pictures, badges and the covers of beatmaps

It sends at most 30 requests a minute and keeps the answers. Pictures are downloaded separately and do not count
towards this limit. How your secret is kept is on
[Getting started](/guide/getting-started#how-the-credentials-are-kept).

### GitHub: the update check

When the app starts, at most once a day, it asks **api.github.com** for the newest version. GitHub sees your IP address,
as any website does. The app does not download or install the new version. You can turn this off with **Check for updates**
in [Settings](/guide/settings#general).

## Links that open in your browser

Some buttons open a page of the osu! website, such as the page of a beatmap. They open it in your browser.
