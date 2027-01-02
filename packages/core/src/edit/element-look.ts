/**
 * What an element clip looks like, as a value: the key clips are compared and drawn by, the file
 * a clip draws from, and the folder its track belongs in. A clip owns its look (`ElementClip`
 * has the type, the style and the options), so these read the clip and nothing else.
 */

import { ASSET_KEY } from '../asset-refs.ts';
import type { AssetRef } from '../asset-refs.ts';
import { BUILTIN_STYLES } from '../style-packs/builtin-styles.ts';
import { ELEMENT_TYPE_INFO } from '../styles/element-types.ts';
import type { ElementType } from '../styles/element-types.ts';
import { defaultOptions } from '../styles/option-schema.ts';
import type { OptionSpec, OptionValues } from '../styles/option-schema.ts';
import type { PlayerOverrides } from '../styles/player-overrides.ts';
import type { BoardRows } from '../widgets/board-rows.ts';
import type { ComponentTheme } from '../theme/theme.ts';
import type { FrameShape } from '../styles/reference-frame.ts';
import { registeredStyle } from '../styles/registry.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { defaultStyleInShape } from '../styles/style-shape.ts';
import type { EditTimeline, ElementClip, MediaAudioClip } from './edit-timeline.ts';
import { linkOf } from './links.ts';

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
  /** The component theme it is drawn with. */
  theme: ComponentTheme;
  /** The player values it shows in place of the data's; absent: the data's. */
  player?: PlayerOverrides | undefined;
  /** The rows a leaderboard changed; absent: the board as the website gives it. */
  rows?: BoardRows | undefined;
  /** The skin whose mod icons it draws; absent: text badges. */
  skinId?: string | undefined;
}

/**
 * The hash of the file a clip draws from (the value of the first asset option of its style that
 * names one); null for a clip without a file. The registry says which options are asset options.
 */
export function elementClipFile(
  clip: Readonly<Pick<ElementLook, 'styleId' | 'options'>>,
  registry: StyleRegistry = BUILTIN_STYLES,
): string | null {
  const value = clip.options[elementFileOption(clip, registry)?.key ?? ''];
  return typeof value === 'string' && ASSET_KEY.test(value) ? value : null;
}

/** The option of the clip's style that chooses its file; undefined for a style without one. */
export function elementFileOption(
  clip: Readonly<Pick<ElementLook, 'styleId'>>,
  registry: StyleRegistry = BUILTIN_STYLES,
): Extract<OptionSpec, { kind: 'asset' }> | undefined {
  const spec = registry.get(clip.styleId)?.options.find((option) => option.kind === 'asset');
  return spec?.kind === 'asset' ? spec : undefined;
}

/** The sound clips linked to video clip `video` that play the file it shows. */
export function linkedSoundsOf(
  timeline: Readonly<EditTimeline>,
  video: Readonly<ElementClip>,
  registry: StyleRegistry = BUILTIN_STYLES,
): MediaAudioClip[] {
  const file = elementClipFile(video, registry);
  const linked = new Set(linkOf(timeline, video.id)?.clips ?? []);
  return timeline.audio.flatMap((track) =>
    track.clips.filter(
      (clip): clip is MediaAudioClip =>
        clip.kind === 'media' && linked.has(clip.id) && clip.source.asset.sha256 === file,
    ),
  );
}

/** The video clip `sound` is linked to and plays the sound of (the same file); null for none. */
export function linkedVideoOf(
  timeline: Readonly<EditTimeline>,
  sound: Readonly<MediaAudioClip>,
  registry: StyleRegistry = BUILTIN_STYLES,
): ElementClip | null {
  const linked = new Set(linkOf(timeline, sound.id)?.clips ?? []);
  return (
    elementClipsOf(timeline).find(
      (clip) =>
        clip.type === 'video' &&
        linked.has(clip.id) &&
        elementClipFile(clip, registry) === sound.source.asset.sha256,
    ) ?? null
  );
}

/**
 * The folders a new time line puts element tracks in, by category: the skin's HUD (elements drawn
 * in a style of the skin), the built-in info elements, and what the user adds (text, pictures and
 * videos).
 */
const ELEMENT_CATEGORIES = ['skinHud', 'widgets', 'overlays'] as const;
export type ElementCategory = (typeof ELEMENT_CATEGORIES)[number];

/** A look's category: `overlays` for the kinds the user adds, `skinHud` when its style draws the skin's, else `widgets`. */
export function elementCategory(
  look: Readonly<Pick<ElementLook, 'type' | 'styleId'>>,
): ElementCategory {
  if (ELEMENT_TYPE_INFO[look.type].group === 'custom') return 'overlays';
  const style =
    registeredStyle(BUILTIN_STYLES, look.type, look.styleId) ?? BUILTIN_STYLES.defaultOf(look.type);
  return style?.needs.includes('skin') === true ? 'skinHud' : 'widgets';
}

/**
 * The look a new clip of `type` has in a video of `shape`: the type's default style for it at its
 * default option values, with `file` as the file when the style draws one. Null when the registry
 * has no such style.
 */
export function newElementLook(
  type: Exclude<ElementType, 'playfield'>,
  file: Readonly<AssetRef> | null = null,
  registry: StyleRegistry = BUILTIN_STYLES,
  shape: FrameShape = 'horizontal',
): { styleId: string; options: OptionValues } | null {
  const style = defaultStyleInShape(registry, type, shape);
  if (style === null) return null;
  const options: Record<string, number | string | boolean> = defaultOptions(style.options);
  const spec = file === null ? undefined : style.options.find((entry) => entry.kind === 'asset');
  if (file !== null && spec !== undefined) options[spec.key] = file.sha256;
  return { styleId: style.id, options };
}
