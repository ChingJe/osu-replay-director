import type { FrameShape } from '../styles/reference-frame.ts';
import type { EditTimeline } from './edit-timeline.ts';
import { shapeOf } from './frame-shape.ts';

export interface VideoKind {
  readonly shape: FrameShape;
  readonly plays: 1 | 2;
}

export function kindOf(timeline: Readonly<Pick<EditTimeline, 'shape' | 'others'>>): VideoKind {
  return { shape: shapeOf(timeline), plays: timeline.others === undefined ? 1 : 2 };
}

export function sameKind(a: VideoKind, b: VideoKind): boolean {
  return a.shape === b.shape && a.plays === b.plays;
}
