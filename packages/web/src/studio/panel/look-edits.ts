/**
 * What choosing a style and tuning its options does to the clips whose look is shown, shared by the
 * Style sections of element clips and of cards: each change is one `setLook` of those clips, one
 * step of the studio's history.
 */

import type { StyledType } from '@ord/core';
import type { StudioState } from '../../project/studio-state.ts';
import type { StyleSectionInput } from './style-section.ts';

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
