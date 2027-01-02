/**
 * The property panel's rows for the look of an element clip: the style section (the thumbnails of
 * the styles of its type and the form of the style's options; see `style-section.ts`) with what
 * editing the look means for it. The look belongs to the clip: every change is a `setLook` of the
 * clips shown, one step of the studio's history.
 */

import { isBoardDataKey } from '@ord/core';
import {
  clipHasSkin,
  comparesPlays,
  letterFactsOfClip,
  shapeOf,
  themeItemsUsedByAny,
} from '@ord/core/edit';
import type { ElementClip } from '@ord/core/edit';
import { currentStyles } from '../../render/pack/installed-packs.ts';
import { drawnStylesOf } from '../../render/hud/hud-styles.ts';
import { clipFolderTarget } from '../style/clip-folder-target.ts';
import { commonLook, drawnValuesIn } from './common-look.ts';
import { lookEdits, themeEdits } from './look-edits.ts';
import { clipBoardDataRows } from './board-data.ts';
import type { PanelContext } from './context.ts';
import { modIconRows } from './mod-icon-rows.ts';
import { elementSkinRows } from './skin-rows.ts';
import { namedSide } from './play-rows.ts';
import { shownUnderCountry } from './player-data.ts';
import { styleSection } from './style-section.ts';

type StyleRowsContext = Pick<
  PanelContext,
  | 'state'
  | 'files'
  | 'styleFolds'
  | 'replayMods'
  | 'modsDraft'
  | 'unsetScoresFrom'
  | 'undrawnLine'
  | 'playNames'
>;

/**
 * The style picker and the style's options of `clips`, element clips of one type (one clip, or
 * several selected together: a change is made to all of them in one step; see `commonLook` for what
 * the picker and the fields show when they differ). The board data (the order, size and mods
 * filter of the place a clip shows on the leaderboard) has a section of its own for the clips that
 * show a place. `skipFiles` leaves out the options that choose a file (a clip's panel has its own
 * row for replacing it).
 */
export function styleRows(
  ctx: StyleRowsContext,
  elements: readonly ElementClip[],
  skipFiles = false,
): HTMLElement[] {
  const { state, files, styleFolds: folds } = ctx;
  const first = elements[0];
  if (first === undefined) return [];
  const type = first.type;
  const styles = drawnStylesOf(type);
  const look = commonLook(elements, drawnValuesIn(styles));
  const single = elements.length === 1 ? first : null;
  const clips = elements.map((clip) => clip.id);
  const shape = shapeOf(state.timeline);
  // The clips that draw the skin's images have a skin of their own (the HUD's, not the mod icons').
  const skinned = elements.filter((clip) => clipHasSkin(clip, shape, currentStyles()));
  const rows = styleSection({
    state,
    type,
    describeType: (type) => `${type} elements`,
    styleId: look.styleId,
    options: single === null ? look.options : single.options,
    mixed: look.mixed,
    undrawn: ctx.undrawnLine(elements),
    styles,
    folds,
    files,
    theme: first.theme,
    themeSection: {
      themes: elements.map((clip) => clip.theme),
      used: themeItemsUsedByAny(elements, currentStyles(), shape),
      letters: elements.map((clip) => letterFactsOfClip(clip, currentStyles(), shape)),
      edits: themeEdits(state, elements),
    },
    ...lookEdits(state, clips, type),
    folder: clipFolderTarget(state, clips, type),
    hidden: (spec) =>
      // Several clips are not given one file together: a clip's file is its own.
      ((skipFiles || single === null) && spec.kind === 'asset') ||
      shownUnderCountry(spec, first, shape) ||
      // The board data have a section of their own.
      isBoardDataKey(spec.key),
    named: (spec) => (comparesPlays(first) ? namedSide(ctx, spec) : spec),
    // An element always draws its place: nothing is greyed out, whatever the play's data.
    before: () =>
      clipBoardDataRows(state, elements, ctx.replayMods, ctx.modsDraft, null, ctx.unsetScoresFrom),
    after: () => [...elementSkinRows(state, skinned), ...modIconRows(state, elements)],
  });
  // Clips in different styles have no style form; the choice of skin is still theirs.
  if (look.styleId === null) {
    rows.push(...elementSkinRows(state, skinned), ...modIconRows(state, elements));
  }
  return rows;
}
