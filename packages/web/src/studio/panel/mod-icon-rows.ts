/**
 * The `Mod icons` row of the clips whose style draws the icons of mods (a leaderboard in the
 * Arc look, a card whose style reads `item.icon`): `Text badges` or one skin of the library, the
 * clip's own choice. With several clips selected the row is written to each clip that draws
 * icons, and says `Mixed` when their choices differ. Every change is one `setModIcons` step.
 */

import { clipReadsModIcons } from '@ord/core';
import type { SkinInfo } from '@ord/core';
import type { ElementClip, SceneClip } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { sharedValue, MIXED_TIP } from '../../project/skin-gameplay.ts';
import { currentStyles } from '../../render/pack/installed-packs.ts';
import { windowModIcons } from '../../render/media/mod-icon-store.ts';
import { skinOptionLabel, skinOptions } from '../../skin/skin-options.ts';
import { hintMark } from '../../ui/hint-line.ts';
import { formRow } from '../../ui/options-form.ts';
import { Select } from '../../ui/select.ts';
import { withTip } from './parts.ts';
import { knownSkins, listSkins } from './skin-list.ts';
import type { StudioState } from '../../project/studio-state.ts';

/** What the row says on hover. */
const MOD_ICONS_TIP =
  'Draw each mod with the icon of this skin. A mod the skin has no icon for keeps its text badge. This is the clip’s own choice: changing the gameplay clip’s skin does not change it.';

/** What is shown when the skin chosen has no icon of any mod. */
const NO_MOD_ICONS = 'This skin has no mod icons, so the mods are drawn as text badges.';

/** The value of the first option of the list: no skin, the badges the app draws. */
const TEXT_BADGES = '';

/**
 * The element and card clips among `clips` whose style draws mod icons (the same clips the
 * property catalogue lists the row for, and `setModIcons` takes).
 */
export function clipsWithModIcons(
  clips: readonly { readonly kind: string }[],
): (ElementClip | SceneClip)[] {
  const styles = currentStyles();
  return clips.filter((clip): clip is ElementClip | SceneClip => {
    if (clip.kind === 'element') {
      const { type, styleId } = clip as ElementClip;
      return clipReadsModIcons(styles, { type, styleId });
    }
    if (clip.kind !== 'scene') return false;
    const { scene, styleId } = clip as SceneClip;
    return clipReadsModIcons(styles, { type: scene, styleId });
  });
}

/**
 * The `Mod icons` row of `clips`, with a mark beside its list when the skin chosen has no icon at
 * all; nothing when none of the clips draws icons.
 */
export function modIconRows(
  state: StudioState,
  clips: readonly { readonly kind: string }[],
): HTMLElement[] {
  const drawing = clipsWithModIcons(clips);
  if (drawing.length === 0) return [];
  const ids = drawing.map((clip) => clip.id);
  const shared = sharedValue(drawing.map((clip) => clip.skinId ?? TEXT_BADGES));
  const textBadges = { value: TEXT_BADGES, label: 'Text badges' };
  const options = (skins: readonly SkinInfo[]) => [
    textBadges,
    ...(shared === null || shared === TEXT_BADGES
      ? skins.map((skin) => ({ value: skin.id, label: skinOptionLabel(skin) }))
      : skinOptions(skins, shared)),
  ];
  const select = new Select<string>({
    label: 'Mod icons',
    name: 'clip-mod-icons',
    small: true,
    options: options(knownSkins()),
    value: shared,
    emptyLabel: 'Mixed',
    onChange: (value) => {
      void state.edit({
        op: 'setModIcons',
        clips: ids,
        skinId: value === TEXT_BADGES ? null : value,
      });
    },
  });
  // The skins are the library's, the list the gameplay clip's Skin has.
  void listSkins().then(
    (skins) => {
      if (!select.element.isConnected) return;
      select.setOptions(options(skins));
      select.setValue(shared);
    },
    () => undefined,
  );
  const none = hintMark('mod-icons', NO_MOD_ICONS);
  none.hidden = true;
  const control = el('div', { class: 'studio-row__hinted' }, [none, select.element]);
  const row = formRow('Mod icons', control, 'modIcons');
  // What the choice has, for the tests: `text`, `loading` while the skin's icons are read, then
  // `some` or `none` (as the thumbnail's control says it); a mixed choice has none of them.
  const mark = (): void => {
    if (shared === null) delete row.dataset.icons;
    else row.dataset.icons = windowModIcons().mark(shared === TEXT_BADGES ? null : shared);
  };
  mark();
  if (shared === null) {
    row.dataset.mixed = 'true';
    row.dataset.tip = MIXED_TIP;
  } else withTip(row, MOD_ICONS_TIP);
  // A skin that has no icon says so as soon as its files are read.
  if (shared !== null && shared !== TEXT_BADGES) {
    const store = windowModIcons();
    const show = (): void => {
      mark();
      none.hidden = store.hasIcons(shared) !== false;
    };
    show();
    const stop = store.subscribe(() => {
      if (!row.isConnected) stop();
      else show();
    });
    void store.ready([shared]).then(show);
  }
  return [row];
}
