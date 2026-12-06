# Format 2 samples

A project file and a layout preset file, both of format version 2, as the application writes
them: `project.json` is the file the project store writes (one JSON object: the header with the
project's facts, then the project), and `layout-preset.json` is the file the layout preset store
writes. They hold what the studio puts in format 2 that the older samples (`../v0.2.2`) do not
have: element clips with options, a theme, a transform and keyframes; an Arc leaderboard with its
gap before the mods (`modsGap`) and rows typed for it; best scores typed for the results card;
cards, a leaderboard and a thumbnail with the skin of their mod icons (the thumbnail with its
`Mods size`); a failure clip; sound clips with levels for the game's stems; a folder of tracks.
The layout preset has every part and names the skins of its clips, cards and thumbnail.

Every name, number and id in them is made up. Format 2 is first released with version 0.3.0, and
from then on any version must read these files and draw what they say.

## Never make them again

After version 0.3.0 is out, **do not regenerate these files**. They are a record of what that
version writes, so that a later version is checked against a file it did not write itself; making
them again with newer code would record what the newer code writes and hide a change that stops
old files from loading or changes how they draw.

`scripts/make-format-sample.mjs` made them (it writes through the stores of the main process, from
the data of `packages/web/test/format-sample.ts`) and refuses to replace files that exist. Until
the release a change to the format may need them made again; delete them first.

The tests that read them:

- `packages/web/test/format-2-sample.test.ts`: the project and the layout preset load, are not
  rewritten, and the layout preset starts a new project with no notice;
- `packages/web/test/format-2-frames.test.ts`: frames of some of the clips and the thumbnail,
  against snapshot files made when the samples were (`packages/web/test/__snapshots__/format-2`);
- `packages/server/test/format-2-sample.test.ts`: the stores read the files and write the same
  bytes.
