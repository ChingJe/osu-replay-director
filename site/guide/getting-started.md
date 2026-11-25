# Getting started

## Install

Windows and Linux are supported. The installation steps for each system are in the
[Installation section of the README](https://github.com/ChingJe/osu-replay-director#download-and-install).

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
system offers no keychain and the API cannot be set up; everything else works without it. The app sends at most 30
requests a minute and keeps the answers, so the website is not asked twice. See
[Privacy](/guide/privacy) for everything the app stores and every connection it can make.

<Shot name="getting-started-api" caption="Settings, osu! API, before and after connecting" />

## Next

Go to the [Library](/guide/library) to find something to play.
