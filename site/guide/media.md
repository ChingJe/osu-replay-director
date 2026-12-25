# Media

Pictures, videos and music of your own go in the **Media** tab of the [studio](/guide/studio). This
page shows how to bring a file in, put it on the [time line](/guide/timeline) and keep track of it.

<Shot name="media-tab" caption="The Media tab: the project's own items, and the files you added" />

## What the Media tab lists

- **Project** lists what the play itself offers: the song (from its preview point or from the
  start), the gameplay audio, the playfield, the background, the failure effect and the three
  cards. Each row says if it is used on the time line and how many times. The beatmap's own video
  is here too, when the beatmap has one.
- **Imported** lists the pictures, videos and sounds you added.

A row's **Add** button puts the item on the time line at the playhead. You can also drag a row onto a
track.

## Add a file

1. Choose **Add file…** and pick a picture, a video or a sound. The **Import file** panel opens. It
   says what is in the file and how it will be kept.
2. Choose the panel's main button to bring the file in. It reads **Copy into library**, **Link file**
   or, for a file the app has to convert first, **Convert & import**.
3. Press the file's **Add** button in the list, or drag its row onto a track, to put it on the time
   line.

You can also drag files from your desktop into the studio. Over the time line, a label says which
track they will go on. A file that can be used as it is, is added at once. If you would rather see
the panel for every drop, turn on **Settings → Media → Ask when files are dropped**.

<Shot name="media-import-panel" caption="The Import file panel for a video that has two sound tracks" />

A picture lasts 5 seconds to start with: **Settings → Media → Pictures last** changes that. A video or a
sound lasts as long as its file. Nothing is overwritten or pushed aside: the clip goes on the track
you dropped it on when there is room, and otherwise on a track that is free.

**Library…** opens the files of the whole media library, to add one that another project already
brought in. **Remove unused files…** there lists the files that nothing uses and, once you confirm,
moves them to the system's trash; a linked file only loses its link.

## The sound of a video

A video file can have sound. The import panel lists it under **Sound** with one row for each track.

- With one sound track, the box **Bring the video's sound with it (its own sound clip)** decides if it
  comes along. The sound is a clip of its own on a sound track, linked to the picture.
- With several tracks (for example a screen recording with the desktop sound and a microphone), tick
  the tracks you want. Each becomes a clip on its own sound track, all linked to the picture. **Mix
  the checked tracks into one clip** makes a single clip instead.
- **Settings → Media → Sound tracks of a video** sets what is ticked to start with.

A video placed without its sound can get it later: right-click the video clip and choose **Add the
video's sound**. The item is greyed out when the video already has its sound, or when the file has
no sound track.

Because the clips are linked, dragging, cutting or deleting one of them does the same to the others.
Hold Alt to act on one clip alone. See [Link and group](/guide/timeline#link-and-group).

The sound of the video shows in the [Mixer](/guide/studio#mixer) on its sound tracks, where you set
its level. The beatmap's own video never brings its sound: osu! plays none either.

## Where a file is kept

Each file in the list shows how the library keeps it:

- **Copied** is a private copy in the library.
- **Linked** points to the original file, and no disk space is used. Big recordings are linked
  rather than copied. **Settings → Media → Link files larger than** sets the size.
- **Converted** was made from another format when it was imported. Hover the mark to see what from.

The app only reads a linked file. It never writes to it, renames it or moves it to the trash.

<Shot name="media-row-menu" caption="The menu of a file: Add to timeline at the playhead, Relink and more" />

### When a linked file moves

If a linked file moves, or its drive is not connected, its row shows **Media offline**. Open the row's
menu and choose **Relink…** to point to the file again. A file that was edited after it was added is
marked **Changed**, and **Use the changed file** takes the new version.

The row's menu also has:

- **Add to timeline at the playhead**
- **Copy into library**, which makes a linked file a copy.
- **Show in library folder**, or **Show original in folder** for a linked file.
- **Remove from project**, or press Del. The file stays in the library.
- **Remove link…**, for a linked file, and **Delete file from library…**, for a copy.

To find the row of a clip you see on the time line, right-click the clip and choose **Reveal in
Media**. To swap the file a clip plays, use **Replace file** in the clip's panel.

## Put it on the time line

The clip you place is an ordinary clip. See [Time line](/guide/timeline) to move, cut and trim it, and
[Studio](/guide/studio#the-inspector) to set its position, size, opacity and fades.

<Shot name="media-on-timeline" caption="A video on the time line with its sound, linked" />

To show another part of the file, drag the clip's edge. The monitor shows the frame at the new edge
while you drag. Drag the right edge past the end of a picture to make it last longer.

A replay, a beatmap or a skin belongs in the [library](/guide/library), not here.
