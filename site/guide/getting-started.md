# Getting started

## Install

Windows and Linux are supported (macOS is not). Packages are on the
[releases page](https://github.com/ChingJe/osu-replay-director/releases). They are not code-signed,
and nothing is installed system-wide. You need a 64-bit Windows 10 or 11, or a recent 64-bit Linux
desktop distribution, and a graphics driver with WebGL 2. The package includes what the app needs,
the .NET runtime of its helper among it. FFmpeg is optional: install it yourself to export with a
hardware encoder.

Download the package only from the releases page: a copy shared anywhere else may have been
changed, and Windows cannot tell, because the app is not code-signed. Each release lists the
SHA-256 checksum of every file (`SHA256SUMS-win.txt`, `SHA256SUMS-linux.txt`); compare it with
`Get-FileHash <file>` in PowerShell or `sha256sum <file>` on Linux. The app never asks you for
passwords, keys or payments; only the optional online features use credentials, those of your own
osu! API application ([how they are kept](#how-the-credentials-are-kept)).

**Windows** (`osu-replay-director-<version>-win-x64.zip`): right-click the zip and choose
**Extract All…** (any folder you can write to will do). The zip holds one folder,
`osu-replay-director-<version>-win-x64`; run `osu-replay-director.exe` inside it.

**Linux** (`osu-replay-director-<version>-linux-x64.tar.gz`): extract it anywhere you can write to
(`tar -xzf osu-replay-director-*-linux-x64.tar.gz`). The archive holds one folder,
`osu-replay-director-<version>-linux-x64`; run `./osu-replay-director` inside it. If the app stops with a message about `chrome-sandbox`, see
[Troubleshooting](/guide/troubleshooting#the-app-does-not-start).

To update, download the new package and extract it; the new folder replaces the old one (delete the old folder once the new version runs). Your library, settings and cache are
kept elsewhere ([where](/guide/privacy#what-is-stored-and-where)), so replacing or deleting the
folder loses nothing. To remove the app and its data, or to start again from a clean state, see
[Removing the app and its data](/guide/privacy#removing-the-app-and-its-data). The app also tells you when a newer version is out (see
[GitHub: the update check](/guide/privacy#github-the-update-check)).

You do not need osu! installed to use the app: you can import files instead (see
[Bring in beatmaps, skins and replays](#bring-in-beatmaps-skins-and-replays)).

## First start

If the app finds an osu! installation, it lists its beatmaps and replays at once. If it finds none
and nothing was imported yet, it shows a welcome with four cards:

- **Drop or choose files**: `.osz` beatmap sets, `.osk` skins and `.osr` replays.
- **Paste a score link**: downloads a replay from the osu! website. It needs the
  [osu! API](#the-osu-api-optional); the card says so until it is set up.
- **Locate osu! folder**: for an osu! in a non-default place or on an external drive.
- **Use an existing library**: on a new computer, takes the projects, layout presets and settings
  from a library folder you made before.

<Shot name="getting-started-welcome" caption="The welcome cards on a computer without osu!" />

## How the app finds osu!

The app looks for osu! stable and osu!lazer in their usual places. If yours is somewhere else:

1. Open the settings (the gear icon in the top bar) and choose **osu! folders**.
2. Next to osu! stable or osu! lazer, choose **Browse…** and pick the folder.
3. Choose **Rescan** in the library to read it again.

The same page can turn either installation off (**Don't read**) and **Open** shows its folder in
your file manager.

### osu! folders are read-only

The app only reads your osu! folders. It never creates, changes, moves or deletes anything in them,
and it never reads the files that hold your account settings. Items from osu! are shown with a lock
in the library, and they cannot be deleted from the app.

## Bring in beatmaps, skins and replays

Besides what it finds in osu!, the app has its own library folder. To put something in it:

- Choose **Import** in the top bar, then **Choose files…**, or drop the files anywhere on the window.
- Import `.osz` beatmap sets, `.osk` skins and `.osr` replays.

The files are copied into the library folder; the originals stay where they were. A replay plays as
soon as the library has its beatmap. If it does not, the Replays tab lists it as
"(Unknown beatmap)"; import the beatmap it was played on.

Where the library folder is, and how to move it, is in the **Library location** row of **Settings → Library**.

## The osu! API (optional)

A few features ask the osu! website: the online leaderboard of a beatmap, downloading a replay from
a score link, and looking up the beatmap of a replay. They need an osu! API client of your own. The
app works without it.

In the app, open **Settings → osu! API**. Under **Connect to the osu! API** a three-step wizard
walks through it:

1. **Create an OAuth application**: on the osu! website, open **Account settings → OAuth** (the
   wizard has a button that opens it) and choose **New OAuth Application**. Any name works, and the
   callback URL can stay empty; if the website asks for one, the wizard shows the address to enter.
   Then choose **I've created it — next**.
2. **Paste the client id and secret**: enter the application's **Client ID** and **Client Secret**.
3. **Test**: choose **Test connection**. The credentials are saved only when the test works.

The secret is stored with your system's keychain, never in a plain file. On Linux that needs a
keychain service such as GNOME Keyring or KWallet. Without one, **Settings → osu! API** says the
system offers no keychain and the API cannot be set up; everything else works without it.

The app sends at most 30 requests a minute and keeps the answers, so the website is not asked
twice. [Privacy](/guide/privacy) lists what the app stores and the connections it can make.

<Shot name="getting-started-api" caption="Settings, osu! API, before and after connecting" />

### How the credentials are kept

The client id and the encrypted secret are in `osu-api-credentials.json` in the application's
settings folder. The client id is stored in clear. The secret is encrypted by the system: with
Windows data protection (DPAPI), tied to your Windows account, or with GNOME Keyring or KWallet on
Linux. Without one of these, nothing is stored and the API cannot be set up.

The access token that the website gives in return (valid for about a day) is kept in memory only,
never on disk. The secret is sent only to osu.ppy.sh, to get that token.

### If the secret leaks

Treat the secret like a password: anyone who has it can use the osu! API in your name, and if they
misuse it, your osu! account can be restricted. It cannot be used to log in to your account or
change your password, but requests made with it count as yours.

If it may have leaked, reset the application's Client Secret on the osu! website (**Account
settings → OAuth**), then choose **Remove** in **Settings → osu! API** and connect again with the
new secret. **Remove** deletes `osu-api-credentials.json` and forgets the token; the online
features stop until you connect again.
