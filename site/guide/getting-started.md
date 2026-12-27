# Getting started

## Install

The app runs on 64-bit Windows 10 and 11 and on 64-bit Linux. There is no installer. You extract a folder and
start the app from it.

You do not need osu! on the computer, because you can also import beatmaps and replays as files. The graphics
driver has to support WebGL 2.

### Windows

::: steps

1. Download [osu-replay-director-win-x64.zip](https://github.com/ChingJe/osu-replay-director/releases/latest/download/osu-replay-director-win-x64.zip).
2. Right-click the zip and choose **Extract All…**.
3. Open the extracted folder and run **osu-replay-director.exe**.

:::

If Windows says it protected your PC, choose **More info** and then **Run anyway**. Windows shows this because
the app is not code-signed.

### Linux

::: steps

1. Download [osu-replay-director-linux-x64.tar.gz](https://github.com/ChingJe/osu-replay-director/releases/latest/download/osu-replay-director-linux-x64.tar.gz).
2. Extract it with `tar -xzf osu-replay-director-linux-x64.tar.gz`.
3. Run `./osu-replay-director` in the extracted folder.

:::

If nothing appears, start it from a terminal to see the error message.

::: details The terminal says that chrome-sandbox must be owned by root

Run this in the extracted folder, then start the app again. It asks for your password.

```sh
sudo chown root:root chrome-sandbox && sudo chmod 4755 chrome-sandbox
```

This happens on Ubuntu 24.04 and later, and on some other distributions, because they restrict the user
namespaces that the sandbox of the app needs.

:::

### Update or remove

To update, download the new version, extract it and delete the old folder. Your library and your settings are
in [another folder](/guide/privacy#what-is-stored-and-where), so you keep them. The app tells you when there is
a new version.

To remove everything, see
[Removing the app and its data](/guide/privacy#removing-the-app-and-its-data).

### Is it safe?

Only download the app from its [releases page](https://github.com/ChingJe/osu-replay-director/releases), where
you can also find older versions. The app never asks for your osu! password.

To check a download, compare its SHA-256 checksum with the one in `SHA256SUMS-win.txt` or
`SHA256SUMS-linux.txt` on the releases page. `Get-FileHash <file>` in PowerShell shows it, and so does
`sha256sum <file>` on Linux.

## First start

If osu! is on your computer, the app finds it and lists your beatmaps and replays. If it finds nothing, you see
these choices.

| Choice                  | When to use it                                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Drop or choose files    | You have beatmaps (`.osz`), skins (`.osk`) or replays (`.osr`) as files                                             |
| Paste a score link      | You want to download the replay of a score from the osu! website. This needs the [osu! API](#the-osu-api-optional). |
| Locate osu! folder      | osu! is on the computer, but in an unusual place or on another drive                                                |
| Use an existing library | You used the app on another computer and copied its library folder                                                  |

<Shot name="getting-started-welcome" caption="The choices on a computer without osu!" />

## How the app finds osu!

If your osu! was not found, open **Settings → osu! folders**, choose **Browse…** next to osu! stable or osu!lazer
and pick its folder. For osu! stable under Wine, pick the folder in the Wine prefix that has `osu!.db` or `Songs`
in it. Then press **Rescan** in the library.

If you do not want the app to read one of them, choose **Don't read** on the same page.

::: details Where the app looks

|         | osu! stable                                                                                     | osu!lazer                                             |
| ------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Windows | The folder of the program that opens osu! files (from the registry), then `%LOCALAPPDATA%\osu!` | `%APPDATA%\osu`                                       |
| Linux   | `~/.local/share/osu!`, then `~/.osu`                                                            | `~/.local/share/osu` (or `osu` under `XDG_DATA_HOME`) |

If you moved the data of lazer in its settings, the app finds the new place. It does not look for a portable
lazer or for Wine.

:::

### osu! folders are read-only

The app only reads your osu! folders and never changes anything in them. It does not read the files with your
account settings. In the library, what comes from osu! has a lock and cannot be deleted.

## Bring in beatmaps, skins and replays

Drop the files on the window, or choose **Import** in the top bar and then **Choose files…**. You can import
beatmaps (`.osz`), skins (`.osk`) and replays (`.osr`). The app copies them into its library folder, and your
files stay where they are.

A replay needs its beatmap. If the library does not have it, the replay is listed as **(Unknown beatmap)** until
you import the beatmap.

To see where the library folder is or to move it, go to **Settings → Library → Library location**.

## The osu! API (optional)

With a key for the osu! API, the app can show online leaderboards and player profiles, and download the replay of a
score. The key is free. To get one, open **Settings → osu! API** in the app and follow the steps there.

<ApiKeySteps />

1. **Create an OAuth application**
   - Open the osu! account settings with the button in the app, or click your picture and then
     **Settings** on the website.
   - Under **OAuth**, press **New OAuth Application**. Any name will do; leave **Application
     Callback URLs** empty.
   - Press **Show client secret** and copy the **Client ID** and the **Client Secret**. The website
     shows the secret only right after registering; if you missed it, press **Reset client secret**
     there.
2. **Paste the client id and secret** in the app.
3. Choose **Test connection**. The key is saved when the test works.

<Shot name="getting-started-api" caption="The osu! API page in the settings, before and after connecting" />

### How the credentials are kept

The secret is encrypted by your system, with DPAPI on Windows and with GNOME Keyring or KWallet on Linux. If your
Linux has neither of them, you cannot set up the API, but the rest of the app works.

The app only sends the secret to osu.ppy.sh. Everything it saves and every connection it makes is listed on
[Privacy](/guide/privacy).

::: details The file, the token and the number of requests

- The client id and the encrypted secret are in `osu-api-credentials.json` in the settings folder of the app.
- The website gives the app a token that is valid for about a day. It is only kept in memory.
- The app sends at most 30 requests a minute and keeps the answers.

:::

### If the secret leaks

Somebody who has your secret can use the osu! API in your name, and your account can be restricted if they misuse
it. They cannot log in with it or change your password.

Press **Reset client secret** on the osu! website, where you created it. Then choose **Remove** in
**Settings → osu! API** and connect again with the new one.
