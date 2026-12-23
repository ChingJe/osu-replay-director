import type { ClipTransform } from '../edit-timeline.ts';
import { edgesPlan, edgesRefusal } from '../edges-plan.ts';
import { shapeOf } from '../frame-shape.ts';
import { refuse, touch } from './draft.ts';
import type { Draft } from './draft.ts';
import type { Outcome } from './outcome.ts';
import type { TimelineEdit } from './timeline-edit.ts';

function moveDown({ position }: ClipTransform, by: number): void {
  position.value = [position.value[0], position.value[1] + by];
  for (const key of position.keys) key.value = [key.value[0], key.value[1] + by];
}

export function moveToEdges(
  draft: Draft,
  { covered }: Extract<TimelineEdit, { op: 'moveToEdges' }>,
): Outcome {
  if (shapeOf(draft.tl) !== 'vertical') refuse('Only a vertical video has covered areas');
  const plan = edgesPlan(draft.tl, covered, draft.ctx.resolvedRects);
  const refusal = edgesRefusal(plan);
  if (refusal !== null) refuse(refusal);
  for (const [id, by] of plan.moves) {
    const { clip } = touch(draft, id);
    if (clip.kind === 'element') moveDown(clip.transform, by);
  }
  return { label: 'Move to edges' };
}
