import type { SkinInfo } from '@ord/core';
import type { EditContext } from '@ord/core/edit';
import type { Prefs } from '../prefs/prefs.ts';
import type { ShapedParts } from '../project/look-fit.ts';
import type { StudioProject } from '../project/project.ts';
import { projectFromParts } from './layout-preset-look.ts';

/** `project` with `preset`, of the project's shape, applied. */
export function withPreset(
  preset: ShapedParts,
  project: StudioProject,
  on: {
    /** Null: the library's skins are not known. */
    readonly skins: readonly SkinInfo[] | null;
    readonly prefs: Pick<Prefs, 'export'>;
    readonly context: EditContext;
    warn?(message: string): void;
  },
): StudioProject {
  const { skins, prefs, context, warn } = on;
  return {
    ...project,
    ...projectFromParts(preset.parts, project, prefs, context, warn, undefined, skins),
  };
}
