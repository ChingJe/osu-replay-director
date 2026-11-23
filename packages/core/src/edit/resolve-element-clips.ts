/**
 * A stored time line made drawable: every element clip's style one the registry has (an unknown
 * style falls back to its type's default) and its options complete and valid. What changed is
 * reported once per look, so that using a layout preset made by another version can tell the user.
 */

import { copyData } from '../field-checks.ts';
import { resolveOptions } from '../styles/option-schema.ts';
import type { OptionIssue } from '../styles/option-schema.ts';
import { resolveStyle } from '../styles/registry.ts';
import type { StyleRegistry, StyleWarning } from '../styles/registry.ts';
import type { EditTimeline, ElementClip, ElementClipType } from './edit-timeline.ts';
import { elementLookKey } from './element-look.ts';
import { removeClipsAndEmptyTracks } from './remove-clips.ts';

/**
 * What resolving changed of one look: its style (`style`), option values not used (`options`),
 * and whether its clips were left out because the type has no style yet (`dropped`).
 */
export interface ClipLookWarning {
  type: ElementClipType;
  /** The style the clips stored. */
  styleId: string;
  style: StyleWarning | null;
  options: OptionIssue[];
  dropped: boolean;
}

/**
 * `timeline` with each element clip's style resolved (see `resolveStyle`) and its options
 * completed (see `resolveOptions`; the options of a style that fell back start from its defaults,
 * since another style's values mean nothing to it). The clips of a type that has no style yet are
 * left out (with the tracks and links they leave empty). The result passes `checkEditTimeline`
 * with `looks: 'resolved'` for the registry. The warnings are one per distinct stored look.
 */
export function resolveElementClips(
  timeline: Readonly<EditTimeline>,
  registry: StyleRegistry,
): { timeline: EditTimeline; warnings: ClipLookWarning[] } {
  const result = copyData(timeline) as EditTimeline;
  const warnings = new Map<string, ClipLookWarning>();
  const gone = new Set<string>();
  for (const track of result.video) {
    for (const clip of track.clips) {
      if (clip.kind !== 'element') continue;
      const key = elementLookKey(clip);
      const { style, warning } = resolveStyle(registry, clip.type, clip.styleId);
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
      const resolved = resolveOptions(style.options, warning === null ? clip.options : {});
      if ((warning !== null || resolved.issues.length > 0) && !warnings.has(key)) {
        warnings.set(key, {
          type: clip.type,
          styleId: clip.styleId,
          style: warning,
          options: resolved.issues,
          dropped: false,
        });
      }
      (clip as ElementClip).styleId = style.id;
      (clip as ElementClip).options = resolved.values;
    }
  }
  removeClipsAndEmptyTracks(result, gone);
  return { timeline: result, warnings: [...warnings.values()] };
}
