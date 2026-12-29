import { withOpponent } from '../change-opponent.ts';
import { refuse } from './draft.ts';
import type { Draft } from './draft.ts';
import type { Outcome } from './outcome.ts';
import type { TimelineEdit } from './timeline-edit.ts';

export function setOpponent(
  draft: Draft,
  { replay, facts, names, failure }: Extract<TimelineEdit, { op: 'setOpponent' }>,
): Outcome {
  if (draft.tl.others === undefined) refuse('Only a video of two plays has a second one to change');
  const was = draft.ctx.facts;
  const now = { ...was, others: [{ play: 2 as const, facts }] };
  const { mediaLengths } = draft.ctx;
  draft.tl = withOpponent(draft.tl, {
    replay,
    facts: { was, now },
    names,
    failure,
    mediaLengths,
  });
  return { label: `Change ${names.was[1]}` };
}
