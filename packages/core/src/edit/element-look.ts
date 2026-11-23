/**
 * What an element clip looks like, as a value: the key clips are compared and drawn by, the file
 * a clip draws from, and the folder its track belongs in. A clip owns its look (`ElementClip`
 * has the type, the style and the options), so these read the clip and nothing else.
 */

import { ASSET_KEY } from '../asset-refs.ts';
import type { AssetRef } from '../asset-refs.ts';
import { BUILTIN_STYLES } from '../style-pack/builtin-styles.ts';
import { ELEMENT_TYPE_INFO } from '../styles/element-types.ts';
import type { ElementType } from '../styles/element-types.ts';
import { defaultOptions } from '../styles/option-schema.ts';
import type { OptionValues } from '../styles/option-schema.ts';
import { resolveStyle } from '../styles/registry.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import type { EditTimeline, ElementClip } from './edit-timeline.ts';

/** Every element clip of the time line, track by track (enabled or not). */
export function elementClipsOf(timeline: Pick<EditTimeline, 'video'>): ElementClip[] {
  return timeline.video.flatMap((track) =>
    track.clips.filter((clip): clip is ElementClip => clip.kind === 'element'),
  );
}

/** The parts of an element clip that make its look. */
export interface ElementLook {
  type: ElementType;
  styleId: string;
  options: OptionValues;
}

/**
 * The look of `clip` as a string: its type, its style and its options (keys in order, so the order
 * they were written in does not matter). Clips with the same key are drawn by one part, and
 * layout presets and the project are compared by it.
 */
export function elementLookKey(clip: Readonly<ElementLook>): string {
  const options = Object.keys(clip.options)
    .sort()
    .map((key) => [key, clip.options[key]]);
  return JSON.stringify([clip.type, clip.styleId, options]);
}

/**
 * The hash of the file a clip draws from (the value of the first asset option of its style that
 * names one); null for a clip without a file. The registry says which options are asset options.
 */
export function elementClipFile(
  clip: Readonly<Pick<ElementLook, 'styleId' | 'options'>>,
  registry: StyleRegistry = BUILTIN_STYLES,
): string | null {
  for (const spec of registry.get(clip.styleId)?.options ?? []) {
    if (spec.kind !== 'asset') continue;
    const value = clip.options[spec.key];
    if (typeof value === 'string' && ASSET_KEY.test(value)) return value;
  }
  return null;
}

/**
 * The folders a new time line puts element tracks in, by category: the skin's HUD (elements drawn
 * in a style of the skin), the built-in info elements, and what the user adds (text, pictures and
 * videos).
 */
export const ELEMENT_CATEGORIES = ['skinHud', 'widgets', 'overlays'] as const;
export type ElementCategory = (typeof ELEMENT_CATEGORIES)[number];

/** A look's category: `overlays` for the kinds the user adds, `skinHud` when its style draws the skin's, else `widgets`. */
export function elementCategory(
  look: Readonly<Pick<ElementLook, 'type' | 'styleId'>>,
): ElementCategory {
  if (ELEMENT_TYPE_INFO[look.type].group === 'custom') return 'overlays';
  const { style } = resolveStyle(BUILTIN_STYLES, look.type, look.styleId);
  return style?.needs.includes('skin') === true ? 'skinHud' : 'widgets';
}

/**
 * The look a new clip of `type` has: the type's default style at its default option values, with
 * `file` as the file when the style draws one. Null when the registry has no such style.
 */
export function newElementLook(
  type: Exclude<ElementType, 'playfield'>,
  file: Readonly<AssetRef> | null = null,
  registry: StyleRegistry = BUILTIN_STYLES,
): { styleId: string; options: OptionValues } | null {
  const style = registry.defaultOf(type);
  if (style === null) return null;
  const options: Record<string, number | string | boolean> = defaultOptions(style.options);
  const spec = file === null ? undefined : style.options.find((entry) => entry.kind === 'asset');
  if (file !== null && spec !== undefined) options[spec.key] = file.sha256;
  return { styleId: style.id, options };
}
