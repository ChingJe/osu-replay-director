# Troubleshooting and FAQ

## Where are the log files?

**Settings → General → Log files** shows the folder where the app writes what went wrong: errors,
warnings and files it could not read. Each video you export also leaves a few lines, one for each
step (queued, started, loaded, the encoder set up, finished or failed), so that a report of an export
that never finished shows how far it got. Each start of the app leaves a few lines too (the window
shown, the page loaded, the library ready, each with the milliseconds since the program began), so
that a start that never showed a window shows where it stopped. They hold no player names. The files stay on your computer.
Attach them when you report a problem.

## The app does not start

- **Windows says it protected your PC.** The app is not code-signed, so SmartScreen may stop it the
  first time. Choose **More info**, then **Run anyway**. Do this only for a file you downloaded from the releases page.
- **On Linux the app does not open, or stops with a message that `chrome-sandbox` must be owned by
  root and have mode 4755.** Start `./osu-replay-director` from a terminal to see the message.
  Some distributions (Ubuntu 24.04 and later, for example) restrict unprivileged user namespaces,
  so the app's sandbox needs its helper program set up once. In the extracted folder, run (it asks
  for your password):

  ```sh
  sudo chown root:root chrome-sandbox && sudo chmod 4755 chrome-sandbox
  ```

## My osu! beatmaps or replays are not listed

- The app looks for osu! stable and osu!lazer in their usual places, listed in
  [Getting started](/guide/getting-started#how-the-app-finds-osu). If yours is somewhere else, or
  is a Wine installation on Linux, choose its folder in **Settings → osu! folders** with **Browse…**, then choose **Rescan**.
- Check that the installation has not been turned off with **Don't read** on the same page.
- osu! stable writes its beatmap database when osu! closes. A beatmap you just downloaded may not be
  in it yet. The app also reads the folders in `Songs` that the database does not list, and
  **Rescan** reads everything again.
- osu!lazer's data may have been moved. The app reads lazer's own setting that says where.

The app never writes to your osu! folders.

## A replay is listed as "(Unknown beatmap)"

A replay names the exact version of the beatmap it was played on, by its hash. The library has no
beatmap with that hash. Import the beatmap (the `.osz`) the replay was played on: the same song with
another version of the difficulty will not do. If the [osu! API](/guide/getting-started#the-osu-api-optional)
is set up, **Look up on osu!** shows which beatmap it is.

## "Paste score link…" says it needs the osu! API

Downloading a replay from a score link asks the osu! website, which needs an API client of your own.
See [the osu! API](/guide/getting-started#the-osu-api-optional). Some scores have no replay on the
website at all; the dialog says so.

## The osu! API cannot be set up on Linux

**Settings → osu! API** shows "This system offers no keychain (such as GNOME Keyring or KWallet)
to keep the secret in, so the osu! API cannot be set up." The app never writes the client secret in
a plain file, so it needs a keychain service. Install and start one (GNOME Keyring or KWallet, with
a login that unlocks it), then open Settings again. Everything that does not use the API works as
before.

## The online leaderboard is empty or missing

Only ranked, approved, qualified and loved beatmaps have an online leaderboard, and it needs the
osu! API. The tab shows **Load leaderboard** until you ask for it, which uses some of the 30 requests
a minute the app allows itself.

## A dialog says media files are missing

When you export, a project that uses files the library no longer has asks first: **Cancel**, or
**Export anyway**. The video then shows a "Media offline" card where each file would show, and their
sound is silent. See [Media](/guide/media) to relink them.

## The preview or the export is slow

- Drawing uses your graphics card. On a computer without a usable one (a virtual machine, for
  example) the app falls back to the processor, which is much slower.
- Motion blur makes rendering take about as many times longer as the frames it blends.
- A higher resolution and frame rate take longer too. The export dialog shows an estimate of the
  render time.
- A zoomed monitor is drawn at a lower resolution while the video plays.

## The export fails or the file does not open

- Try the other **Encoder** in the export dialog. The built-in encoder needs nothing else; the
  **ffmpeg** encoder needs FFmpeg, which **Settings → Video export → FFmpeg** finds or lets you
  choose. That row shows only while **Encoder** there is set to **FFmpeg**.
- Make sure the output **Folder** exists and has free space.
- H.264 plays almost everywhere. AV1 is smaller but some players cannot show it.

## An export stays at "Rendering 0 / N"

The built-in encoder usually uses the graphics card's video encoder, and on some computers its driver
accepts frames and never gives anything back. The export then shows **Rendering 0 / N** and does not
move. If the encoder gives nothing for 10 seconds, the app now starts the export over from the first
frame with software encoding, which runs on the processor, and the row says **Hardware encoder stopped
responding — retrying with software encoding**. It is slower, but otherwise unchanged.

If the export still fails or stops, choose **FFmpeg** as the **Encoder** in **Settings → Video export**,
with **Software x264 (CPU)**, or with the encoder of your graphics card's maker (NVIDIA NVENC, Intel
QSV or AMD AMF) after **Test encoders**. Updating the graphics driver, or installing another version of
it, may also help. The log files (see above) show how far the export got.

## I changed a style but the video looks the same

Make sure the element is selected in the studio and that you are looking at the scene it shows in:
the inspector says which scenes an element is in. Also check that the track of that element is not
switched off with its eye on the timeline.

## Can I undo a mistake in the studio?

Yes: Ctrl+Z undoes and Ctrl+Shift+Z or Ctrl+Y redoes. Deleting an imported beatmap, skin or replay
sends it to the system's trash, where you can restore it.

## Where are my projects, and can I move them to another computer?

Projects are kept in the library folder (see [Privacy](/guide/privacy)). Export one with the project
menu in the studio or the library's Projects tab, which writes a `.ordproject` file with the files it
uses (and the [website data it keeps](/guide/privacy#website-data-kept-in-a-project), unless you
untick it), and import it on the other computer with **Import project…**. On a new computer you can also
point the app at a library folder you made before: **Use an existing library folder** in
**Settings → Library** (nothing is copied or deleted; that folder's projects, layout presets and files
are used from then on).

## Does it work with osu!lazer's replays?

Yes. Replays are judged by the rules of the game that recorded them, stable or lazer, with their mods.
A few lazer fun mods are not judged exactly the same way: the replay plays, but its result may differ
from the game's.

## Is the beatmap's storyboard shown?

Yes, as a **Storyboard** clip behind the play, a **Storyboard (front)** clip for the layer in front of
it, and a **Storyboard sounds** clip for what it plays (see [The studio](/guide/studio)).
A beatmap set that was imported with an older version has no storyboard file: import its `.osz` again.

## Is macOS supported?

No. The app is made for Windows and Linux.

## Does it upload my videos or replays?

No. See [Privacy](/guide/privacy).
