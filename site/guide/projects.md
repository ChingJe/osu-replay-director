# Projects and versions

When you change something in the studio, your work is saved as a project. If you open the same replay
again, you get that project back. All of them are in the **Projects** tab of the
[library](/guide/library#projects).

## Saving

The app saves by itself. The top bar shows the name of the project and whether it has been saved, and
<kbd>Ctrl+S</kbd> saves right away. A replay you have not changed yet is an **Unsaved draft**, because its
file is made with the first change.

If it says **Save failed · Retry**, click it to try again.

## Versions

<Shot name="projects-versions" caption="The version menu, and the switch between 16:9 and 9:16" side />

A project can have several versions of the same replay. Click the name of the project in the top bar to go to
another version or to rename the one you are in.

Before you try something new, choose **Save as…** in the same menu. Your work continues in the new version, and the old
one stays as it was.

When you open the replay again, you get the 16:9 version you edited last. A
[comparison of two replays](/guide/compare-replays) is a version of the first of them too, but it
opens only when you choose it.

## Horizontal and vertical versions

A vertical video for YouTube Shorts, TikTok or Reels is a version of its own, so changing it does not
change the horizontal one. To make it, choose **9:16** in the top bar. You can also choose **Make vertical
version** in the menu of a replay in the library. The steps after that are on
[Make a vertical video](/guide/vertical-video).

The new version is made from the horizontal one, with a vertical layout. If your horizontal video uses **Block**, for
example, it starts with **Block Vertical**. You can pick another one in the **Layouts** tab, or choose in
the [settings](/guide/layout-presets#new-vertical-versions) which one new versions start with.

After that, **16:9** and **9:16** switch between the two. What you change in the horizontal version later
is not copied to the vertical one.

::: details What changes in the vertical version

- The video starts with the play, and the beatmap card is over its first 2 seconds. The results are
  over the last 5 seconds of the video, which start right after the last hit object. After a failed
  play they come after the failure effect. There is no player card.
- The background, its video and the storyboard fill the frame, so their left and right sides are cut
  off.
- Your own texts, pictures and videos keep their place, but they are smaller. Together they fit in the
  width of the vertical frame.
- The opening is left as it is if you have put something of your own before the play, if a card of the
  opening reaches into the play, or if a track with clips is locked.
- The end is left as it is if you have moved the results card, or if one of your clips would be cut off.
  Music or a watermark that runs through the whole video is cut where the video ends.
- For **Stable+**, **Showcase**, **No HUD** and layouts of your own, the vertical version starts with
  **Arc Vertical**.

:::

## Move a project to another computer

Open the project menu in the top bar and choose **Export project…**. This writes a `.ordproject` file.
On the other computer, choose **Import project…** in the **Projects** tab, or drop the file on the window
of the app.

In the dialog you choose what goes into the file: the pictures and videos you use, the replay (both
replays of a comparison), the beatmap set, and the [website data](/guide/studio#website-data) if the
project keeps it. If you leave something out, the other computer needs to have it already.

## One library on two computers

Two computers can use the same library if it is in a network drive or a synced folder. Both need version
0.5.0 or later, because an older version writes over the changes of the other computer.

If you change the same project on both at the same time, both copies are kept. The project has what
was saved first, and the other changes become a new version with a 2 after its name, such as "Final cut 2".
A message tells you the name.

With a synced folder, wait until it has finished syncing before you open the project on the other
computer. A project that has not finished syncing cannot be read yet, so the replay opens as a new
project and the file is left as it is. When it has synced, choose that version in the version menu.
