# Samples of version 0.4.0

Two project files and a layout preset file, as version 0.4.0 writes them. The format number is
still 2 (as in `../format-2`, which holds what 0.3.0 wrote), and the fields have grown.

- `project-horizontal.json`: a horizontal project with what 0.3.0 could not store: cards that dim
  and blur the picture under them; two results cards over the play, one counting with it
  (`Source`) and one with the “Final result” tag; mods hidden on cards; values typed for the
  beatmap card; `Text outline` with `Outline colour` and each group of letters of its own; the five
  values of `Text shadow`; `Scores from` set to the osu! website; a filled-in player (with that player's own badges
  and months only, a GIF badge among them); website data kept in the project; storyboard clips
  switched off.
- `project-vertical.json`: a vertical project, made as the first press of 9:16 makes one from a
  horizontal project with a text of the user's own, then edited: options of vertical styles and
  what is under the results card, a mod hidden on it, and a health bar of thin lines with an
  `Outline colour` of its own. It keeps the layout preset it was made with and what it differed
  from it in when it was made.
- `layout-preset-vertical.json`: a layout preset saved from the vertical project, every part.

Every name, number, id and picture is made up; the pictures are drawn in the maker, a few pixels
each, and the files name them by their hash only.

## Never make them again

After version 0.4.0 is out, **do not regenerate these files**, nor the snapshots of their frames.
They are a record of what that version writes, so that a later version is checked against a file it
did not write itself.

`scripts/make-format-sample.mjs --version 0.4.0` made them (it writes through the stores of the
main process, from the data of `packages/web/test/format-sample-v040.ts`) and refuses to replace
files that exist. Until the release a change to what is stored may need them made again: delete
them and `packages/web/test/__snapshots__/v0.4.0` first.

The layout preset's `appVersion` is the version in the repository's `package.json` when the files
were made, so it can be older than 0.4.0. It is only shown with a layout preset and is not read.

## What the tests cover

- The projects and the layout preset are read as they are, not upgraded, and written back with the
  same bytes; listing the projects takes the shape from the header of the file.
- Read through the application's functions: the dimming and blur under cards; the replay time and
  the “Final result” tag of the results cards; hidden mods; the typed values of the beatmap card;
  the outline of each group of letters and the shadow; `Scores from`; the filled-in player; the
  answers from the kept website data; storyboard clips switched off; the shape of the vertical
  project and of the layout preset; its options of vertical styles; that only edits since it was
  made are told as modified, a moved track included.
- The layout preset starts a vertical version with no notice, with its options, what is under and
  hidden on the results card, the health bar's edge colour and the place of the playfield.
- The frames of some clips whose picture depends on a newer field or style come from the styles'
  packs with what the files store, over a made-up play.

The tests that read them:

- `packages/web/test/v0.4.0-sample.test.ts`: the files load and are not rewritten;
- `packages/web/test/v0.4.0-reads.test.ts`: what the application reads from the clips;
- `packages/web/test/v0.4.0-frames.test.ts`: the frames, against the snapshot files of
  `packages/web/test/__snapshots__/v0.4.0`;
- `packages/server/test/v0.4.0-sample.test.ts`: the stores read the files and write the same
  bytes.
