import { REFERENCE_FRAMES } from '../styles/reference-frame.ts';
import type { FrameShape, LayoutRect } from '../styles/reference-frame.ts';
import type { VideoKind } from '../styles/style-shape.ts';
import type { EditTimeline } from './edit-timeline.ts';

type Shaped = Readonly<Pick<EditTimeline, 'shape'>>;

export function shapeOf(timeline: Shaped): FrameShape {
  return timeline.shape ?? 'horizontal';
}

/** What decides which styles a project lists (see `isOfferedIn`). */
export function videoKindOf(timeline: Shaped & Readonly<Pick<EditTimeline, 'others'>>): VideoKind {
  return { shape: shapeOf(timeline), twoPlays: timeline.others !== undefined };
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
