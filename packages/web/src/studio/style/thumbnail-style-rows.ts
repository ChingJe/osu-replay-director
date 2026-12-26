/**
 * The thumbnail workspace's style rows: the style picker and the rows under it (the note, the
 * options, "Reset options", the pack's info), the same ones every other style has
 * (`panel/style-section.ts`). The studio makes them for the workspace, which is lower in the
 * page's layers than the studio and so cannot use the section itself.
 */

import type { StudioState } from '../../project/studio-state.ts';
import type { FileChooser } from '../../ui/options-form.ts';
import { isBoardDataKey } from '@ord/core';
import type { ThumbnailStyleInput, ThumbnailStyleRows } from '../../thumbnail/style-input.ts';
import { boardDataRows } from '../panel/board-data.ts';
import { ModsDraft } from '../panel/mods-draft.ts';
import { styleDetails, stylePicker } from '../panel/style-section.ts';
import { themeSection } from '../panel/theme-section.ts';
import type { StyleSectionInput } from '../panel/style-section.ts';
import type { StyleFolds } from './style-fold.ts';

/** What a pack of `type` styles, for the refusal of a pack of another type. */
function describeType(type: string): string {
  switch (type) {
    case 'playerCard':
      return 'player cards';
    case 'beatmapCard':
      return 'beatmap cards';
    case 'results':
      return 'the results';
    case 'thumbnail':
      return 'thumbnails';
    default:
      return `${type} elements`;
  }
}

/** The rows of the thumbnail's style, made with the studio's state, folds and file chooser. */
export function thumbnailStyleRows(
  state: StudioState,
  folds: StyleFolds,
  files: FileChooser,
): ThumbnailStyleRows {
  // The mods picked for the next combination outlive a redraw of the panel.
  const draft = new ModsDraft();
  const section = (input: ThumbnailStyleInput): StyleSectionInput => ({
    state,
    type: 'thumbnail',
    describeType,
    folds,
    files,
    // The thumbnail's own theme.
    theme: state.project.thumbnail.theme,
    // The board data have a tab of their own, which the thumbnail's options do not repeat; what
    // a style puts under `Country` is with the country in the Data tab.
    hidden: (spec) => isBoardDataKey(spec.key) || spec.under === 'country',
    ...input,
  });
  return {
    picker: (input) => stylePicker(section(input)),
    theme: (input) => themeSection({ ...input.themeSection, owner: 'thumbnail', folds }),
    details: (input) => styleDetails(section(input)),
    board: (input) =>
      boardDataRows({
        targets: [{ id: 'thumbnail', options: input.options }],
        current: () => input.current(),
        write: (changes) => input.write(changes.map(({ key, value }) => ({ key, value }))),
        replayMods: input.replayMods,
        hasOption: input.hasOption,
        leaderboards: false,
        draft,
      }),
  };
}
