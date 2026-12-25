/**
 * Versions 0.1.0 to 0.4.0 stored a style for the failure effect: on its clip, with the theme the
 * style "freeze" was drawn with, and in a layout preset's time line rules. All are dropped on read.
 */

import { isPlainObject } from '../field-checks.ts';

/** The styles those versions stored. Any other is left, for the checks that follow to refuse. */
const STORED_STYLES: readonly unknown[] = [undefined, 'classic', 'freeze'];

type Step = (value: unknown) => unknown;

/** `holder` with its `key` passed through `step`; the very value when nothing changes. */
function within(key: string, step: Step): Step {
  return (holder) => {
    if (!isPlainObject(holder) || !(key in holder)) return holder;
    const value = step(holder[key]);
    return value === holder[key] ? holder : { ...holder, [key]: value };
  };
}

/** Each entry of a list passed through `step`; the very list when nothing changes. */
function each(step: Step): Step {
  return (list) => {
    if (!Array.isArray(list)) return list;
    const next = list.map(step);
    return next.every((entry, index) => entry === list[index]) ? list : next;
  };
}

function withoutClipStyle(clip: unknown): unknown {
  if (!isPlainObject(clip) || clip.kind !== 'fail' || !STORED_STYLES.includes(clip.style)) {
    return clip;
  }
  if (!('style' in clip) && !('theme' in clip)) return clip;
  const { style: _style, theme: _theme, ...rest } = clip;
  return rest;
}

function withoutRuleStyle(failure: unknown): unknown {
  if (!isPlainObject(failure) || !('style' in failure) || !STORED_STYLES.includes(failure.style)) {
    return failure;
  }
  const { style: _style, ...rest } = failure;
  return rest;
}

/**
 * The stored project or export job `stored` with no style or theme on the failure effects of its
 * time line; the very value when none had one.
 */
export const withoutFailureStyle: Step = within(
  'timeline',
  within('video', each(within('clips', each(withoutClipStyle)))),
);

/** The stored layout preset `stored` with no style in its time line rules; the same otherwise. */
export const presetWithoutFailureStyle: Step = within(
  'parts',
  within('timeline', within('failure', withoutRuleStyle)),
);
