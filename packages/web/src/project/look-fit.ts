import { kindOfLayoutPreset } from '@ord/core';
import type { LayoutPreset } from '@ord/core';
import { kindOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';

type Kinded = Pick<LayoutPreset, 'shape' | 'plays'>;

/** The parts of a layout preset, with what says which videos they are for. */
export type PartsOfKind = Kinded & Pick<LayoutPreset, 'parts'>;

/** Why `preset` cannot be applied to a project of `timeline`; null when it can. */
export function misfitOf(
  preset: Kinded,
  timeline: Readonly<Pick<EditTimeline, 'shape' | 'others'>>,
): string | null {
  const its = kindOfLayoutPreset(preset);
  const project = kindOf(timeline);
  if (its.plays !== project.plays) {
    return its.plays === 2
      ? 'This layout preset is for videos of two plays, and this project is of one.'
      : 'This layout preset is for videos of one play, and this project is of two.';
  }
  if (its.shape === project.shape) return null;
  return its.shape === 'vertical'
    ? 'This layout preset is for vertical (9:16) videos, and this project is horizontal.'
    : 'This layout preset is for horizontal (16:9) videos, and this project is vertical.';
}
