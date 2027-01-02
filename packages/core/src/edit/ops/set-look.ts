/**
 * Changing the look of element and card clips (`setLook`): the style, one option, one option back
 * to not chosen, or all options back to the defaults. A style of a look (`LOOK_IDS`) brings the
 * look's theme when the clip's own is unedited (see `themeAfterStyleChange`). Every clip owns its
 * look, so the change is made to the clips named and to no other. A card is the whole picture, so a new style leaves
 * its transform alone, and the background clip under it is a clip of its own. A video's Loop is
 * also the Loop of the sound clips linked to it that play the same file.
 */

import { themeAfterStyleChange } from '../../theme/style-themes.ts';
import { resizedInPlace } from '../../styles/reference-frame.ts';
import {
  COMPARE_KEY,
  FIRST_PLAY,
  LEFT_PLAY_KEY,
  SECOND_PLAY,
  SIDE_KEY,
  SIDE_KEYS,
} from '../../styles/comparison-option.ts';
import { withOption, withoutOption } from '../../styles/kept-options.ts';
import { acceptsValue, defaultOptions } from '../../styles/option-schema.ts';
import type { OptionSpec, OptionValue } from '../../styles/option-schema.ts';
import { clipDrawsSkin, styleDrawsSkin } from '../../styles/skin-reads.ts';
import { newElementSkin } from '../clip-skins.ts';
import { keptBoxOf, withKeptBox } from '../kept-box.ts';
import type { StyleDefinition } from '../../styles/registry.ts';
import { linkedSoundsOf } from '../element-look.ts';
import { frameOfTimeline, shapeOf } from '../frame-shape.ts';
import { isBoardDataKey } from '../../widgets/board-query.ts';
import type { EditTimeline, ElementClip, SceneClip } from '../edit-timeline.ts';
import { playOf } from '../plays.ts';
import { leftPlayOf } from '../two-plays-sides.ts';
import { clipName, listed, placeOf, refuse, touch, trackLabel } from './draft.ts';
import type { Draft } from './draft.ts';
import type { Outcome } from './outcome.ts';
import type { TimelineEdit } from './timeline-edit.ts';
import { styledOwnerOf } from '../styled-owner.ts';

type SetLook = Extract<TimelineEdit, { op: 'setLook' }>;

/** A clip with a look of its own. */
type LookClip = ElementClip | SceneClip;

/** The element or card clip `id`; refuses any other clip, and one on a locked track. */
function lookClipOf(draft: Draft, id: string): LookClip {
  const { clip, track } = placeOf(draft, id);
  if (clip.kind !== 'element' && clip.kind !== 'scene') {
    refuse(`${clipName(clip)} has no look to change`);
  }
  if (track.locked) refuse(`${trackLabel(draft.tl, track)} is locked`);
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
 * Whether the option `key` of a style with `options` says which play stands where in a video of
 * two, or what is compared of the two, which a new style and a reset leave.
 */
const isOfPlays = (
  { others }: Readonly<Pick<EditTimeline, 'others'>>,
  options: readonly OptionSpec[],
  key: string,
): boolean =>
  others !== undefined &&
  (SIDE_KEYS.includes(key) ||
    (key === COMPARE_KEY && options.some((option) => option.key === LEFT_PLAY_KEY)));

/** Whether "Reset options" has an option to put back in clips of `timeline` in a style with `options`. */
export function hasOptionsToReset(
  timeline: Readonly<Pick<EditTimeline, 'others'>>,
  options: readonly OptionSpec[],
): boolean {
  return options.some(({ key }) => !isOfPlays(timeline, options, key));
}

/** What `clip` keeps for the option `key` whatever its style: see {@link freshOptions}. */
function keptValue(
  { tl }: Draft,
  clip: Readonly<LookClip>,
  { options }: Readonly<Pick<StyleDefinition, 'options'>>,
  key: string,
): OptionValue | undefined {
  const own = clip.options[key];
  if (isBoardDataKey(key)) return own;
  if (!isOfPlays(tl, options, key)) return undefined;
  if (own !== undefined) return own;
  // The style before may have had no side.
  const left = leftPlayOf(tl);
  if (key === LEFT_PLAY_KEY) return left === 1 ? FIRST_PLAY : SECOND_PLAY;
  return key !== SIDE_KEY || playOf(clip) === left ? undefined : 'right';
}

/**
 * The options of a clip drawn in `styleId` with defaults for all of them. The board data the clip
 * ranks the play by, which play stands where and what is compared are not look: they stay, on a
 * new style and on "Reset options" too. The box kept beside them stays while the style does.
 */
function freshOptions(
  draft: Draft,
  clip: Readonly<LookClip>,
  styleId: string,
): Record<string, OptionValue> {
  const style = draft.ctx.styles.get(styleId);
  if (style === undefined) refuse(`There is no style ${styleId}`);
  const options: Record<string, OptionValue> = defaultOptions(style.options);
  for (const spec of style.options) {
    const kept = keptValue(draft, clip, style, spec.key);
    if (kept !== undefined && acceptsValue(spec, kept)) options[spec.key] = kept;
  }
  return clip.styleId === styleId ? withKeptBox(options, keptBoxOf(clip.options) ?? null) : options;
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
      box === 'keep'
        ? rect
        : box === 'own' || rect === null
          ? null
          : resizedInPlace(rect, box, frameOfTimeline(draft.tl));
  }
  const drewSkin =
    clip.kind === 'element' &&
    clipDrawsSkin(draft.ctx.styles, styledOwnerOf(clip, shapeOf(draft.tl)));
  clip.options = freshOptions(draft, clip, styleId);
  const changed = clip.styleId !== styleId;
  clip.styleId = styleId;
  // A style of a look brings the look's theme, when the clip's own has not been edited;
  // choosing the style the clip already has changes nothing of it.
  if (changed) clip.theme = themeAfterStyleChange(clip.theme, styleId);
  // An element that comes to a style that draws the skin's images takes the skin and the switch
  // of the playfield clip it covers, as one put in does; it keeps them when the style changes
  // again (the value is the clip's own).
  if (clip.kind === 'element' && !drewSkin && styleDrawsSkin(style)) {
    Object.assign(
      clip,
      newElementSkin(draft.tl, clip.start, playOf(clip), draft.ctx.fallbackSkin.look),
    );
  }
}

function optionSpecOf(draft: Draft, clip: Readonly<LookClip>, key: string): OptionSpec | undefined {
  return draft.ctx.styles.get(clip.styleId)?.options.find((entry) => entry.key === key);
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
  if ('unset' in edit) {
    for (const clip of clips) {
      const spec = optionSpecOf(draft, clip, edit.unset);
      if (spec?.unset !== true) refuse(`${clipName(clip)} has no option ${edit.unset} to unset`);
      clip.options = withoutOption(clip.options, edit.unset);
    }
    return { label: `Option of ${name}` };
  }
  const { key, value } = edit.option;
  let changed = 0;
  for (const clip of clips) {
    const spec = optionSpecOf(draft, clip, key);
    if (spec === undefined) continue;
    if (!acceptsValue(spec, value)) refuse(`${String(value)} is not a value of option ${key}`);
    clip.options = withOption(clip.options, key, value);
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
