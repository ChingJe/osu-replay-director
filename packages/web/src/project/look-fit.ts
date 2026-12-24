import { shapeOfLayoutPreset } from '@ord/core';
import type { LayoutPreset, LayoutPresetParts } from '@ord/core';
import { shapeOf } from '@ord/core/edit';
import type { EditTimeline, LayoutPresetTracks } from '@ord/core/edit';

export type ShapedParts = Pick<LayoutPreset, 'shape' | 'parts'>;

export interface FittedParts {
  readonly parts: LayoutPresetParts;
  /** The names of the skins that could not be read: the elements they place have no box. */
  readonly unreadSkins: readonly string[];
  /** The ids of those elements in the look. */
  readonly unplaced: ReadonlySet<string>;
}

/** Makes a horizontal look smaller for a vertical project. */
export interface LookFit {
  prepare(look: ShapedParts, timeline: Readonly<EditTimeline>): Promise<void>;
  /** Null when the skins it reads were not prepared. */
  partsFor(look: ShapedParts, timeline: Readonly<EditTimeline>): FittedParts | null;
  withPictures(
    tracks: Readonly<LayoutPresetTracks> | undefined,
    timeline: Readonly<EditTimeline>,
  ): Readonly<EditTimeline>;
}

/** The project a look is put in, and what makes the look fit it; null: not there yet. */
export interface FitInto {
  readonly timeline: Readonly<EditTimeline>;
  readonly fit: LookFit | null;
}

export function unreadSkinNotes({ unreadSkins }: Pick<FittedParts, 'unreadSkins'>): string[] {
  return unreadSkins.map(
    (name) => `the skin “${name}” could not be read, so its elements were not scaled down`,
  );
}

export function isShrunkFor(
  preset: Pick<LayoutPreset, 'shape'>,
  timeline: Readonly<Pick<EditTimeline, 'shape'>>,
): boolean {
  return shapeOfLayoutPreset(preset) === 'horizontal' && shapeOf(timeline) === 'vertical';
}

/** Why `preset` cannot be applied to a project of `timeline`; null when it can. */
export function misfitOf(
  preset: Pick<LayoutPreset, 'shape'>,
  timeline: Readonly<Pick<EditTimeline, 'shape'>>,
): string | null {
  const shape = shapeOfLayoutPreset(preset);
  if (shape === shapeOf(timeline)) return null;
  return shape === 'vertical'
    ? 'This layout preset is for vertical (9:16) videos, and this project is horizontal.'
    : 'This layout preset is for horizontal (16:9) videos, and this project is vertical.';
}

/** Null when its skins were not prepared: nothing of the look can be put in the project then. */
export function fittedParts(look: ShapedParts, { timeline, fit }: FitInto): FittedParts | null {
  if (!isShrunkFor(look, timeline)) {
    return { parts: look.parts, unreadSkins: [], unplaced: new Set() };
  }
  return fit?.partsFor(look, timeline) ?? null;
}
