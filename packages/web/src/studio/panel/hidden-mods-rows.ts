/**
 * The `Hide mods` row of the card clips whose style reads the mods of the play: one button for
 * each mod a card can leave out (`NM` included). A button is pressed when the clip hides that
 * mod. With several cards selected a button says `Mixed` when their choices differ, and a click
 * on it hides the mod on all of them. Every click is one `setHiddenMods` step.
 */

import {
  acronymsInWrittenOrder,
  clipReadsModIcons,
  HIDEABLE_MODS,
  hiddenModsOf,
  resolveOptions,
} from '@ord/core';
import type { HideableMod, FrameShape } from '@ord/core';
import type { SceneClip } from '@ord/core/edit';
import { shapeOf, styledOwnerOf } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { currentStyles } from '../../render/pack/installed-packs.ts';
import { formRow } from '../../ui/options-form.ts';
import { withTip } from './parts.ts';
import type { StudioState } from '../../project/studio-state.ts';

/** What the row says on hover. */
const HIDDEN_MODS_TIP =
  'Mods this clip does not draw, whatever the play. NM is drawn for a play without mods. When every mod of the play is hidden, none is drawn.';

/** What it adds when the card's style is not drawing mods at all. */
const SHOW_MODS_OFF_TIP = ' Show mods is off for this card, so none is drawn.';

/** The card clips among `clips` whose style reads the mods of the play. */
export function clipsWithHideableMods(
  clips: readonly { readonly kind: string }[],
  shape: FrameShape,
): SceneClip[] {
  const styles = currentStyles();
  return clips.filter(
    (clip): clip is SceneClip =>
      clip.kind === 'scene' && clipReadsModIcons(styles, styledOwnerOf(clip as SceneClip, shape)),
  );
}

/** Whether the style of `card` draws its mods (its `Show mods` option is on, or it has none). */
function drawsMods(card: SceneClip): boolean {
  const style = currentStyles().get(card.styleId);
  if (style === undefined) return true;
  return resolveOptions(style.options, card.options).values.showMods !== false;
}

/** The `Hide mods` row of `clips`; nothing when none of them is a card that reads mods. */
export function hiddenModsRows(
  state: StudioState,
  clips: readonly { readonly kind: string }[],
): HTMLElement[] {
  const cards = clipsWithHideableMods(clips, shapeOf(state.timeline));
  if (cards.length === 0) return [];
  const ids = cards.map((card) => card.id);
  const lists = cards.map((card) => hiddenModsOf(card.hiddenMods));
  const buttons = acronymsInWrittenOrder(HIDEABLE_MODS).map((mod: HideableMod) => {
    const count = lists.filter((list) => list.includes(mod)).length;
    const pressed = count === lists.length ? 'true' : count === 0 ? 'false' : 'mixed';
    const button = el('button', {
      class: `auto-mod mod--${mod}`,
      text: mod,
      attrs: {
        type: 'button',
        'aria-pressed': pressed,
        'data-hide-mod': mod,
        'data-focus-key': `hide-${mod}`,
      },
    });
    // A pressed button shows the mod again; any other hides it on every card.
    button.addEventListener('click', () => {
      void state.edit({ op: 'setHiddenMods', clips: ids, mods: [mod], hidden: pressed !== 'true' });
    });
    return button;
  });
  const row = formRow(
    'Hide mods',
    el('div', { class: 'hide-mods', attrs: { role: 'group', 'aria-label': 'Hide mods' } }, buttons),
    'hiddenMods',
  );
  row.classList.add('studio-row--stack');
  const off = cards.every((card) => !drawsMods(card));
  for (const button of buttons) button.disabled = off;
  if (off) row.dataset.greyed = 'true';
  return [withTip(row, off ? HIDDEN_MODS_TIP + SHOW_MODS_OFF_TIP : HIDDEN_MODS_TIP)];
}
