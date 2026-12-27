# Export

Exporting writes the video as an MP4 file on your computer. You can keep using the app while it is
being made.

## Export a video

<Shot name="export-dialog" caption="The Export video dialog" />

Click the film icon at the top right, on the playback screen or in the studio. Check the settings and
choose **Export**.

| Setting       | What it does                                                                                                                                       |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Encoder       | **Built-in** is usually the fastest. **ffmpeg** has more codecs and options, but you have to [install it](#ffmpeg-optional).                       |
| Codec         | H.264 plays everywhere. AV1 files are smaller but take longer to make. With ffmpeg you choose an **ffmpeg encoder** and an **Audio bitrate** here. |
| Size          | 1280 × 720, 1920 × 1080, 2560 × 1440 or 3840 × 2160. A vertical video has the same sizes upright.                                                  |
| Frame rate    | 30, 60, 120 or 240 fps                                                                                                                             |
| Quality       | **Draft**, **Balanced**, **High** or **Archive**. A higher quality makes a larger file.                                                            |
| Blend         | Motion blur. It makes each frame from several others, and **Frames blended** sets how many. With 8 frames the export takes about 8 times as long.  |
| Shutter       | How much of the time of a frame is blurred when **Blend** is on. A smaller number looks sharper.                                                   |
| Range         | **Whole video**, or **In to Out** for [a part of it](#writing-only-a-part)                                                                         |
| YouTube files | Saves the [thumbnail and a text](#thumbnail-and-text-beside-the-video) with the video                                                              |
| Folder        | Where the video is saved. The default is a folder named `osu-replay-director` in your Videos folder.                                               |
| File name     | A template for the name. Click a token such as `{player}` to add it.                                                                               |

The dialog also shows about how large the file will be. If it is too large for you, choose a lower
**Quality**, a smaller **Size** or a lower **Frame rate**.

What you choose is remembered for the next export, except **Range**. The defaults are also in
[Settings](/guide/settings#video-export).

::: details Notices about vertical videos

- YouTube does not treat a vertical video as a Short if it is longer than 3 minutes.
- Reels and Threads take 60 fps at most.
- The dialog tells you about both, and you can still export the video.

:::

### Writing only a part

In the studio, move the playhead to where the part should start and press **In** below the picture. Then
move it to the end of the part and press **Out**. In the export dialog, choose **In to Out** for **Range**.

The part starts and ends with a hard cut. If you want it to fade, add a fade or a **Dip to Black**
[transition](/guide/timeline#transitions) to the clips.

### Thumbnail and text beside the video

Turn on **YouTube files** to save two more files next to the video, with the same name. One is the
[thumbnail](/guide/thumbnail) as a 1280 × 720 PNG. The other is a text file with the title on the first
line and the description below it.

::: details Changes after the export has started, and missing data

- The files are made from the project as it is when you choose **Export**. Later changes are not in them.
- If a picture or some data of the thumbnail cannot be read, the dialog says so and you can choose
  **Try again**. The video is made in any case.
- If you cancel the export or it fails, none of the files is kept.
- If a file with one of the names already exists, all of them get the same number, such as `(2)`.

:::

## The export queue

**Export** adds the video to a queue. Click the queue button in the top bar to see how far it is. There
you can change the order, pause the queue or cancel a video. A finished one has the buttons **Play** and
**Show in folder**.

If an export fails, a message says which one and why, and the queue button has a red **!** until you
open the queue. If you close the app while it is exporting, it asks first. **Quit anyway** stops the
video that is being made. The others stay in the queue, which is paused when you open the app again.

### While you do something else

These switches are in **Settings → Video export**, under **Queue**. All of them are on by default.

| Switch                  | What it does                                                                                                                |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Taskbar progress        | Shows the progress of the queue on the taskbar button. It is yellow when the queue is paused and red when an export failed. |
| Flash when finished     | Flashes the taskbar button when the queue is done or an export failed, if you are in another window                         |
| Keep the computer awake | Stops the computer from going to sleep during an export. The screen can still turn off.                                     |

Many Linux desktops cannot show the progress on the taskbar.

## Hardware or software encoding

The built-in encoder uses the video encoder of your graphics card if it has one. If the graphics driver
stops answering, the app waits 10 seconds and starts the export again without it.

If that happens often, set **Settings → Video export → Hardware acceleration** to **Software only**. The
export then takes longer, because the processor does the work. If that fails too, use ffmpeg.

## ffmpeg (optional)

You only need [FFmpeg](https://ffmpeg.org/) if you want one of its codecs, or if the built-in encoder does
not work on your computer.

| System  | How to install it                                                                                       |
| ------- | ------------------------------------------------------------------------------------------------------- |
| Windows | Run `winget install Gyan.FFmpeg` in a terminal, or [download it](https://ffmpeg.org/download.html)      |
| Linux   | Install the ffmpeg package of your distribution, such as `sudo apt install ffmpeg` on Debian and Ubuntu |

Then go to **Settings → Video export** and set **Encoder** to **FFmpeg**. The app looks for ffmpeg by
itself. If you installed it while the app was open, choose **Search again**, and if it is in an unusual
place, choose **Browse…**. **Test encoders** checks which hardware encoders work on your computer.

::: details Memory and speed with ffmpeg

Both of these are in **Settings → Performance**.

- **ffmpeg threads** is how many threads ffmpeg uses. With fewer threads it needs less memory and takes
  longer. In a test with x264 at 1080p60 on a computer with 20 threads, 8 threads used about half the
  memory and took a little longer.
- **Frames in flight to ffmpeg** is how many frames can wait for ffmpeg at a time. Each needs about 3 MB
  at 1080p and 12 MB at 4K. A higher number rarely makes the export faster.

:::

## Thumbnail

To make a thumbnail, see [Thumbnail and YouTube text](/guide/thumbnail).

## YouTube title and description

The studio can [write a title and a description](/guide/thumbnail#youtube-title-and-description) with the data of your
replay.

## Export from the command line

You can also export without opening the app. See [Command line](/guide/command-line).
