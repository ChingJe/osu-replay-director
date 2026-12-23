/** Reads the layout preset chosen for new projects of a shape, or says why it cannot be used. */

import { builtinLayoutPresetById, shapeOfLayoutPreset } from '@ord/core';
import type { BuiltinLayoutPreset, FrameShape, LayoutPreset } from '@ord/core';
import { describeFailure } from '../messages.ts';
import { logToApp } from '../page-log.ts';
import type { SelectedLayoutPreset } from '../prefs/prefs-store.ts';
import { layoutPresetIdOf } from './layout-preset-library.ts';

/** Reads the layout preset of the library with this id; null when the library has none. */
export type LayoutPresetSource = (id: string) => Promise<LayoutPreset | null>;

export type ReadStart =
  | { readonly kind: 'builtin'; readonly preset: BuiltinLayoutPreset }
  | { readonly kind: 'saved'; readonly id: string; readonly preset: LayoutPreset }
  | {
      readonly kind: 'none';
      /** The library has no such layout preset (or this version no such preset); false for a failed read. */
      readonly gone: boolean;
      /** What the user is told, with what is done `instead`. */
      told(instead: string): string;
    };

const VIDEOS: Readonly<Record<FrameShape, string>> = {
  horizontal: 'horizontal (16:9)',
  vertical: 'vertical (9:16)',
};

export async function readStart(
  selected: SelectedLayoutPreset,
  shape: FrameShape,
  source: LayoutPresetSource,
): Promise<ReadStart> {
  const label = selected.name === '' ? selected.id : selected.name;
  const none = (gone: boolean, told: (instead: string) => string): ReadStart => ({
    kind: 'none',
    gone,
    told: (instead) => `The layout preset ‘${label}’ ${told(instead)}`,
  });
  const id = layoutPresetIdOf(selected.id);
  let found: ReadStart | null = null;
  if (id === null) {
    const preset = builtinLayoutPresetById(selected.id);
    if (preset !== undefined) found = { kind: 'builtin', preset };
  } else {
    try {
      const preset = await source(id);
      if (preset !== null) found = { kind: 'saved', id: selected.id, preset };
    } catch (error) {
      logToApp('warn', 'The layout preset of new projects could not be read.', error);
      return none(
        false,
        (instead) => `could not be read, so ${instead}. ${describeFailure(error)}`,
      );
    }
  }
  if (found === null) {
    return none(true, (instead) => `is not available (deleted or unreadable); ${instead}`);
  }
  const its = shapeOfLayoutPreset(found.preset);
  if (its !== shape) {
    return none(false, (instead) => `is for ${VIDEOS[its]} videos; ${instead}`);
  }
  return found;
}
