# Getting started

## Install

The app runs on 64-bit Windows 10 or 11 and on 64-bit Linux. It is not installed: it runs from the
folder you extract.

### Windows

1. Download [osu-replay-director-0.4.1-win-x64.zip](https://github.com/ChingJe/osu-replay-director/releases/download/v0.4.1/osu-replay-director-0.4.1-win-x64.zip).
   Other versions are on the [releases page](https://github.com/ChingJe/osu-replay-director/releases).
2. Right-click the zip and choose **Extract All…**.
3. Open the extracted folder and run **osu-replay-director.exe**.

If Windows says it protected your PC, choose **More info**, then **Run anyway** (the app is not
code-signed; see [Is it safe?](#is-it-safe)).

### Linux

1. Download [osu-replay-director-0.4.1-linux-x64.tar.gz](https://github.com/ChingJe/osu-replay-director/releases/download/v0.4.1/osu-replay-director-0.4.1-linux-x64.tar.gz).
   Other versions are on the [releases page](https://github.com/ChingJe/osu-replay-director/releases).
2. Extract it: `tar -xzf osu-replay-director-*-linux-x64.tar.gz`
3. Run `./osu-replay-director` in the extracted folder. Starting it from a terminal shows any
   error message; if you open it from the file manager and nothing appears, start it from a
   terminal.
4. If the terminal says that `chrome-sandbox` must be owned by root and have mode 4755, run this
   in the extracted folder (it asks for your password), then start the app again:

   ```sh
   sudo chown root:root chrome-sandbox && sudo chmod 4755 chrome-sandbox
   ```

   Ubuntu 24.04 and later restrict unprivileged user namespaces, which the app's sandbox may need
   (see "Unprivileged user namespace restrictions" in the Ubuntu 24.04 LTS release notes);
   other distributions may too. Many systems do not need this step.

### Update or remove

To update, extract the new version and delete the old folder. Your library and settings are kept
elsewhere ([where](/guide/privacy#what-is-stored-and-where)), so nothing is lost. The app tells you
when a new version is out (see [GitHub: the update check](/guide/privacy#github-the-update-check)).
To remove the app and everything it saved, see
[Removing the app and its data](/guide/privacy#removing-the-app-and-its-data).

### Is it safe?

- Download it only from the releases page. A copy from anywhere else may have been changed.
- The app never asks for passwords, keys or payments. Only the optional online features use your own
  osu! API credentials ([how they are kept](#how-the-credentials-are-kept)).
- To check a download, compare its SHA-256 checksum with the release's `SHA256SUMS-win.txt` or
  `SHA256SUMS-linux.txt` (`Get-FileHash <file>` in PowerShell, `sha256sum <file>` on Linux).

You need a graphics driver with WebGL 2. FFmpeg is optional, for exporting with a hardware encoder
(see [Export](/guide/export#ffmpeg-optional)).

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

The app looks for osu! stable and osu!lazer in these places:

|         | osu! stable                                                                                     | osu!lazer                                             |
| ------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Windows | The folder of the program that opens osu! files (from the registry), then `%LOCALAPPDATA%\osu!` | `%APPDATA%\osu`                                       |
| Linux   | `~/.local/share/osu!`, then `~/.osu`                                                            | `~/.local/share/osu` (or `osu` under `XDG_DATA_HOME`) |

If lazer's data was moved, the app follows the setting that says where. A portable lazer is not
searched. Wine installations of osu! stable on Linux are not searched either. If yours is
somewhere else, or runs under Wine:

1. Open the settings (the gear icon in the top bar) and choose **osu! folders**.
2. Next to osu! stable or osu! lazer, choose **Browse…** and pick the folder (for Wine, the osu!
   folder inside the Wine prefix, the one with `osu!.db` or `Songs`).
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
a score link, and looking up the beatmap of a replay. They need an osu! API key of your own, which is
free. The app works without it.

In the app, open **Settings → osu! API**. Under **Connect to the osu! API** a three-step wizard
walks through it:

1. **Create an OAuth application**
   - Open the osu! account settings: the wizard's **Open the osu! account settings** button, or
     your picture → **Settings** on the website.
   - Under **OAuth**, press **New OAuth Application**. Any name will do; leave **Application
     Callback URLs** empty.
   - Press **Show client secret** and copy the **Client ID** and the **Client Secret**. The website
     shows the secret only right after registering; if you missed it, press **Reset client secret**
     there.
   - Back in the app, choose **I've created it — next**.
2. **Paste the client id and secret**: enter the **Client ID** and the **Client Secret**.
3. **Test**: choose **Test connection**. The credentials are saved only when the test works.

<ApiKeySteps />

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

If it may have leaked, press **Reset client secret** for the application on the osu! website (your
picture → **Settings**, under **OAuth**), then choose **Remove** in **Settings → osu! API** and connect again with the
new secret. **Remove** deletes `osu-api-credentials.json` and forgets the token; the online
features stop until you connect again.
