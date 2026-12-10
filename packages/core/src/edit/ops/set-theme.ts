/**
 * Changing the component theme of the clips that have one (`setThemeItem`, `setThemeBase`,
 * `resetThemeItems`): the elements, the cards and the failure effects. Every clip owns its theme,
 * so an edit is made to the clips named and to no other, and every layer of the theme it gives a
 * clip is a new object (nothing is shared with another clip or a built-in theme). The rest of a
 * theme stays as it was.
 */

import { isBuiltinThemeId } from '../../theme/theme.ts';
import {
  ThemeItemError,
  baseThemeOf,
  themeItemOf,
  withBuiltinTheme,
  withThemeItem,
  withThemeItemReset,
  withThemeReset,
} from '../../theme/theme-items.ts';
import type { ThemeItem } from '../../theme/theme-items.ts';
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

export function setThemeItem(draft: Draft, edit: SetThemeItem): Outcome {
  const item = itemOf(edit.item);
  const { clips, name } = themedClips(draft, edit.clips);
  for (const clip of clips) {
    try {
      clip.theme = withThemeItem(clip.theme, item, edit.value);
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

/** The four judgement colours, which the Inspector shows (and puts back) as one row. */
const JUDGEMENT_ITEMS = ['judgement.great', 'judgement.ok', 'judgement.meh', 'judgement.miss'];

export function resetThemeItems(draft: Draft, edit: ResetThemeItems): Outcome {
  const items =
    edit.item === undefined
      ? null
      : (edit.item === 'judgements' ? JUDGEMENT_ITEMS : [edit.item]).map(itemOf);
  const what = edit.item === 'judgements' ? 'Judgements' : items?.[0]?.label;
  const { clips, name } = themedClips(draft, edit.clips);
  for (const clip of clips) {
    if (baseThemeOf(clip.theme) === undefined) {
      refuse(`The theme of ${clipName(clip)} is not based on a built-in theme`);
    }
    let theme = clip.theme;
    if (items === null) theme = withThemeReset(theme);
    else for (const item of items) theme = withThemeItemReset(theme, item);
    clip.theme = theme;
  }
  return { label: items === null ? `Reset theme of ${name}` : `Reset ${what} of ${name}` };
}
