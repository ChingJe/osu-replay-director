/**
 * The property panel's rows for the look of an element clip: the style section (the thumbnails of
 * the styles of its type and the form of the style's options; see `style-section.ts`) with what
 * editing the look means for it. The look belongs to the clip: every change is a `setLook` of the
 * clips shown, one step of the studio's history.
 */

import { defaultOptions, isLeaderboardFilterKey } from '@ord/core';
import type { ElementClip } from '@ord/core/edit';
import { leaderboardDataFollows } from '../../playback/widget-sources.ts';
import { drawnStylesOf } from '../../render/hud/hud-styles.ts';
import type { FileChooser } from '../../ui/options-form.ts';
import type { StudioState } from '../../project/studio-state.ts';
import type { StyleFolds } from '../style-fold.ts';
import { commonLook } from './common-look.ts';
import { leaderboardDataRows } from './leaderboard-data.ts';
import { styleSection } from './style-section.ts';

/**
 * The style picker and the style's options of `clips`, element clips of one type (one clip, or
 * several selected together: a change is made to all of them in one step; see `commonLook` for what
 * the picker and the fields show when they differ); `folds` keeps what the picker has folded. A
 * leaderboard's data settings (its order and the mods filter) are drawn in a section of their own
 * for a single clip (`replayMods`: what "Same as replay" lists). `skipFiles` leaves out the
 * options that choose a file (a clip's panel has its own row for replacing it).
 */
export function styleRows(
  state: StudioState,
  elements: readonly ElementClip[],
  files: FileChooser,
  folds: StyleFolds,
  replayMods: readonly string[],
  skipFiles = false,
): HTMLElement[] {
  const first = elements[0];
  if (first === undefined) return [];
  const type = first.type;
  const styles = drawnStylesOf(type);
  const look = commonLook(elements, (id) => {
    const defined = styles.find((entry) => entry.id === id);
    return defined === undefined ? null : defaultOptions(defined.options);
  });
  const single = elements.length === 1 ? first : null;
  const style = styles.find((entry) => entry.id === look.styleId);
  const ownsData = type === 'leaderboard' && style !== undefined && single !== null;
  const clips = elements.map((clip) => clip.id);
  return styleSection({
    state,
    type,
    describeType: (type) => `${type} elements`,
    styleId: look.styleId,
    options: single === null ? look.options : single.options,
    mixed: look.mixed,
    styles,
    folds,
    files,
    onStyle: (styleId) => void state.edit({ op: 'setLook', clips, styleId }),
    onInstalled: (pack) => {
      // The clip as it is now: the dialog was open while the project could change.
      if (pack.manifest.type !== type) return;
      void state.edit({ op: 'setLook', clips, styleId: pack.manifest.id });
    },
    onOption: (key, value) => void state.edit({ op: 'setLook', clips, option: { key, value } }),
    onReset: () => void state.edit({ op: 'setLook', clips, resetOptions: true }),
    // The leaderboard's data settings have a section of their own (for several clips there is none).
    hidden: (spec) =>
      // Several clips are not given one file together: a clip's file is its own.
      ((skipFiles || single === null) && spec.kind === 'asset') ||
      (type === 'leaderboard' &&
        (single === null || ownsData) &&
        (spec.key === 'order' || isLeaderboardFilterKey(spec.key))),
    before: (chosen) => {
      if (!ownsData) return [];
      const rows = leaderboardDataRows(
        state,
        single,
        replayMods,
        chosen.options.some((spec) => spec.key === 'order'),
      );
      // One leaderboard's data is loaded for all: the first one on the time line says which.
      if (leaderboardDataFollows(state.timeline, single.id)) return rows;
      for (const row of rows) {
        row.setAttribute('inert', '');
        row.classList.add('is-disabled');
        row.dataset.tip = 'All leaderboards follow the first one on the time line';
      }
      return rows;
    },
  });
}
