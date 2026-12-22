/**
 * What the look saves into a layout preset: the parts of the look as it is now, the whole time
 * line included, with the files they use packed (those too large only referred to, as
 * `layoutPresetAssets` plans). The save dialog (`chooseLookToSave`) asks for a name and the parts
 * to leave out, if any.
 */

import type { LayoutPresetAsset, LayoutPresetPart, LayoutPresetParts, SceneKind } from '@ord/core';
import { layoutPresetAssets, refreshAssets } from '../assets/asset-catalogue.ts';
import { orderedParts, newLayoutPreset } from '../layout-presets/layout-preset-look.ts';
import { shortenedCardsText } from './part-summaries.ts';
import { askSaveLayoutPreset } from './save-dialog.ts';
import type { SavePreview } from './save-dialog.ts';

/** What the user chose to save, ready to be put in a layout preset. */
export interface LookToSave {
  name: string;
  parts: LayoutPresetParts;
  files: LayoutPresetAsset[];
}

/** `now` without the parts not in `chosen`. */
function onlyParts(
  now: Readonly<LayoutPresetParts>,
  chosen: readonly LayoutPresetPart[],
): LayoutPresetParts {
  return orderedParts(
    Object.fromEntries(
      Object.entries(now).filter(([part]) => chosen.includes(part as LayoutPresetPart)),
    ),
  );
}

/** What saving `chosen` of `now` makes: the parts, the files they name and what the dialog tells of it. */
function worked(
  now: Readonly<LayoutPresetParts>,
  chosen: readonly LayoutPresetPart[],
  catalogue: Parameters<typeof layoutPresetAssets>[1],
  shortened: readonly SceneKind[],
): { preview: SavePreview; parts: LayoutPresetParts | null; files: LayoutPresetAsset[] } {
  const parts = onlyParts(now, chosen);
  const tracks = [...(parts.tracks?.video ?? []), ...(parts.tracks?.audio ?? [])].flatMap(
    (track) => ('clips' in track ? [track] : []),
  );
  const counts = {
    tracks: tracks.length,
    clips: tracks.reduce((sum, track) => sum + track.clips.length, 0),
    shortened: parts.timeline === undefined ? null : shortenedCardsText(shortened),
  };
  const files = layoutPresetAssets(parts, catalogue);
  if (files === null) {
    const problem =
      'A file of the look is not in the library any more; choose it again, or remove the clip that uses it.';
    return { preview: { problem, ...counts, files: [] }, parts: null, files: [] };
  }
  return {
    preview: {
      problem: null,
      ...counts,
      files: files.map(({ name, bytes, packed }) => ({ name, bytes, packed })),
    },
    parts,
    files,
  };
}

/**
 * Asks for the name to save `now` (the parts of the look as it is) under; resolves to what to
 * save, or null when the dialog was closed. `replaces` says whether a layout preset of the
 * user's has a name (the dialog then offers Replace).
 */
export async function chooseLookToSave(input: {
  now: LayoutPresetParts;
  /** The cards `now` has shorter than the project (see `shortenedCards`). */
  shortened: readonly SceneKind[];
  appVersion: string;
  replaces(name: string): boolean;
}): Promise<LookToSave | null> {
  const { now, shortened } = input;
  const catalogue = await refreshAssets();
  const choice = await askSaveLayoutPreset({
    draft: newLayoutPreset('', now, input.appVersion, null),
    replaces: input.replaces,
    preview: (chosen) => worked(now, chosen, catalogue, shortened).preview,
  });
  if (choice === null) return null;
  const result = worked(now, choice.parts, catalogue, shortened);
  if (result.parts === null) return null;
  return { name: choice.name, parts: result.parts, files: result.files };
}
