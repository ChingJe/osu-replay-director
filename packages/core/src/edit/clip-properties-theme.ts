/**
 * The properties of the catalogue (see `clip-properties.ts`) that are the items of a clip's own
 * component theme: `Based on` (`theme:base`) and one for each item of a theme
 * (`theme:<item id>`, see `THEME_ITEMS`). They are listed from the list of items, so an item
 * that is added is in the catalogue without another place being changed. Whether the clip's style
 * draws an item does not matter here: a value of an item the inspector greys is stored on the
 * clip all the same.
 */

import { BUILTIN_THEME_IDS } from '../theme/theme.ts';
import { THEME_ITEMS, themeItemSamples, themeItemValue } from '../theme/theme-items.ts';
import type { ThemeItemId } from '../theme/theme-items.ts';
import type { AnyClip, ClipProperty, PropertyOwner } from './clip-properties.ts';
import type { ElementClip, FailClip, SceneClip } from './edit-timeline.ts';

/** The clips that have a component theme of their own. */
const themed = (clip: Readonly<AnyClip>): clip is ElementClip | SceneClip | FailClip =>
  clip.kind === 'element' || clip.kind === 'scene' || clip.kind === 'fail';

/**
 * The properties of the component theme. `styledOwners` are the owners of the clips that have a
 * style (an element, a card); a failure effect has a theme too.
 */
export function themeProperties(styledOwners: readonly PropertyOwner[]): ClipProperty[] {
  const owners: readonly PropertyOwner[] = [...styledOwners, 'fail'];
  return [
    {
      id: 'theme:base',
      row: null,
      owners,
      applies: themed,
      samples: (clip) =>
        BUILTIN_THEME_IDS.filter((id) => id !== (clip as ElementClip).theme.baseId).slice(0, 1),
      edit: (target, value) => ({
        op: 'setThemeBase',
        clips: [target.clip.id],
        base: value as (typeof BUILTIN_THEME_IDS)[number],
      }),
    },
    ...THEME_ITEMS.map((item): ClipProperty => ({
      id: `theme:${item.id}`,
      // The inspector has a row for the accent only; the other items get theirs with its Theme section.
      row: item.id === 'accent' ? 'theme:accent' : null,
      owners,
      applies: themed,
      // One sample is enough: the independence check runs every property for every style.
      samples: (clip) =>
        themeItemSamples(item, themeItemValue((clip as ElementClip).theme, item)).slice(0, 1),
      edit: (target, value) => ({
        op: 'setThemeItem',
        clips: [target.clip.id],
        item: item.id as ThemeItemId,
        value: value as string | number | boolean,
      }),
    })),
  ];
}
