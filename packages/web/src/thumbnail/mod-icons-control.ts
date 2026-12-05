/**
 * The thumbnail's `Mod icons` choice, after its `Accent` above the canvas: `Text badges` or one
 * skin of the library. It is this thumbnail's own (a clip of the video does not follow it), and
 * one step of the project's history.
 */

import { withThumbnailSkin } from '@ord/core';
import type { SkinInfo } from '@ord/core';
import { el } from '../dom.ts';
import { call } from '../ipc.ts';
import type { StudioState } from '../project/studio-state.ts';
import { skinOptionLabel, skinOptions } from '../skin/skin-options.ts';
import { Select } from '../ui/select.ts';

/** What the control says on hover. */
const TIP =
  'Draw each mod of this thumbnail with the icon of this skin. A mod the skin has no icon for keeps its text badge. This is the thumbnail’s own choice.';

/** The value of the first option: no skin, the text badges. */
const TEXT_BADGES = '';

/** The control and what redraws it when the project changed. */
export interface ModIconsControl {
  readonly element: HTMLElement;
  /** The project changed: the select shows the thumbnail's choice. */
  update(): void;
}

/** The `Mod icons` control of the thumbnail of `state`'s project. */
export function createModIconsControl(state: StudioState): ModIconsControl {
  let skins: readonly SkinInfo[] = [];
  const choice = (): string => state.project.thumbnail.skinId ?? TEXT_BADGES;
  const options = () => {
    const chosen = choice();
    return [
      { value: TEXT_BADGES, label: 'Text badges' },
      ...(chosen === TEXT_BADGES
        ? skins.map((skin) => ({ value: skin.id, label: skinOptionLabel(skin) }))
        : skinOptions(skins, chosen)),
    ];
  };
  const select = new Select<string>({
    label: 'Mod icons',
    name: 'thumb-mod-icons',
    small: true,
    options: options(),
    value: choice(),
    onChange: (value) => {
      state.commit(
        {
          thumbnail: withThumbnailSkin(
            state.project.thumbnail,
            value === TEXT_BADGES ? null : value,
          ),
        },
        'Mod icons of Thumbnail',
      );
    },
  });
  select.element.dataset.prop = 'thumbnail.skinId';
  const element = el(
    'span',
    { class: 'thumb-accent', attrs: { 'data-tip': TIP, 'data-thumb': 'mod-icons' } },
    [el('span', { text: 'Mod icons' }), select.element],
  );
  void call('library.listSkins', {}).then(
    (list: SkinInfo[]) => {
      skins = list;
      select.setOptions(options());
      select.setValue(choice());
    },
    () => undefined,
  );
  return {
    element,
    update: () => {
      select.setOptions(options());
      select.setValue(choice());
    },
  };
}
