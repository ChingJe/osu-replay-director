/**
 * Changing the look of element and card clips (`setLook`): the style, one option, or all options
 * back to the defaults. Every clip owns its look, so the change is made to the clips named and to
 * no other, whatever their type or style share. A card is the whole picture, so a new style leaves
 * its transform alone, and the background clip under it is a clip of its own. A video's Loop is
 * also the Loop of the sound clips linked to it that play the same file.
 */

import { resizedInPlace } from '../../styles/reference-frame.ts';
import { acceptsValue, defaultOptions } from '../../styles/option-schema.ts';
import type { OptionValue } from '../../styles/option-schema.ts';
import { linkedSoundsOf } from '../element-look.ts';
import { LEADERBOARD_SIZE_KEY } from '../../widgets/leaderboard-size.ts';
import {
  OTHER_ROWS_KEY,
  OTHER_ROWS_LOOKS,
  OTHER_ROWS_LOOK_KEY,
} from '../../widgets/leaderboard-other-rows.ts';
import { isLeaderboardDataKey, leaderboardOrderOf, leaderboardSizeOf } from '../stored-options.ts';
import type { ElementClip, SceneClip } from '../edit-timeline.ts';
import { clipName, listed, placeOf, refuse, touch } from './draft.ts';
import type { Draft } from './draft.ts';
import type { Outcome } from './outcome.ts';
import type { TimelineEdit } from './timeline-edit.ts';

type SetLook = Extract<TimelineEdit, { op: 'setLook' }>;

/** A clip with a look of its own. */
type LookClip = ElementClip | SceneClip;

/** The element or card clip `id`; refuses any other clip. */
function lookClipOf(draft: Draft, id: string): LookClip {
  const { clip } = placeOf(draft, id);
  if (clip.kind !== 'element' && clip.kind !== 'scene') {
    refuse(`${clipName(clip)} has no look to change`);
  }
  return clip;
}

/** The type of the styles a clip can be drawn in: an element's type, or a card's scene. */
function styleTypeOf(clip: Readonly<LookClip>): string {
  return clip.kind === 'scene' ? clip.scene : clip.type;
}

/** What a step is called after the clips it changes: the clip's name, or the count. */
function subject(clips: readonly LookClip[]): string {
  return clips.length === 1 ? clipName(clips[0]!) : `${clips.length} clips`;
}

/**
 * The options of a clip drawn in `styleId` with defaults for all of them. A leaderboard's order,
 * size and mods filter are data, not look: they stay whatever the style does (a new style, and
 * "Reset options" too).
 */
function freshOptions(
  draft: Draft,
  clip: Readonly<LookClip>,
  styleId: string,
): Record<string, OptionValue> {
  const style = draft.ctx.styles.get(styleId);
  if (style === undefined) refuse(`There is no style ${styleId}`);
  const options: Record<string, OptionValue> = defaultOptions(style.options);
  if (clip.kind === 'element' && clip.type === 'leaderboard') {
    for (const spec of style.options) {
      if (!isLeaderboardDataKey(spec.key)) continue;
      // The order and size the leaderboard has now are the ones that stay (by score and the
      // most scores when it stored none).
      const kept =
        spec.key === 'order'
          ? leaderboardOrderOf(draft.ctx.styles, clip)
          : spec.key === LEADERBOARD_SIZE_KEY
            ? String(leaderboardSizeOf(draft.ctx.styles, clip))
            : clip.options[spec.key];
      if (kept !== undefined) options[spec.key] = kept;
    }
  }
  return options;
}

function setStyle(draft: Draft, clip: LookClip, styleId: string): void {
  const style = draft.ctx.styles.get(styleId);
  if (style === undefined || style.type !== styleTypeOf(clip)) {
    refuse(`Style ${styleId} is not one of a ${styleTypeOf(clip)}`);
  }
  if (clip.kind === 'element') {
    const box = draft.ctx.boxOnStyleChange(clip.styleId, styleId);
    const { rect } = clip.transform;
    clip.transform.rect =
      box === 'keep' ? rect : box === 'own' || rect === null ? null : resizedInPlace(rect, box);
  }
  clip.options = freshOptions(draft, clip, styleId);
  clip.styleId = styleId;
}

export function setLook(draft: Draft, edit: SetLook): Outcome {
  const clips = listed(draft, edit.clips).map((id) => lookClipOf(draft, id));
  for (const clip of clips) touch(draft, clip.id);
  const name = subject(clips);
  if ('styleId' in edit) {
    for (const clip of clips) setStyle(draft, clip, edit.styleId);
    return { label: `Style of ${name}` };
  }
  if ('resetOptions' in edit) {
    for (const clip of clips) clip.options = freshOptions(draft, clip, clip.styleId);
    return { label: `Reset options of ${name}` };
  }
  const { key, value } = edit.option;
  let changed = 0;
  for (const clip of clips) {
    const spec = draft.ctx.styles.get(clip.styleId)?.options.find((entry) => entry.key === key);
    if (spec === undefined) continue;
    if (!acceptsValue(spec, value)) refuse(`${String(value)} is not a value of option ${key}`);
    // Dimming the other rows by the option leaves the way a saved Arc leaderboard dimmed them.
    const leavesEarlier =
      key === OTHER_ROWS_KEY && clip.options[OTHER_ROWS_LOOK_KEY] === OTHER_ROWS_LOOKS.earlier;
    clip.options = {
      ...clip.options,
      [key]: value,
      ...(leavesEarlier ? { [OTHER_ROWS_LOOK_KEY]: OTHER_ROWS_LOOKS.rows } : {}),
    };
    changed++;
    if (
      clip.kind === 'element' &&
      clip.type === 'video' &&
      key === 'loop' &&
      typeof value === 'boolean'
    ) {
      for (const sound of linkedSoundsOf(draft.tl, clip, draft.ctx.styles)) {
        touch(draft, sound.id, 'partner');
        sound.loop = value;
      }
    }
  }
  if (changed === 0) refuse(`${name} has no option ${key}`);
  return { label: `Option of ${name}` };
}
