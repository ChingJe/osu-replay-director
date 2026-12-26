<p align="center">
  <img src="packages/desktop/assets/icon.svg" alt="" width="96">
</p>

<h1 align="center">osu-replay-director</h1>

<p align="center">
  A replay video studio for osu!standard that runs on your own computer.
</p>

<p align="center">
  <a href="https://github.com/ChingJe/osu-replay-director/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/ChingJe/osu-replay-director?label=release"></a>
  <a href="https://github.com/ChingJe/osu-replay-director/actions/workflows/check.yml"><img alt="Checks" src="https://img.shields.io/github/actions/workflow/status/ChingJe/osu-replay-director/check.yml?branch=main&label=checks"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/github/license/ChingJe/osu-replay-director"></a>
</p>

<p align="center">
  <a href="https://github.com/ChingJe/osu-replay-director/releases/latest/download/osu-replay-director-win-x64.zip"><img alt="Download for Windows" src="https://img.shields.io/github/v/release/ChingJe/osu-replay-director?style=for-the-badge&label=Download%20for%20Windows&color=6674f5&labelColor=3f4dc8"></a>
  <a href="https://github.com/ChingJe/osu-replay-director/releases/latest/download/osu-replay-director-linux-x64.tar.gz"><img alt="Download for Linux" src="https://img.shields.io/github/v/release/ChingJe/osu-replay-director?style=for-the-badge&label=Download%20for%20Linux&color=6674f5&labelColor=3f4dc8"></a>
  <a href="https://chingje.github.io/osu-replay-director/"><img alt="Guide: how to use it" src="https://img.shields.io/badge/Guide-how_to_use_it-6b7488?style=for-the-badge&labelColor=4c566a"></a>
  <a href="https://youtu.be/lUVXKL51Baw"><img alt="Watch: replay to video" src="https://img.shields.io/badge/Watch-replay_to_video-c4302b?style=for-the-badge&logo=youtube&logoColor=white&labelColor=8f2a20"></a>
</p>

<p align="center">
  <a href="https://github.com/ChingJe/osu-replay-director/releases/latest"><b>What is new</b></a> ·
  <a href="CONTRIBUTING.md"><b>Contributing</b></a>
</p>

<p align="center">
  <img src="https://chingje.github.io/osu-replay-director/screenshots/studio-overview.png" alt="The studio: the video in the middle, the elements on the left, the time line below" width="880">
</p>

Play a replay from osu! stable or osu!lazer, or an Auto run. Place the score, the leaderboard, the
hit error bar and your own pictures, videos and music on a time line. Render it to an MP4. Nothing
is uploaded.

> [!NOTE]
> The project is in early development.

## What it does

### Reads what you already have

Beatmaps, skins and replays come straight from your stable and lazer folders, read-only. You can also import `.osz`, `.osk` and `.osr` files, or fetch a replay with your own osu! API client. A project can keep the data from the osu! website, so that its video is the same later.

![The library](https://chingje.github.io/osu-replay-director/screenshots/library-overview.png)

### Plays it the way the game did

Each replay is judged by the rules of the client that recorded it. Star ratings and pp come from osu!'s own calculators.

![The playback screen](https://chingje.github.io/osu-replay-director/screenshots/playback-overview.png)

### Edits like a video editor

Tracks, clips, cuts, transitions, keyframes and sound on one time line. Save a look as a layout preset and apply it to the next video. Make your own look as a folder of files, and the studio draws it again each time you save ([Style folders](https://chingje.github.io/osu-replay-director/guide/style-folders)).

![The time line](https://chingje.github.io/osu-replay-director/screenshots/studio-timeline.png)

### Makes vertical videos too

Press **9:16** in the studio for a vertical version of the same replay, for Shorts, Reels and TikTok. It has [layout presets of its own](https://chingje.github.io/osu-replay-director/guide/layout-presets#vertical-projects).

<p align="center">
  <img src="https://chingje.github.io/osu-replay-director/screenshots/layout-presets-vertical.png" alt="One moment of a play as a vertical video, in three of the built-in looks" width="720">
</p>

### Exports MP4

Use the built-in encoder, or FFmpeg for hardware encoders. Exports also run from the command line (`osu-replay-director --export`).

<img src="https://chingje.github.io/osu-replay-director/screenshots/export-dialog.png" alt="The export dialog" width="60%">

### Not supported yet

The judgement of a few lazer fun mods (the replay plays, but its results may differ from the game).

## Download

|        | Windows                                | Linux                                         |
| ------ | -------------------------------------- | --------------------------------------------- |
| System | Windows 10 or 11, 64-bit               | A recent 64-bit desktop distribution          |
| File   | [osu-replay-director-win-x64.zip][win] | [osu-replay-director-linux-x64.tar.gz][linux] |
| Run    | `osu-replay-director.exe`              | `./osu-replay-director`                       |

[win]: https://github.com/ChingJe/osu-replay-director/releases/latest/download/osu-replay-director-win-x64.zip
[linux]: https://github.com/ChingJe/osu-replay-director/releases/latest/download/osu-replay-director-linux-x64.tar.gz

The links above always download the newest version. The
[latest release](https://github.com/ChingJe/osu-replay-director/releases/latest) lists what changed,
and older versions are on the [releases page](https://github.com/ChingJe/osu-replay-director/releases).
Extract the file anywhere you can write to, and run the app from the folder it holds
(`osu-replay-director-<version>-<platform>-x64`). Nothing is installed system-wide. You need a graphics driver with WebGL 2. FFmpeg is optional; install it yourself to
export with a hardware encoder. macOS is not supported.

On Linux, if the app does not open, start `./osu-replay-director` from a terminal to see why. If it
says that `chrome-sandbox` must be owned by root and have mode 4755 (Ubuntu 24.04 and later
restrict unprivileged user namespaces, and other distributions may too), run this in the extracted
folder, then start the app again:

```sh
sudo chown root:root chrome-sandbox && sudo chmod 4755 chrome-sandbox
```

Download it only from that page. The app is not code-signed, so Windows cannot tell a genuine copy
from a modified one, and a copy shared anywhere else (a mirror, a chat message, a video
description) may have been changed. Each release lists the SHA-256 checksum of every file in
`SHA256SUMS-win.txt` and `SHA256SUMS-linux.txt`; compare it with `Get-FileHash <file>` in
PowerShell or `sha256sum <file>` on Linux.

The app never asks you for anything sensitive (no passwords, no keys or tokens of other services,
no payments). The only credentials it can use are the client id and secret of your own osu! API
application, and only the optional online features need them
([how they are kept](https://chingje.github.io/osu-replay-director/guide/getting-started#how-the-credentials-are-kept)).

To update, extract the new package and delete the old folder. Your library, settings and cache live elsewhere
([where](https://chingje.github.io/osu-replay-director/guide/privacy#what-is-stored-and-where)), so nothing is lost.

<details>
<summary><b>Windows says it protected your PC</b></summary>

The app is not code-signed, so SmartScreen may stop it the first time. Choose **More info**, then
**Run anyway**. Do this only for a file you downloaded from the releases page.

</details>

The app checks this project's releases page at most once a day and shows a notice when a newer
version is out. It never downloads anything by itself. You can turn the check off in
**Settings → General**.

## Building from source

You need [Node.js](https://nodejs.org/) 24 or later. The [.NET SDK](https://dotnet.microsoft.com/download)
10 or later is optional: without it, the app cannot read osu!lazer's database or compute star
ratings and pp, and everything else works.

```sh
npm ci          # install the dependencies
npm run dev     # run the app with hot reload
npm run check   # every check and test
```

[docs/development.md](docs/development.md) has the rest: every script, the tests that need real
osu! data, the environment variables and the layout of the repository. Read
[CONTRIBUTING.md](CONTRIBUTING.md) before you open a pull request.

## How this project is made

osu-replay-director is made by one maintainer working with AI coding agents.
The maintainer decides what to build and how it should look and behave, and
tries parts of the app by hand. The code itself is written by an agent,
reviewed by a separate agent, and checked by the automated tests (unit tests
and end-to-end tests that drive the real app) before it is merged; the
maintainer does not read every line.

Correctness is checked against independent sources rather than taken on
trust: judgements are compared with the counts stored in each replay file,
and pp and star ratings with the official osu-tools.

The app itself has no AI features. The built-in skins and hitsounds are
drawn and synthesised by code in this repository; fonts and other
third-party parts are used under their own licenses
(see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)).

## License

[MIT](LICENSE). Third-party components are listed in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

This is an unofficial fan project. It is not affiliated with or endorsed by osu! or ppy Pty Ltd.
