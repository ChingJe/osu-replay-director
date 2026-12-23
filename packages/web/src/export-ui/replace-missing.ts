/**
 * "Replace file…" in the warning before an export: the user chooses a file of the same kind as the
 * missing one (through the open dialog, which adds it to the library), and every use of the missing
 * file in the video, and in the studio's project as one step of its history, becomes the new file.
 */

import type { AssetRef, ExportJob } from '@ord/core';
import { knownAssets } from '../assets/asset-catalogue.ts';
import { replaceEverywhere, replacementTypesFor } from '../assets/replace-file.ts';
import type { FileChooser } from '../ui/options-form.ts';
import type { EditTimeline } from '@ord/core/edit';
import type { StudioState } from '../project/studio-state.ts';

export async function replaceMissingFile(
  exported: Readonly<EditTimeline>,
  state: StudioState,
  files: FileChooser,
  sha256: string,
  rebuild: (by: AssetRef) => ExportJob,
): Promise<ExportJob | null> {
  const types = replacementTypesFor(exported, sha256);
  if (types === null) return null;
  const picked = await files.pick(types);
  const info = picked === null ? undefined : knownAssets().get(picked);
  if (info === undefined) return null;
  const by = { sha256: info.sha256, type: info.type, name: info.name };
  const { timeline } = state.committed;
  // An edit since the export was asked for may have taken the file out of the studio's project.
  if (replacementTypesFor(timeline, sha256) === null) return rebuild(by);
  const next = replaceEverywhere(timeline, sha256, by);
  const made = state.commit({ timeline: next }, 'Replace file');
  return made.ok ? rebuild(by) : null;
}
