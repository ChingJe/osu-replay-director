/**
 * The component theme of the clips of a time line. Every element clip and card has its own
 * theme; a clip put in later starts with that of the first themed clip there is, as a
 * new card starts with the look of the first card of its kind, so that what is put in looks like
 * what is there.
 */

import { copyData } from '../field-checks.ts';
import type { LetterFacts } from '../style-packs/letter-reads.ts';
import { isPackStyle, themeItemsUsed } from '../style-packs/theme-reads.ts';
import type { ComponentTheme } from '../theme/theme.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import type { FrameShape } from '../styles/reference-frame.ts';
import { themeResetItems } from '../theme/theme-items.ts';
import type { ThemeItemId } from '../theme/theme-items.ts';
import { drawnStyle, letterFactsOfClip } from './clip-letters.ts';
import type { EditTimeline, ElementClip, SceneClip } from './edit-timeline.ts';

/** A clip that is drawn with a component theme of its own. */
export type ThemedClip = ElementClip | SceneClip;

/** Every clip with a theme, track by track (enabled or not). */
export function themedClipsOf(timeline: Pick<EditTimeline, 'video'>): ThemedClip[] {
  return timeline.video.flatMap((track) =>
    track.clips.filter(
      (clip): clip is ThemedClip => clip.kind === 'element' || clip.kind === 'scene',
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
 * `timeline` with a copy of `theme` on every clip of the kinds `kinds` (an element, a card); the
 * other clips and everything else stay. For a layout preset made by version 1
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

/** `Text shadow` and the rows behind it. */
const SHADOW_ITEMS = themeResetItems('textShadow').items.map((item) => item.id as ThemeItemId);

/** The items the program draws on every text of a style pack, whatever the pack reads. */
const PACK_TEXT_ITEMS: readonly ThemeItemId[] = [
  'textOutline',
  'textOutlineColour',
  ...SHADOW_ITEMS,
];

/** The items of the groups some letters of `facts` fall into. */
const groupItems = ({ groups }: LetterFacts): ThemeItemId[] =>
  [...groups].flatMap((group) => [`textOutline.${group}`, `textOutlineColour.${group}`] as const);

/**
 * The items of its own theme `clip` is drawn from: those its style reads (see `themeItemsUsed`).
 * An item that is not in it can be set all the same (the value is kept for a style that draws
 * from it), but changes nothing drawn.
 */
export function themeItemsUsedBy(
  clip: Readonly<ThemedClip>,
  styles: StyleRegistry,
  shape: FrameShape,
): ReadonlySet<ThemeItemId> {
  const drawn = drawnStyle(clip, styles, shape);
  if (drawn === null) return new Set();
  const read = themeItemsUsed(drawn.style, drawn.options);
  if (!isPackStyle(drawn.style)) return read;
  const letters = groupItems(letterFactsOfClip(clip, styles, shape));
  return new Set([...read, ...PACK_TEXT_ITEMS, ...letters]);
}

/** The items at least one of `clips` is drawn from: what an edit of several clips can change. */
export function themeItemsUsedByAny(
  clips: readonly Readonly<ThemedClip>[],
  styles: StyleRegistry,
  shape: FrameShape,
): ReadonlySet<ThemeItemId> {
  const used = new Set<ThemeItemId>();
  for (const clip of clips) {
    for (const item of themeItemsUsedBy(clip, styles, shape)) used.add(item);
  }
  return used;
}
