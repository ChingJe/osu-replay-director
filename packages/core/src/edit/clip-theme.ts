/**
 * The component theme of the clips of a time line. Every element clip, card and failure effect
 * has its own theme; a clip put in later starts with that of the first themed clip there is, as a
 * new card starts with the look of the first card of its kind, so that what is put in looks like
 * what is there.
 */

import { copyData } from '../field-checks.ts';
import type { ComponentTheme } from '../theme/theme.ts';
import type { EditTimeline, ElementClip, FailClip, SceneClip } from './edit-timeline.ts';

/** A clip that is drawn with a component theme of its own. */
export type ThemedClip = ElementClip | SceneClip | FailClip;

/** Every clip with a theme, track by track (enabled or not). */
export function themedClipsOf(timeline: Pick<EditTimeline, 'video'>): ThemedClip[] {
  return timeline.video.flatMap((track) =>
    track.clips.filter(
      (clip): clip is ThemedClip =>
        clip.kind === 'element' || clip.kind === 'scene' || clip.kind === 'fail',
    ),
  );
}

/**
 * The theme a clip put in later starts with: a copy of that of the themed clip that starts first
 * (of two that start together, the one on the lower track), else a copy of `fallback`.
 */
export function newClipTheme(
  timeline: Pick<EditTimeline, 'video'>,
  fallback: Readonly<ComponentTheme>,
): ComponentTheme {
  let first: ThemedClip | null = null;
  // Tracks are listed from the lowest, so a clip starting at the same time later does not replace it.
  for (const clip of themedClipsOf(timeline))
    if (first === null || clip.start < first.start) first = clip;
  return copyData(first?.theme ?? fallback) as ComponentTheme;
}

/**
 * `timeline` with a copy of `theme` on every clip of the kinds `kinds` (an element, a card, a
 * failure effect); the other clips and everything else stay. For a layout preset made by version 1
 * that has a theme but not the parts that carry one now, which is pasted into the clips it
 * would have reached.
 */
export function withClipTheme(
  timeline: Readonly<EditTimeline>,
  theme: Readonly<ComponentTheme>,
  kinds: readonly ThemedClip['kind'][],
): EditTimeline {
  const result = copyData(timeline) as EditTimeline;
  for (const clip of themedClipsOf(result)) {
    if (kinds.includes(clip.kind)) clip.theme = copyData(theme) as ComponentTheme;
  }
  return result;
}
