/**
 * The edits of the mix that are not a clip's or a track's own field: the master bus, and whether
 * a link's fades follow each other.
 */

import { firstProblem } from '../../field-checks.ts';
import { clipDuration, fitFades } from '../clips.ts';
import type { MasterBus } from '../edit-timeline.ts';
import { fadeLinkOf } from '../links.ts';
import { checkMasterBus } from '../check-edit-timeline.ts';
import { placeOf, placesOf, quoted, refuse, touch } from './draft.ts';
import type { Draft } from './draft.ts';
import { fieldNames } from './field-names.ts';
import type { Outcome } from './outcome.ts';
import type { TimelineEdit } from './timeline-edit.ts';

/** Changes the master bus; the result must be a valid bus, and at least one field must change. */
export function setMaster(draft: Draft, patch: Partial<MasterBus>): Outcome {
  const fields = Object.entries(patch).filter(([, value]) => value !== undefined);
  if (fields.length === 0) refuse('Nothing to change');
  const next = { ...draft.tl.master, ...Object.fromEntries(fields) };
  const problem = firstProblem(() => {
    checkMasterBus(next, 'master');
  });
  if (problem !== null) refuse(`Not a valid master: ${problem}`);
  draft.tl.master = next;
  return { label: `Set master ${fieldNames(fields.map(([field]) => field))}` };
}

/**
 * Turns the fades of a link on or off. Turning them on copies the fades of `from` (a clip of the
 * link) onto the members that start and end with it, and refuses while no member does, since the
 * fades would not mean the same thing on both.
 */
export function setLinkFades(
  draft: Draft,
  edit: Extract<TimelineEdit, { op: 'setLinkFades' }>,
): Outcome {
  if (typeof edit.linked !== 'boolean') refuse('The fades of a link are linked or not');
  const link = draft.tl.links.find((candidate) => candidate.id === edit.link);
  if (link === undefined) refuse(`There is no link ${edit.link}`);
  if (!link.clips.includes(edit.from)) refuse(`${edit.from} is not a clip of link ${edit.link}`);
  const own = placeOf(draft, edit.from).clip;
  const name = quoted(draft, own);
  if (!edit.linked) {
    link.fadesLinked = false;
    return { label: `Unlink the fades of ${name} and its linked clips`, select: [edit.from] };
  }
  link.fadesLinked = true;
  const joined = fadeLinkOf(draft.tl, edit.from, draft.ctx.frameMs, placesOf(draft));
  if (joined?.kind !== 'partner') {
    refuse(
      `The fades of ${name} cannot follow the linked clips: none of them starts and ends with it`,
    );
  }
  for (const id of joined.clips) {
    const other = touch(draft, id, 'partner').clip;
    other.fadeInMs = own.fadeInMs;
    other.fadeOutMs = own.fadeOutMs;
    fitFades(other, clipDuration(other, draft.tl.clockRate));
  }
  return { label: `Link the fades of ${name} and its linked clips`, select: [edit.from] };
}
