/**
 * "Replace file…" in the warning before an export: the user chooses a file of the same kind as the
 * missing one (through the open dialog, which adds it to the library), and every use of the missing
 * file in the project becomes the new file, as one step of the studio's history.
 */

import type { ExportJob } from '@ord/core';
import { knownAssets } from '../assets/asset-catalogue.ts';
import { replaceEverywhere, replacementTypesFor } from '../assets/replace-file.ts';
import type { FileChooser } from '../ui/options-form.ts';
import type { StudioState } from '../project/studio-state.ts';

/**
 * Replaces the missing file `sha256` of `state`'s project, as that is once the file is chosen;
 * resolves to the job made by `rebuild` from the project now, or null when nothing was replaced
 * (the dialog was cancelled, nothing uses the file, or the change was refused). `files` is the
 * chooser of the same `state`: it gives no file when another version was opened meanwhile.
 */
export async function replaceMissingFile(
  state: StudioState,
  files: FileChooser,
  sha256: string,
  rebuild: () => ExportJob,
): Promise<ExportJob | null> {
  const types = replacementTypesFor(state.committed.timeline, sha256);
  if (types === null) return null;
  const picked = await files.pick(types);
  const info = picked === null ? undefined : knownAssets().get(picked);
  if (info === undefined) return null;
  const { timeline } = state.committed;
  if (replacementTypesFor(timeline, sha256) === null) return null;
  const next = replaceEverywhere(timeline, sha256, {
    sha256: info.sha256,
    type: info.type,
    name: info.name,
  });
  const made = state.commit({ timeline: next }, 'Replace file');
  return made.ok ? rebuild() : null;
}
