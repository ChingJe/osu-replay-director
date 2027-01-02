/**
 * A stored time line made drawable: every element and card clip's style one the registry has (an
 * unknown style falls back to its type's default) and its options complete and valid. What changed is
 * reported once per look, so that using a layout preset made by another version can tell the user.
 */

import { copyData } from '../field-checks.ts';
import type { OptionIssue } from '../styles/option-schema.ts';
import { resolveStyle } from '../styles/registry.ts';
import type { StyleRegistry, StyleWarning } from '../styles/registry.ts';
import { shapeOf } from './frame-shape.ts';
import { resolveSceneChoice } from '../style-packs/scene-styles.ts';
import type { StyledType } from '../styles/element-types.ts';
import type { EditTimeline } from './edit-timeline.ts';
import { styleKey } from './clip-look.ts';
import { removeClipsAndEmptyTracks } from './remove-clips.ts';
import { keptByStandIn, resolveStoredOptions } from '../scenes/stored-options.ts';

/**
 * What resolving changed of one look: its style (`style`), option values not used (`options`),
 * and whether its clips were left out because the type has no style yet (`dropped`).
 */
export interface ClipLookWarning {
  type: StyledType;
  /** The style the clips stored. */
  styleId: string;
  style: StyleWarning | null;
  options: OptionIssue[];
  dropped: boolean;
}

/**
 * `timeline` with each element and card clip's style resolved (see `resolveStyle`) and its options
 * completed (see `resolveOptions`; the options of a style that fell back start from its defaults,
 * since another style's values mean nothing to it). The clips of a type that has no style yet are
 * left out (with the tracks and links they leave empty). The result passes `checkEditTimeline`
 * with `looks: 'resolved'` for the registry. The warnings are one per distinct stored look.
 */
export function resolveClipLooks(
  timeline: Readonly<EditTimeline>,
  registry: StyleRegistry,
): { timeline: EditTimeline; warnings: ClipLookWarning[] } {
  const result = copyData(timeline) as EditTimeline;
  const shape = shapeOf(timeline);
  const warnings = new Map<string, ClipLookWarning>();
  const gone = new Set<string>();
  for (const track of result.video) {
    for (const clip of track.clips) {
      if (clip.kind === 'scene') {
        // A card is never left out: every scene has a style of its own.
        const { choice, warning, issues } = resolveSceneChoice(clip.scene, clip, registry, shape);
        const key = styleKey({
          type: clip.scene,
          styleId: clip.styleId,
          options: clip.options,
          theme: clip.theme,
        });
        if ((warning !== null || issues.length > 0) && !warnings.has(key)) {
          warnings.set(key, {
            type: clip.scene,
            styleId: clip.styleId,
            style: warning,
            options: issues,
            dropped: false,
          });
        }
        clip.styleId = choice.styleId;
        clip.options = choice.options;
        continue;
      }
      if (clip.kind !== 'element') continue;
      const key = styleKey(clip);
      const { style, warning } = resolveStyle(registry, clip.type, clip.styleId, {
        options: clip.options,
        shape,
      });
      if (style === null) {
        gone.add(clip.id);
        if (!warnings.has(key)) {
          warnings.set(key, {
            type: clip.type,
            styleId: clip.styleId,
            style: warning,
            options: [],
            dropped: true,
          });
        }
        continue;
      }
      const resolved = resolveStoredOptions(
        style,
        warning === null ? clip.options : keptByStandIn(style, clip.options),
      );
      if ((warning !== null || resolved.issues.length > 0) && !warnings.has(key)) {
        warnings.set(key, {
          type: clip.type,
          styleId: clip.styleId,
          style: warning,
          options: resolved.issues,
          dropped: false,
        });
      }
      clip.styleId = style.id;
      clip.options = resolved.values;
    }
  }
  removeClipsAndEmptyTracks(result, gone);
  return { timeline: result, warnings: [...warnings.values()] };
}
