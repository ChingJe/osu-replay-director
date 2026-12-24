/**
 * Changing the component theme of the clips that have one (`setThemeItem`, `setThemeBase`,
 * `resetThemeItems`): the elements, the cards and the failure effects. Every clip owns its theme,
 * so an edit is made to the clips named and to no other, and every layer of the theme it gives a
 * clip is a new object (nothing is shared with another clip or a built-in theme). The rest of a
 * theme stays as it was.
 */

import { outlineDefault } from '../../style-packs/outline-defaults.ts';
import { isBuiltinThemeId } from '../../theme/theme.ts';
import {
  AUTO_ITEM,
  ThemeItemError,
  baseThemeOf,
  themeItemOf,
  themeResetItems,
  withBuiltinTheme,
  withThemeItem,
  withThemeItemReset,
  withThemeReset,
} from '../../theme/theme-items.ts';
import type { ThemeItem, ThemeItemValue, ThemeResetTarget } from '../../theme/theme-items.ts';
import { outlineFactsOfClip } from '../clip-theme.ts';
import type { ElementClip, FailClip, SceneClip } from '../edit-timeline.ts';
import { clipName, listed, placeOf, refuse, touch } from './draft.ts';
import type { Draft } from './draft.ts';
import type { Outcome } from './outcome.ts';
import type { TimelineEdit } from './timeline-edit.ts';

type SetThemeItem = Extract<TimelineEdit, { op: 'setThemeItem' }>;
type SetThemeBase = Extract<TimelineEdit, { op: 'setThemeBase' }>;
type ResetThemeItems = Extract<TimelineEdit, { op: 'resetThemeItems' }>;

/** The element, card or failure clip `id`; refuses any other clip. */
function themedClipOf(draft: Draft, id: string): ElementClip | SceneClip | FailClip {
  const { clip } = placeOf(draft, id);
  if (clip.kind !== 'element' && clip.kind !== 'scene' && clip.kind !== 'fail') {
    refuse(`${clipName(clip)} has no theme`);
  }
  return clip;
}

/** The clips an edit lists, all themed, marked as changed; and what the step is called after them. */
function themedClips(
  draft: Draft,
  ids: readonly string[],
): { clips: (ElementClip | SceneClip | FailClip)[]; name: string } {
  const clips = listed(draft, ids).map((id) => themedClipOf(draft, id));
  for (const clip of clips) touch(draft, clip.id);
  return { clips, name: clips.length === 1 ? clipName(clips[0]!) : `${clips.length} clips` };
}

/** The item `id`; refuses an id that is none. */
function itemOf(id: string): ThemeItem {
  const item = themeItemOf(id);
  if (item === undefined) refuse(`There is no theme item ${id}`);
  return item;
}

/** `value`, or nothing of its own for `clip` where an outline item has that value without one. */
function stored(
  draft: Draft,
  clip: Readonly<ElementClip | SceneClip | FailClip>,
  item: ThemeItem,
  value: ThemeItemValue,
): ThemeItemValue {
  if (item.optional !== true || value === AUTO_ITEM) return value;
  const { own } = outlineFactsOfClip(clip, draft.ctx.styles);
  return value === outlineDefault(clip.theme, own, item) ? AUTO_ITEM : value;
}

export function setThemeItem(draft: Draft, edit: SetThemeItem): Outcome {
  const item = itemOf(edit.item);
  const { clips, name } = themedClips(draft, edit.clips);
  for (const clip of clips) {
    try {
      clip.theme = withThemeItem(clip.theme, item, stored(draft, clip, item, edit.value));
    } catch (error) {
      if (error instanceof ThemeItemError) refuse(error.message);
      throw error;
    }
  }
  return { label: `${item.label} of ${name}` };
}

export function setThemeBase(draft: Draft, edit: SetThemeBase): Outcome {
  if (!isBuiltinThemeId(edit.base)) refuse(`There is no built-in theme ${String(edit.base)}`);
  const { clips, name } = themedClips(draft, edit.clips);
  for (const clip of clips) clip.theme = withBuiltinTheme(edit.base);
  return { label: `Theme of ${name}` };
}

/** The items a reset of `target` puts back; refuses a target that is none. */
function resetOf(target: ThemeResetTarget): ReturnType<typeof themeResetItems> {
  try {
    return themeResetItems(target);
  } catch (error) {
    if (error instanceof ThemeItemError) refuse(error.message);
    throw error;
  }
}

export function resetThemeItems(draft: Draft, edit: ResetThemeItems): Outcome {
  const target = edit.item === undefined ? null : resetOf(edit.item);
  const { clips, name } = themedClips(draft, edit.clips);
  for (const clip of clips) {
    if (baseThemeOf(clip.theme) === undefined) {
      refuse(`The theme of ${clipName(clip)} is not based on a built-in theme`);
    }
    let theme = clip.theme;
    if (target === null) theme = withThemeReset(theme);
    else for (const item of target.items) theme = withThemeItemReset(theme, item);
    clip.theme = theme;
  }
  return {
    label: target === null ? `Reset theme of ${name}` : `Reset ${target.label} of ${name}`,
  };
}
