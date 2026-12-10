/**
 * What choosing a style and tuning its options does to the clips whose look is shown, shared by the
 * Style sections of element clips and of cards: each change is one `setLook` of those clips, one
 * step of the studio's history.
 */

import type { StyledType } from '@ord/core';
import type { StudioState } from '../../project/studio-state.ts';
import { accentRow } from '../../ui/options-form.ts';
import type { StyleSectionInput } from './style-section.ts';

/**
 * The accent row of the clips `clips` (clips that have a theme): the accent they share (null when
 * they differ) and setting one, which is one `setThemeItem` of those clips, one step of the history.
 */
export function accentOf(
  state: StudioState,
  clips: readonly { readonly id: string; readonly theme: { readonly accent: string } }[],
): NonNullable<StyleSectionInput['accent']> {
  const ids = clips.map((clip) => clip.id);
  const first = clips[0]?.theme.accent ?? null;
  const same = clips.every((clip) => clip.theme.accent === first);
  return {
    value: same ? first : null,
    onChange: (accent) =>
      void state.edit({ op: 'setThemeItem', clips: ids, item: 'accent', value: accent }),
  };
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

/** The accent row of `clips` (clips that have a theme), for a panel that has no style section to put it in. */
export function accentRowOf(
  state: StudioState,
  clips: readonly { readonly id: string; readonly theme: { readonly accent: string } }[],
): HTMLElement {
  const { value, onChange } = accentOf(state, clips);
  return accentRow({ accent: value, onChange });
}
