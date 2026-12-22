import type { SkinInfo } from '@ord/core';
import type { EditContext } from '@ord/core/edit';
import type { Prefs } from '../prefs/prefs.ts';
import { unreadSkinNotes } from '../project/look-fit.ts';
import type { ShapedParts } from '../project/look-fit.ts';
import type { StudioProject } from '../project/project.ts';
import type { PresetFitter } from './fit-preset.ts';
import { projectFromParts } from './layout-preset-look.ts';

/** `project` with `preset` applied, scaled down for a vertical project; `fitter` was prepared for the two. */
export function withPreset(
  preset: ShapedParts,
  project: StudioProject,
  on: {
    readonly fitter: PresetFitter;
    /** Null: the library's skins are not known. */
    readonly skins: readonly SkinInfo[] | null;
    readonly prefs: Pick<Prefs, 'export'>;
    readonly context: EditContext;
    warn?(message: string): void;
  },
): { project: StudioProject; unread: string[] } {
  const { fitter, skins, prefs, context, warn } = on;
  const fitted = fitter.partsFor(preset, project.timeline, skins ?? []);
  if (fitted === null) throw new Error('The skins of the layout preset were not read.');
  const { parts } = fitted;
  const applied = {
    ...project,
    ...projectFromParts(parts, project, prefs, context, warn, undefined, skins),
  };
  return {
    project: { ...applied, timeline: fitter.withPictures(parts.tracks, applied.timeline) },
    unread: unreadSkinNotes(fitted),
  };
}
