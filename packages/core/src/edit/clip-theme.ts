/**
 * The component theme of the clips of a time line. Every element clip, card and failure effect
 * has its own theme; a clip put in later starts with that of the first themed clip there is, as a
 * new card starts with the look of the first card of its kind, so that what is put in looks like
 * what is there.
 */

import { copyData } from '../field-checks.ts';
import { NO_OUTLINE_FACTS, outlineFactsOf } from '../style-packs/outline-reads.ts';
import type { OutlineFacts } from '../style-packs/outline-reads.ts';
import { isPackStyle, themeItemsUsed } from '../style-packs/theme-reads.ts';
import { resolveStyle } from '../styles/registry.ts';
import type { StyleDefinition, StyleRegistry } from '../styles/registry.ts';
import type { OptionValues } from '../styles/option-schema.ts';
import type { ComponentTheme } from '../theme/theme.ts';
import type { ThemeItemId } from '../theme/theme-items.ts';
import type { EditTimeline, ElementClip, FailClip, SceneClip } from './edit-timeline.ts';
import { resolveStoredOptions } from '../scenes/stored-options.ts';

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

/**
 * The items of its theme the Freeze failure effect draws from: the stamp's letters and frame
 * (the Miss colour), the line under it, and the shadow of its text. The Classic one draws from none.
 */
const FREEZE_ITEMS: readonly ThemeItemId[] = [
  'text',
  'judgement.miss',
  'fonts.display',
  'fonts.body',
  'textShadow',
  'textOutline',
  'textOutlineColour',
];

/** The items the program draws on every text of a style pack, whatever the pack reads. */
const PACK_TEXT_ITEMS: readonly ThemeItemId[] = ['textOutline', 'textOutlineColour'];

/** The style an element or a card is drawn in, with the values of its options. */
function drawnStyle(
  clip: Readonly<ElementClip | SceneClip>,
  styles: StyleRegistry,
): { style: StyleDefinition; options: OptionValues } | null {
  const type = clip.kind === 'scene' ? clip.scene : clip.type;
  const { style, warning } = resolveStyle(styles, type, clip.styleId);
  if (style === null) return null;
  // A style that is not installed is drawn in the default one, with that one's own options.
  const { values } = resolveStoredOptions(style, warning === null ? clip.options : {});
  return { style, options: values };
}

/** What the outline rows of the Inspector know of the letters `clip` draws. */
export function outlineFactsOfClip(
  clip: Readonly<ThemedClip>,
  styles: StyleRegistry,
): OutlineFacts {
  if (clip.kind === 'fail') {
    if (clip.style !== 'freeze') return NO_OUTLINE_FACTS;
    // The stamp is in the Miss colour, the line under it in the text colour.
    const inks = [clip.theme.colours.judgement.miss];
    return { groups: new Set(['text', 'others']), own: 0, inks };
  }
  const drawn = drawnStyle(clip, styles);
  return drawn === null
    ? NO_OUTLINE_FACTS
    : outlineFactsOf(drawn.style, drawn.options, clip.theme);
}

/** The items of the groups some letters of `facts` fall into. */
const groupItems = ({ groups }: OutlineFacts): ThemeItemId[] =>
  [...groups].flatMap((group) => [`textOutline.${group}`, `textOutlineColour.${group}`] as const);

/**
 * The items of its own theme `clip` is drawn from: those its style reads (see `themeItemsUsed`) for
 * an element or a card, a fixed list for a failure effect. An item that is not in it can be set
 * all the same (the value is kept for a style that draws from it), but changes nothing drawn.
 */
export function themeItemsUsedBy(
  clip: Readonly<ThemedClip>,
  styles: StyleRegistry,
): ReadonlySet<ThemeItemId> {
  if (clip.kind === 'fail') {
    if (clip.style !== 'freeze') return new Set();
    return new Set([...FREEZE_ITEMS, ...groupItems(outlineFactsOfClip(clip, styles))]);
  }
  const drawn = drawnStyle(clip, styles);
  if (drawn === null) return new Set();
  const read = themeItemsUsed(drawn.style, drawn.options);
  if (!isPackStyle(drawn.style)) return read;
  const letters = groupItems(outlineFactsOfClip(clip, styles));
  return new Set([...read, ...PACK_TEXT_ITEMS, ...letters]);
}

/** The items at least one of `clips` is drawn from: what an edit of several clips can change. */
export function themeItemsUsedByAny(
  clips: readonly Readonly<ThemedClip>[],
  styles: StyleRegistry,
): ReadonlySet<ThemeItemId> {
  const used = new Set<ThemeItemId>();
  for (const clip of clips) {
    for (const item of themeItemsUsedBy(clip, styles)) used.add(item);
  }
  return used;
}
