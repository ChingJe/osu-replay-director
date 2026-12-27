# Troubleshooting

## The app does not start

On Windows, a message may say that Windows protected your PC. Choose **More info** and then **Run anyway**. Only do this
with a file from the [releases page](https://github.com/ChingJe/osu-replay-director/releases).

On Linux, start `./osu-replay-director` from a terminal to see the error. If it says that `chrome-sandbox` must be owned
by root, run this in the extracted folder:

```sh
sudo chown root:root chrome-sandbox && sudo chmod 4755 chrome-sandbox
```

## My osu! beatmaps or replays are not listed

- Choose the folder of your osu! in **Settings → osu! folders** and press **Rescan**. The app does not find an osu! in an
  unusual place or under Wine [by itself](/guide/getting-started#how-the-app-finds-osu).
- Check on the same page that the folder is not set to **Don't read**.
- If a beatmap you just downloaded in osu! stable is missing, close osu! and press **Rescan**. Stable saves its list of
  beatmaps when it closes.

## A replay is listed as "(Unknown beatmap)"

The library does not have the beatmap of this replay. Import its `.osz` file. It has to be the same version of the
beatmap, so if the mapper has changed it since, a newer download does not work.

If the [osu! API](/guide/getting-started#the-osu-api-optional) is set up, **Look up on osu!** shows which beatmap it is.

## "Paste score link…" says it needs the osu! API

To download a replay from the website you need your own [key for the osu! API](/guide/getting-started#the-osu-api-optional),
which is free. If the dialog says that a score has no replay, the website does not have it.

## The osu! API cannot be set up on Linux

The app needs a keychain to save your secret. If the settings say that your system offers none, install GNOME Keyring or
KWallet, log in to your desktop again so that it is unlocked, and open the settings again.

## The online leaderboard is empty or missing

Only ranked, approved, qualified and loved beatmaps have one, and you need the
[osu! API](/guide/getting-started#the-osu-api-optional) to see it. Press **Load leaderboard** if the tab does not load
it by itself.

## A dialog says media files are missing

A picture, video or sound of the project was moved or deleted. Choose **Cancel** and
[show the app where the file is](/guide/media#when-a-linked-file-moves). If you choose **Export anyway**, the video shows a
card that says "Media offline" in its place, and its sound is missing.

## The preview or the export is slow

| If this is slow | Try this                                                                                                                |
| --------------- | ----------------------------------------------------------------------------------------------------------------------- |
| The preview     | Set **Preview frame rate** to 30 fps in [Settings](/guide/settings#performance)                                         |
| The export      | Turn off **Blend**, or choose a lower size or frame rate. With 8 blended frames an export takes about 8 times as long.  |
| Both            | Check that the computer uses its graphics card. In a virtual machine the processor does the work, which is much slower. |

## The export fails or the file does not open

Check that the folder for the videos exists and that the disk is not full. Then try the other **Encoder** in the export
dialog. For **ffmpeg** you have to [install it](/guide/export#ffmpeg-optional) first.

If the video was exported but a program cannot open it, choose H.264 as the codec. Some players cannot play AV1.

## An export stays at "Rendering 0 / N"

The driver of the graphics card has stopped answering. After 10 seconds the app starts the export again on the processor.
That is slower, but the video is the same.

If the export still does not move, set **Encoder** to **FFmpeg** in **Settings → Video export** and choose
**Software x264 (CPU)**. An update of the graphics driver can also help.

## I changed a style but the video looks the same

Check that the right clip is selected, because a change only applies to the selected clips. The element may also be hidden
at this moment. Look at whether the playhead is on its clip, and whether the eye of its track is on.

## A video from my phone is out of time with its sound

If you imported it with a version before 0.5.0, import it again and use the new file on the timeline. Phones often
record with a frame rate that changes, and the older versions did not convert that correctly.

## Can I undo a mistake in the studio?

Yes. <kbd>Ctrl+Z</kbd> undoes and <kbd>Ctrl+Shift+Z</kbd> redoes. A beatmap or replay you deleted from the library is in the
trash of your system.

## Where are my projects, and can I move them to another computer?

They are in the [library folder](/guide/privacy#what-is-stored-and-where). To move one project,
[export it as a file](/guide/projects#move-a-project-to-another-computer).

To move everything, copy the library folder to the other computer and choose **Use an existing library folder** in
**Settings → Library** there.

## Does it work with osu!lazer's replays?

Yes. The app judges a replay by the rules of the game it was recorded in. With some of the fun mods of lazer the result can
be different from the one in the game.

## Is the beatmap's storyboard shown?

Yes, in the video and in the studio. If you turned it off or deleted it, you can [add it again](/guide/skin#storyboard).

If you imported the beatmap with an older version of the app, import its `.osz` file again to get the storyboard.

## Is macOS supported?

No. The app is made for Windows and Linux.

## Does it upload my videos or replays?

No. The connections it makes are listed on [Privacy](/guide/privacy#the-connections-the-app-can-make).

## Where are the log files?

**Settings → General → Log files** shows the folder. Add the files when you report a problem on
[GitHub](https://github.com/ChingJe/osu-replay-director/issues). They have errors and the steps of each export in them, and no
player names.
