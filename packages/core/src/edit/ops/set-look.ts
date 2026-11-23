/**
 * Changing the look of element clips (`setLook`): the style, one option, or all options back to
 * the defaults. Every clip owns its look, so the change is made to the clips named and to no other,
 * whatever their element type or style share. A video's Loop is also the Loop of the sound clips
 * linked to it that play the same file.
 */

import { resizedInPlace } from '../../layout/resolution.ts';
import { isLeaderboardFilterKey } from '../../style-pack/leaderboard-filter-options.ts';
import { acceptsValue, defaultOptions } from '../../styles/option-schema.ts';
import type { OptionValue } from '../../styles/option-schema.ts';
import { elementClipFile } from '../element-look.ts';
import type { ElementClip } from '../edit-timeline.ts';
import { clipName, listed, partnersOf, placeOf, refuse, touch } from './draft.ts';
import type { Draft } from './draft.ts';
import type { Outcome } from './outcome.ts';
import type { TimelineEdit } from './timeline-edit.ts';

type SetLook = Extract<TimelineEdit, { op: 'setLook' }>;

/** The element clip `id`; refuses any other clip. */
function elementClipOf(draft: Draft, id: string): ElementClip {
  const { clip } = placeOf(draft, id);
  if (clip.kind !== 'element') refuse(`${clipName(draft, clip)} has no look to change`);
  return clip;
}

/** What a step is called after the clips it changes: the clip's name, or the count. */
function subject(draft: Draft, clips: readonly ElementClip[]): string {
  return clips.length === 1 ? clipName(draft, clips[0]!) : `${clips.length} clips`;
}

/**
 * The options of a clip drawn in `styleId` with defaults for all of them. A leaderboard's order
 * and mods filter are data, not look: they stay whatever the style does (a new style, and "Reset
 * options" too).
 */
function freshOptions(
  draft: Draft,
  clip: Readonly<ElementClip>,
  styleId: string,
): Record<string, OptionValue> {
  const style = draft.ctx.styles.get(styleId);
  if (style === undefined) refuse(`There is no style ${styleId}`);
  const options: Record<string, OptionValue> = defaultOptions(style.options);
  if (clip.type === 'leaderboard') {
    for (const spec of style.options) {
      const kept = clip.options[spec.key];
      if ((spec.key === 'order' || isLeaderboardFilterKey(spec.key)) && kept !== undefined) {
        options[spec.key] = kept;
      }
    }
  }
  return options;
}

function setStyle(draft: Draft, clip: ElementClip, styleId: string): void {
  const style = draft.ctx.styles.get(styleId);
  if (style === undefined || style.type !== clip.type) {
    refuse(`Style ${styleId} is not one of a ${clip.type}`);
  }
  const box = draft.ctx.boxOnStyleChange(clip.styleId, styleId);
  const { rect } = clip.transform;
  clip.transform.rect =
    box === 'keep' ? rect : box === 'own' || rect === null ? null : resizedInPlace(rect, box);
  clip.options = freshOptions(draft, clip, styleId);
  clip.styleId = styleId;
}

/** The sound clips linked to video clip `clip` that play the file it shows. */
function soundsOfVideo(draft: Draft, clip: Readonly<ElementClip>) {
  const file = elementClipFile(clip, draft.ctx.styles);
  return partnersOf(draft, clip.id).flatMap((id) => {
    const partner = placeOf(draft, id).clip;
    return partner.kind === 'media' && partner.source.asset.sha256 === file ? [partner] : [];
  });
}

export function setLook(draft: Draft, edit: SetLook): Outcome {
  const clips = listed(draft, edit.clips).map((id) => elementClipOf(draft, id));
  for (const clip of clips) touch(draft, clip.id);
  const name = subject(draft, clips);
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
    clip.options = { ...clip.options, [key]: value };
    changed++;
    if (clip.type === 'video' && key === 'loop' && typeof value === 'boolean') {
      for (const sound of soundsOfVideo(draft, clip)) {
        touch(draft, sound.id, 'partner');
        sound.loop = value;
      }
    }
  }
  if (changed === 0) refuse(`${name} has no option ${key}`);
  return { label: `Option of ${name}` };
}
