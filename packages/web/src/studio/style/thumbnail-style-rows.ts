/**
 * The thumbnail workspace's style rows: the style picker and the rows under it (the note, the
 * options, "Reset options", the pack's info), the same ones every other style has
 * (`panel/style-section.ts`). The studio makes them for the workspace, which is lower in the
 * page's layers than the studio and so cannot use the section itself.
 */

import type { StudioState } from '../../project/studio-state.ts';
import type { FileChooser } from '../../ui/options-form.ts';
import type { ThumbnailStyleInput, ThumbnailStyleRows } from '../../thumbnail/style-input.ts';
import { styleDetails, stylePicker } from '../panel/style-section.ts';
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
  const section = (input: ThumbnailStyleInput): StyleSectionInput => ({
    state,
    type: 'thumbnail',
    describeType,
    folds,
    files,
    ...input,
  });
  return {
    picker: (input) => stylePicker(section(input)),
    details: (input) => styleDetails(section(input)),
  };
}
