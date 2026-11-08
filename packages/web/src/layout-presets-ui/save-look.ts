/**
 * What the look saves into a layout preset when the user chooses (`chooseLookToSave`): the parts
 * of the look as it is now, with the layout cut down to the elements ticked, and the saved tracks
 * of the time line for the clips ticked, worked out by `layoutPresetTracksOf` and shown in the save
 * dialog before anything is written.
 */

import { ELEMENT_TYPE_INFO } from '@ord/core';
import type { LayoutPresetAsset, LayoutPresetParts } from '@ord/core';
import { layoutPresetTracksOf, savableTree } from '@ord/core/edit';
import type { EditContext } from '@ord/core/edit';
import { layoutPresetAssets, refreshAssets } from '../assets/asset-catalogue.ts';
import type { StudioProject } from '../project/project.ts';
import { packBlocks } from '../assets/pack-model.ts';
import { orderedParts } from '../layout-presets/layout-preset-look.ts';
import { askSaveLayoutPreset } from './save-dialog.ts';
import type { SavePreview, SaveSelection } from './save-dialog.ts';

/** What the user chose to save, ready to be put in a layout preset. */
export interface LookToSave {
  /** The name typed; empty when the dialog did not ask for one. */
  name: string;
  parts: LayoutPresetParts;
  files: LayoutPresetAsset[];
}

/** The layout of `project` without the elements `leftOut`. */
function layoutWithout(
  layout: StudioProject['layout'],
  leftOut: ReadonlySet<string>,
): StudioProject['layout'] {
  return { ...layout, elements: layout.elements.filter((element) => !leftOut.has(element.id)) };
}

/**
 * Works out what saving `choice` makes of `now` (the look as it is): the parts, the files they
 * name, and what the dialog tells of it; `problem` says why it cannot be saved.
 */
function worked(
  project: Pick<StudioProject, 'timeline' | 'layout'>,
  now: LayoutPresetParts,
  context: EditContext,
  choice: SaveSelection,
  catalogue: Parameters<typeof layoutPresetAssets>[1],
): { preview: SavePreview; parts: LayoutPresetParts | null; files: LayoutPresetAsset[] } {
  const none = { dissolved: [], droppedLinks: 0, files: [] };
  const saved = layoutPresetTracksOf({
    timeline: project.timeline,
    layout: project.layout,
    selection: choice.selection,
    keepKeyframes: choice.keepKeyframes,
    context,
  });
  if (!saved.ok) {
    return { preview: { problem: saved.reason, ...none }, parts: null, files: [] };
  }
  const parts = orderedParts({
    ...now,
    layout: layoutWithout(project.layout, choice.leftOut),
    tracks: saved.tracks,
  });
  const files = layoutPresetAssets(parts, catalogue, choice.unpacked);
  if (files === null) {
    const problem =
      'A file of the look is not in the library any more; choose it again, or leave out the element that uses it.';
    return { preview: { problem, ...none }, parts: null, files: [] };
  }
  return {
    preview: {
      problem: null,
      dissolved: saved.dissolved.map((group) => group.name),
      droppedLinks: saved.droppedLinks,
      files: files.map(({ sha256, name, bytes, packed }) => ({
        sha256,
        name,
        bytes,
        packed,
        block:
          packBlocks(
            files,
            new Set(files.filter((file) => file.packed).map((file) => file.sha256)),
          ).get(sha256) ?? null,
      })),
    },
    parts,
    files,
  };
}

/**
 * Asks what to save (`now`: the parts of the look as it is, the layout and tracks of the project
 * replaced by the choice); resolves to it, or null when the dialog was closed. `name` is the
 * layout preset's name to suggest, null for a layout preset that has its own.
 */
export async function chooseLookToSave(input: {
  title: string;
  action: string;
  name: string | null;
  project: Pick<StudioProject, 'timeline' | 'layout'>;
  now: LayoutPresetParts;
  context: EditContext;
}): Promise<LookToSave | null> {
  const { project, now, context } = input;
  const catalogue = await refreshAssets();
  const choice = await askSaveLayoutPreset({
    title: input.title,
    action: input.action,
    name: input.name,
    entries: savableTree(project.timeline, project.layout),
    elements: project.layout.elements
      .filter((element) => element.type !== 'playfield')
      .map((element) => ({
        id: element.id,
        name: element.name ?? ELEMENT_TYPE_INFO[element.type].name,
      })),
    preview: (picked) => worked(project, now, context, picked, catalogue).preview,
  });
  if (choice === null) return null;
  const result = worked(project, now, context, choice, catalogue);
  if (result.parts === null) return null;
  return { name: choice.name, parts: result.parts, files: result.files };
}
