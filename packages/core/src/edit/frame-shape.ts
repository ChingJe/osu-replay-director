import { REFERENCE_FRAMES } from '../styles/reference-frame.ts';
import type { FrameShape, LayoutRect } from '../styles/reference-frame.ts';
import type { EditTimeline } from './edit-timeline.ts';

type Shaped = Readonly<Pick<EditTimeline, 'shape'>>;

export function shapeOf(timeline: Shaped): FrameShape {
  return timeline.shape ?? 'horizontal';
}

/** The shape a stored time line says it has, whatever else is wrong with it. */
export function storedShapeOf(timeline: unknown): FrameShape {
  const shape = (timeline as { shape?: unknown } | null | undefined)?.shape;
  return shape === 'vertical' ? 'vertical' : 'horizontal';
}

/** The reference frame the boxes of `timeline` are in. */
export function frameOfTimeline(timeline: Shaped): Readonly<LayoutRect> {
  return REFERENCE_FRAMES[shapeOf(timeline)];
}
