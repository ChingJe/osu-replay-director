/**
 * The property panel's rows for the look of an element clip: the style section (the thumbnails of
 * the styles of its type and the form of the style's options; see `style-section.ts`) with what
 * editing the look means for it. The look belongs to the clip: every change is a `setLook` of the
 * clips shown, one step of the studio's history.
 */

import { isBoardDataKey } from '@ord/core';
import { clipHasSkin, outlineFactsOfClip, themeItemsUsedByAny } from '@ord/core/edit';
import type { ElementClip } from '@ord/core/edit';
import { currentStyles } from '../../render/pack/installed-packs.ts';
import { drawnStylesOf } from '../../render/hud/hud-styles.ts';
import type { FileChooser } from '../../ui/options-form.ts';
import type { StudioState } from '../../project/studio-state.ts';
import type { WebsiteLineOf } from '../../ui/website-line.ts';
import { clipFolderTarget } from '../style/clip-folder-target.ts';
import type { StyleFolds } from '../style/style-fold.ts';
import { commonLook, drawnValuesIn } from './common-look.ts';
import { lookEdits, themeEdits } from './look-edits.ts';
import { clipBoardDataRows } from './board-data.ts';
import type { ModsDraft } from './mods-draft.ts';
import { modIconRows } from './mod-icon-rows.ts';
import { elementSkinRows } from './skin-rows.ts';
import { note } from './parts.ts';
import { styleSection } from './style-section.ts';

/** What a Mods clip says when the play it shows has no mods. */
const NO_MODS_NOTE = 'This play has no mods, so nothing is drawn.';

/** The quiet note above a Mods clip's style when its play has no mods; nothing for other clips or a play with mods. */
function noModsRows(type: string, drawnMods: readonly string[]): HTMLElement[] {
  if (type !== 'mods' || drawnMods.length > 0) return [];
  const line = note(NO_MODS_NOTE);
  line.dataset.studio = 'mods-empty-note';
  return [line];
}

/**
 * The style picker and the style's options of `clips`, element clips of one type (one clip, or
 * several selected together: a change is made to all of them in one step; see `commonLook` for what
 * the picker and the fields show when they differ); `folds` keeps what the picker has folded. The
 * board data (the order, size and mods filter of the place a clip shows on the leaderboard) has a
 * section of its own for the clips that show a place (`replayMods`: what "Same as replay" lists;
 * `draft`: the mods picked for the next combination, kept while the panel is drawn again).
 * `skipFiles` leaves out the options that choose a file (a clip's panel has its own row for
 * replacing it).
 */
export function styleRows(
  state: StudioState,
  elements: readonly ElementClip[],
  files: FileChooser,
  folds: StyleFolds,
  replayMods: readonly string[],
  drawnMods: readonly string[],
  draft: ModsDraft,
  line: WebsiteLineOf,
  skipFiles = false,
): HTMLElement[] {
  const first = elements[0];
  if (first === undefined) return [];
  const type = first.type;
  const styles = drawnStylesOf(type);
  const look = commonLook(elements, drawnValuesIn(styles));
  const single = elements.length === 1 ? first : null;
  const clips = elements.map((clip) => clip.id);
  // The clips that draw the skin's images have a skin of their own (the HUD's, not the mod icons').
  const skinned = elements.filter((clip) => clipHasSkin(clip, currentStyles()));
  const rows = styleSection({
    state,
    type,
    describeType: (type) => `${type} elements`,
    styleId: look.styleId,
    options: single === null ? look.options : single.options,
    mixed: look.mixed,
    styles,
    folds,
    files,
    theme: first.theme,
    themeSection: {
      themes: elements.map((clip) => clip.theme),
      used: themeItemsUsedByAny(elements, currentStyles()),
      outlines: elements.map((clip) => outlineFactsOfClip(clip, currentStyles())),
      edits: themeEdits(state, elements),
    },
    ...lookEdits(state, clips, type),
    folder: clipFolderTarget(state, clips, type),
    hidden: (spec) =>
      // Several clips are not given one file together: a clip's file is its own.
      ((skipFiles || single === null) && spec.kind === 'asset') ||
      // The board data have a section of their own.
      isBoardDataKey(spec.key),
    // An element always draws its place: nothing is greyed out, whatever the play's data.
    before: () => clipBoardDataRows(state, elements, replayMods, draft, null, line),
    after: () => [...elementSkinRows(state, skinned), ...modIconRows(state, elements)],
  });
  // Clips in different styles have no style form; the choice of skin is still theirs.
  if (look.styleId === null) {
    rows.push(...elementSkinRows(state, skinned), ...modIconRows(state, elements));
  }
  // Directly above the Style section, where it is seen without scrolling.
  rows.unshift(...noModsRows(type, drawnMods));
  return rows;
}
