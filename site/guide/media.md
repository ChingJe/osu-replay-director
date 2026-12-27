# Media

Your own pictures, videos and music are in the **Media** tab of the [studio](/guide/studio).

<Shot name="media-tab" caption="The Media tab" side />

**Project** lists what belongs to the replay, such as the song, the background and the cards. You can drag these
onto the timeline too, for example when you have deleted one.

**Imported** lists the files you added.

## Add a file

Choose **Add file…** and pick a picture, a video or a sound. The **Import file** panel shows what is in it. Press
the button at the bottom of the panel to add it to the list.

<Shot name="media-import-panel" caption="The Import file panel for a video that has two sound tracks" />

Then drag the row onto a track, or press **Add** to place it at the playhead. You can also drop a file from your
desktop on the timeline.

::: details Dropped files, the length of a picture, and files of other projects

- If you drop one file that the app can use as it is, it is added without the panel. The panel opens for several files,
  and for a video with more than one sound track. If you always want to see the panel,
  turn on **Ask when files are dropped** in [Settings](/guide/settings#media).
- A picture is 5 seconds long. **Pictures last** in the settings changes that.
- If there is no room on the track, the clip goes on another one. Nothing is overwritten.
- **Library…** lists the files of all your projects. **Remove unused files…** there deletes the ones that no
  project uses.

:::

## Put it on the timeline

<Shot name="media-on-timeline" caption="A video on the timeline with its two sound tracks" />

You can [cut and trim](/guide/timeline#cut-and-trim) the clip like any other, and set its position, size and opacity
in the [inspector](/guide/studio#the-inspector). If a picture should last longer, drag its right edge.

## The sound of a video

The import panel has a row for each sound track of a video. Tick the ones you want, and each becomes a clip below
the video. If you want all of them in one clip, choose **Mix the checked tracks into one clip**.

The picture and its sound are [linked](/guide/timeline#link-and-group), so they move together. To move only
one of them, press **Link**, the chain above the timeline, which separates them. The volume is in the [Mixer](/guide/studio#mixer).

If you left the sound out, you can still add it. Right-click the video on the timeline and choose **Add the video's
sound**.

::: details The video of a beatmap, and what is ticked at first

- The video of a beatmap has no sound here, because osu! does not play it either.
- **Sound tracks of a video** in [Settings](/guide/settings#media) decides which tracks are ticked when the panel
  opens.

:::

## Where a file is kept

| In the list | What it means                                                                                   |
| ----------- | ----------------------------------------------------------------------------------------------- |
| Copied      | The app has a copy in its library. You can delete your own file.                                |
| Linked      | The app uses your file where it is, which saves space on the disk. It does not change the file. |
| Converted   | The app could not read the format, so it made a copy in another one                             |

By default every file is linked. If you want the app to copy smaller files, change **Link files larger than** in
[Settings](/guide/settings#media).

### When a linked file moves

If you move a linked file or disconnect its drive, it shows **Media offline**. Open its menu and choose **Relink…** to
show the app where it is now. If you edited the file, it shows **Changed**, and **Use the changed file** loads it again.

### The menu of a file

<Shot name="media-row-menu" caption="The menu of a linked file" side />

| Choice                          | What it does                                                                         |
| ------------------------------- | ------------------------------------------------------------------------------------ |
| Add to timeline at the playhead | Places it on the timeline                                                            |
| Copy into library               | Makes a copy of a linked file                                                        |
| Show in library folder          | Shows the file in its folder. For a linked file this is **Show original in folder**. |
| Remove from project             | Removes it from this project. The file stays in the library.                         |
| Delete file from library…       | Deletes the copy. For a linked file this is **Remove link…**.                        |

To find the file of a clip, right-click the clip and choose **Reveal in Media**. **Replace file** in the inspector puts
another file in the clip.
