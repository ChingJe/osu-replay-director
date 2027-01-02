import { builtinLayoutPresetById, kindOfLayoutPreset } from '@ord/core';
import type { BuiltinLayoutPreset, FrameShape, LayoutPreset } from '@ord/core';
import { describeFailure } from '../messages.ts';
import { logToApp } from '../page-log.ts';
import type { SelectedLayoutPreset } from '../prefs/prefs-store.ts';
import { layoutPresetIdOf } from './layout-preset-library.ts';

/** Null: the library has none of that id. */
export type LayoutPresetSource = (id: string) => Promise<LayoutPreset | null>;

export type ReadStart =
  | { readonly kind: 'builtin'; readonly preset: BuiltinLayoutPreset }
  | { readonly kind: 'saved'; readonly id: string; readonly preset: LayoutPreset }
  | {
      readonly kind: 'none';
      /** False when it could not be read now or is for the other shape: it may be of use next time. */
      readonly gone: boolean;
      told(instead: string): string;
    };

export const NEW_VIDEO_SHAPE: FrameShape = 'horizontal';

const VIDEOS: Readonly<Record<FrameShape, string>> = {
  horizontal: 'horizontal (16:9)',
  vertical: 'vertical (9:16)',
};

export async function readStart(
  selected: SelectedLayoutPreset,
  shape: FrameShape,
  source: LayoutPresetSource,
  plays: 1 | 2 = 1,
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
  const its = kindOfLayoutPreset(found.preset);
  if (its.plays !== plays) {
    const of = its.plays === 1 ? 'one play' : 'two plays';
    return none(false, (instead) => `is for videos of ${of}; ${instead}`);
  }
  if (its.shape !== shape) {
    return none(false, (instead) => `is for ${VIDEOS[its.shape]} videos; ${instead}`);
  }
  return found;
}
