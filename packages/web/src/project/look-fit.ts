import { shapeOfLayoutPreset } from '@ord/core';
import type { LayoutPreset } from '@ord/core';
import { shapeOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';

export type ShapedParts = Pick<LayoutPreset, 'shape' | 'parts'>;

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
