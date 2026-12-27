<p align="center">
  <img src="packages/desktop/assets/icon.svg" alt="" width="96">
</p>

<h1 align="center">osu-replay-director</h1>

<p align="center">
  A video studio for osu! replays
</p>

<p align="center">
  <a href="https://github.com/ChingJe/osu-replay-director/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/ChingJe/osu-replay-director?label=release"></a>
  <a href="https://github.com/ChingJe/osu-replay-director/actions/workflows/check.yml"><img alt="Checks" src="https://img.shields.io/github/actions/workflow/status/ChingJe/osu-replay-director/check.yml?branch=main&label=checks"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/github/license/ChingJe/osu-replay-director"></a>
</p>

<p align="center">
  <a href="https://github.com/ChingJe/osu-replay-director/releases/latest/download/osu-replay-director-win-x64.zip"><img alt="Download for Windows" src="https://img.shields.io/github/v/release/ChingJe/osu-replay-director?style=for-the-badge&label=Download%20for%20Windows&color=6674f5&labelColor=3f4dc8"></a>
  <a href="https://github.com/ChingJe/osu-replay-director/releases/latest/download/osu-replay-director-linux-x64.tar.gz"><img alt="Download for Linux" src="https://img.shields.io/github/v/release/ChingJe/osu-replay-director?style=for-the-badge&label=Download%20for%20Linux&color=6674f5&labelColor=3f4dc8"></a>
  <a href="https://chingje.github.io/osu-replay-director/"><img alt="Read the manual" src="https://img.shields.io/badge/Read_the_manual-4c566a?style=for-the-badge"></a>
  <a href="https://youtu.be/lUVXKL51Baw"><img alt="Watch the video on YouTube" src="https://img.shields.io/badge/Watch_the_video_on_YouTube-c4302b?style=for-the-badge&logo=youtube&logoColor=white"></a>
</p>

<p align="center">
  <a href="https://github.com/ChingJe/osu-replay-director/releases/latest"><b>Release notes</b></a> ·
  <a href="CONTRIBUTING.md"><b>Contributing</b></a>
</p>

<p align="center">
  <img src="https://chingje.github.io/osu-replay-director/screenshots/studio-overview.png" alt="The studio: the video in the middle, the elements on the left, the timeline below" width="880">
</p>

The app opens osu!standard replays from stable and lazer, and you decide how the screen looks before
you export the video. If you do not have a replay of a beatmap, Auto can play it.

> [!NOTE]
> The project is in early development.

## What it does

### Library

The library lists the beatmaps and replays from your stable and lazer folders, and you can use the
skins in those folders too. The app opens the folders read-only. You can also import `.osz`, `.osk` and `.osr` files, or download a replay
from the osu! website after you connect your own osu! API client.

![The library](https://chingje.github.io/osu-replay-director/screenshots/library-overview.png)

### Playback

A replay from stable is judged by the rules of stable, and one from lazer by the rules of lazer. Star
ratings and pp come from osu!'s own calculators. A few of lazer's fun mods are not supported yet: the
replay plays, but its results may differ from the game.

![The playback screen](https://chingje.github.io/osu-replay-director/screenshots/playback-overview.png)

### Studio

Click an element in the picture, such as the score or the leaderboard, to move it or to change its
style. On the timeline you can cut clips, add transitions and put in your own pictures, videos and
music. When you like how a video looks, save it as a layout preset and use it for the next one. You
can also [make your own styles](https://chingje.github.io/osu-replay-director/guide/style-folders).

![The timeline](https://chingje.github.io/osu-replay-director/screenshots/studio-timeline.png)

### Vertical videos

Press **9:16** in the studio to make a vertical version of the same replay for Shorts, Reels or
TikTok. Vertical versions have [their own layout presets](https://chingje.github.io/osu-replay-director/guide/layout-presets#vertical-projects).

<p align="center">
  <img src="https://chingje.github.io/osu-replay-director/screenshots/layout-presets-vertical.png" alt="One moment of a play as a vertical video, in three of the built-in layout presets" width="720">
</p>

### Export

The app exports MP4 files. It has its own encoder, and if you install FFmpeg you can export with it
instead, which gives you more codecs and options. You can also [export from the command line](https://chingje.github.io/osu-replay-director/guide/export#export-from-the-command-line).

<img src="https://chingje.github.io/osu-replay-director/screenshots/export-dialog.png" alt="The export dialog" width="60%">

## Download

|        | Windows                                | Linux                                         |
| ------ | -------------------------------------- | --------------------------------------------- |
| System | Windows 10 or 11, 64-bit               | A recent 64-bit desktop distribution          |
| File   | [osu-replay-director-win-x64.zip][win] | [osu-replay-director-linux-x64.tar.gz][linux] |
| Run    | `osu-replay-director.exe`              | `./osu-replay-director`                       |

[win]: https://github.com/ChingJe/osu-replay-director/releases/latest/download/osu-replay-director-win-x64.zip
[linux]: https://github.com/ChingJe/osu-replay-director/releases/latest/download/osu-replay-director-linux-x64.tar.gz

These links always download the newest version. What changed is in the
[release notes](https://github.com/ChingJe/osu-replay-director/releases/latest), and older versions
are on the [releases page](https://github.com/ChingJe/osu-replay-director/releases).

There is no installer. Extract the file into a folder you can write to. It holds one folder
(`osu-replay-director-<version>-<platform>-x64`), and you run the app from there. You need a graphics
driver with WebGL 2. macOS is not supported.

On Linux, if the app does not open, start `./osu-replay-director` from a terminal to see why. If it
says that `chrome-sandbox` must be owned by root and have mode 4755 (Ubuntu 24.04 and later
restrict unprivileged user namespaces, and other distributions may too), run this in the extracted
folder, then start the app again:

```sh
sudo chown root:root chrome-sandbox && sudo chmod 4755 chrome-sandbox
```

Download the app only from the releases page. It is not code-signed, so Windows cannot tell a genuine
copy from a modified one, and a copy from a mirror or a chat message may have been changed. Each
release lists the SHA-256 checksum of every file in `SHA256SUMS-win.txt` and `SHA256SUMS-linux.txt`.
To check your download, run `Get-FileHash <file>` in PowerShell or `sha256sum <file>` on Linux and
compare the result.

The app does not ask for passwords, payments or the keys of other services. The only credentials it
can use are the client id and secret of your own osu! API application, which the optional online
features need ([how they are kept](https://chingje.github.io/osu-replay-director/guide/getting-started#how-the-credentials-are-kept)).

To update, extract the new version and delete the old folder. Your library and settings are not in
that folder ([where they are](https://chingje.github.io/osu-replay-director/guide/privacy#what-is-stored-and-where)).

<details>
<summary><b>Windows says it protected your PC</b></summary>

The app is not code-signed, so SmartScreen may stop it the first time. Choose **More info**, then
**Run anyway**. Do this only for a file you downloaded from the releases page.

</details>

At most once a day, the app checks this project's releases page and shows a notice when there is a
newer version. You can turn this off in **Settings → General**.

## Building from source

You need [Node.js](https://nodejs.org/) 24 or later. The [.NET SDK](https://dotnet.microsoft.com/download)
10 or later is optional. Without it, the app cannot read osu!lazer's database or calculate star
ratings and pp.

```sh
npm ci          # install the dependencies
npm run dev     # run the app with hot reload
npm run check   # every check and test
```

The other scripts, the environment variables and the layout of the repository are in
[docs/development.md](docs/development.md). Read [CONTRIBUTING.md](CONTRIBUTING.md) before you open a
pull request.

## How this project is made

osu-replay-director has one maintainer, who works with AI coding agents. The maintainer decides what
to build and how it should look and behave, and tries parts of the app by hand. One agent writes the
code and another agent reviews it. The code also has to pass the automated tests, some of which run
the real app, before it is merged. The maintainer does not read every line.

The tests compare judgements with the counts stored in each replay file, and pp and star ratings with
the official osu-tools.

The app itself has no AI features. The built-in skins and hitsounds are drawn and synthesised by code
in this repository. Fonts and other third-party parts have their own licenses
(see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)).

## License

[MIT](LICENSE). Third-party components are listed in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

This is an unofficial fan project. It is not affiliated with or endorsed by osu! or ppy Pty Ltd.
