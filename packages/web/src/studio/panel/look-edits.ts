/**
 * What choosing a style and tuning its options does to the clips whose look is shown, shared by the
 * Style sections of element clips and of cards: each change is one `setLook` of those clips, one
 * step of the studio's history.
 */

import { baseThemeOf } from '@ord/core';
import type { ComponentTheme, StyledType, ThemeItem, ThemeItemId } from '@ord/core';
import { letterFactsOfClip, themeItemsUsedByAny, shapeOf } from '@ord/core/edit';
import type { ThemedClip, TimelineEdit } from '@ord/core/edit';
import type { StudioState } from '../../project/studio-state.ts';
import { currentStyles } from '../../render/pack/installed-packs.ts';
import type { StyleFolds } from '../style/style-fold.ts';
import type { StyleSectionInput } from './style-section.ts';
import type { ThemeEdits } from '../../ui/theme-edits.ts';
import { themeSection } from './theme-section.ts';

/**
 * What changing the theme of the clips `clips` (clips that have one) does: each change is one
 * `setThemeItem`, `setThemeBase` or `resetThemeItems` of those clips, one step of the history (a
 * drag of a number is one step as a whole). A reset of a clip that is not based on a built-in theme
 * has nothing to go back to, so it leaves that clip out.
 */
export function themeEdits(
  state: StudioState,
  clips: readonly { readonly id: string; readonly theme: Readonly<ComponentTheme> }[],
): ThemeEdits {
  const ids = clips.map((clip) => clip.id);
  const item = (target: Readonly<ThemeItem>, value: string | number | boolean): TimelineEdit => ({
    op: 'setThemeItem',
    clips: ids,
    item: target.id as ThemeItemId,
    value,
  });
  return {
    set: (target, value) => void state.edit(item(target, value)),
    preview: (target, value) => void state.previewEdit(item(target, value)),
    // The drag's own step is named by the edit it showed; this is what a drag that showed nothing is called.
    finish: (target) => state.finish(target.label),
    cancel: () => void state.cancel(),
    setBase: (base) => void state.edit({ op: 'setThemeBase', clips: ids, base }),
    reset: (target) => {
      const based = clips
        .filter((clip) => baseThemeOf(clip.theme) !== undefined)
        .map((clip) => clip.id);
      if (based.length === 0) return;
      void state.edit({
        op: 'resetThemeItems',
        clips: based,
        ...(target === null ? {} : { item: target }),
      });
    },
  };
}

/** The Theme section of the clips `clips` (clips that have a theme), for a panel that has no style section to put it in. */
export function themeSectionOf(
  state: StudioState,
  clips: readonly ThemedClip[],
  folds: StyleFolds,
): HTMLElement {
  const shape = shapeOf(state.timeline);
  return themeSection({
    themes: clips.map((clip) => clip.theme),
    used: themeItemsUsedByAny(clips, currentStyles(), shape),
    letters: clips.map((clip) => letterFactsOfClip(clip, currentStyles(), shape)),
    owner: 'clips',
    folds,
    edits: themeEdits(state, clips),
  });
}

/**
 * The handlers of a Style section for the clips `clips`, which are all of `type` (an element's type,
 * or a card's scene): the style picked, a pack of `type` installed, an option changed, the options
 * reset.
 */
export function lookEdits(
  state: StudioState,
  clips: readonly string[],
  type: StyledType,
): Pick<StyleSectionInput, 'onStyle' | 'onInstalled' | 'onOption' | 'onReset'> {
  const ids = [...clips];
  return {
    onStyle: (styleId) => void state.edit({ op: 'setLook', clips: ids, styleId }),
    onInstalled: (pack) => {
      if (pack.manifest.type !== type) return;
      void state.edit({ op: 'setLook', clips: ids, styleId: pack.manifest.id });
    },
    onOption: (key, value) =>
      void state.edit({ op: 'setLook', clips: ids, option: { key, value } }),
    onReset: () => void state.edit({ op: 'setLook', clips: ids, resetOptions: true }),
  };
}
