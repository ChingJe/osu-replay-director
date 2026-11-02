/**
 * "Replace file…" in the warning before an export: the user chooses a file of the same kind as the
 * missing one (through the open dialog, which adds it to the library), and every use of the missing
 * file in the project becomes the new file, as one step of the studio's history.
 */

import type { ExportJob } from '@ord/core';
import { knownAssets } from '../assets/asset-catalogue.ts';
import { replaceEverywhere, replacementTypesFor } from '../studio/replace-file.ts';
import type { FileChooser } from '../studio/options-form.ts';
import type { StudioState } from '../studio/studio-state.ts';

/**
 * Replaces the missing file `sha256` of `state`'s project; resolves to the job made by `rebuild`
 * from the project now, or null when nothing was replaced (the dialog was cancelled, or nothing
 * uses the file).
 */
export async function replaceMissingFile(
  state: StudioState,
  files: FileChooser,
  sha256: string,
  rebuild: () => ExportJob,
): Promise<ExportJob | null> {
  const { layout, timeline } = state.committed;
  const types = replacementTypesFor(layout, timeline, sha256);
  if (types === null) return null;
  const picked = await files.pick(types);
  const info = picked === null ? undefined : knownAssets().get(picked);
  if (info === undefined) return null;
  const next = replaceEverywhere(layout, timeline, sha256, {
    sha256: info.sha256,
    type: info.type,
    name: info.name,
  });
  state.commit({ layout: next.layout, timeline: next.timeline }, 'Replace file', false);
  return rebuild();
}
