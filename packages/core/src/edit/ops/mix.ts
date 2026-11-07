/**
 * The edits of the mix that are not a clip's or a track's own field: the stems of game sound
 * clips together (the mixer's stem faders), the master bus, and whether a link's fades follow
 * each other.
 */

import { firstProblem } from '../../field-checks.ts';
import { clipDuration, clipPlaces, fitFades } from '../clips.ts';
import type { MasterBus } from '../edit-timeline.ts';
import { VOLUME_LIMITS } from '../limits.ts';
import { fadeLinkOf } from '../links.ts';
import { checkMasterBus } from '../check-edit-timeline.ts';
import { listed, placeOf, quoted, refuse, touch } from './draft.ts';
import type { Draft } from './draft.ts';
import { fieldNames } from './field-names.ts';
import type { Outcome } from './outcome.ts';
import type { TimelineEdit } from './timeline-edit.ts';

const STEM_NAMES = {
  musicDb: 'Music',
  hitsoundsDb: 'Hitsounds',
  effectsDb: 'Effects',
} as const;

/** `-3.0 dB` / `+2.5 dB`. */
function decibels(db: number): string {
  return `${db < 0 ? '-' : '+'}${Math.abs(db).toFixed(1)} dB`;
}

/**
 * Sets one stem of game sound clips: every clip to `value` (`set`), or each clip's by `value`
 * more or less (`offset`, which keeps the differences between them). A result outside the
 * faders' range refuses the whole edit (nothing is clamped).
 */
export function setStems(draft: Draft, edit: Extract<TimelineEdit, { op: 'setStems' }>): Outcome {
  const ids = listed(draft, edit.clips);
  const { min, max } = VOLUME_LIMITS.gain;
  if (edit.mode !== 'set' && edit.mode !== 'offset') refuse('A stem is set or offset');
  if (!Object.hasOwn(STEM_NAMES, edit.stem))
    refuse(`A game sound has no stem ${String(edit.stem)}`);
  if (!Number.isFinite(edit.value)) refuse('A stem volume is a number of dB');
  const name = STEM_NAMES[edit.stem];
  for (const id of ids) {
    const { clip } = touch(draft, id, 'own');
    if (clip.kind !== 'gameplayAudio') refuse(`${quoted(draft, clip)} is not game sound`);
    const db = edit.mode === 'set' ? edit.value : clip.stems[edit.stem] + edit.value;
    if (!(db >= min && db <= max)) {
      refuse(`${quoted(draft, clip)} would be ${decibels(db)}, beyond ${min} to +${max} dB`);
    }
    clip.stems[edit.stem] = db;
  }
  const what =
    ids.length === 1 ? quoted(draft, placeOf(draft, ids[0]!).clip) : `${ids.length} clips`;
  return {
    label:
      edit.mode === 'set'
        ? `Set ${name} of ${what} to ${decibels(edit.value)}`
        : `Offset ${name} of ${what} by ${decibels(edit.value)}`,
    select: ids,
  };
}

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
 * Turns the fades of a link on or off. Turning them on copies the fades of `from` (one of the
 * link's two clips) onto the other, and refuses while the pair is out of sync or the clips start
 * or end apart, since the fades would not mean the same thing on both.
 */
export function setLinkFades(
  draft: Draft,
  edit: Extract<TimelineEdit, { op: 'setLinkFades' }>,
): Outcome {
  if (typeof edit.linked !== 'boolean') refuse('The fades of a link are linked or not');
  const link = draft.tl.links.find((candidate) => candidate.id === edit.link);
  if (link === undefined) refuse(`There is no link ${edit.link}`);
  if (edit.from !== link.video && edit.from !== link.audio) {
    refuse(`${edit.from} is not a clip of link ${edit.link}`);
  }
  const places = clipPlaces(draft.tl);
  const own = places.get(edit.from)!.clip;
  const otherId = edit.from === link.video ? link.audio : link.video;
  const other = places.get(otherId)!.clip;
  const pair = `${quoted(draft, own)} and ${quoted(draft, other)}`;
  if (!edit.linked) {
    link.fadesLinked = false;
    return { label: `Unlink the fades of ${pair}`, select: [edit.from, otherId] };
  }
  link.fadesLinked = true;
  const joined = fadeLinkOf(draft.tl, edit.from, draft.ctx.frameMs, places);
  if (joined?.kind !== 'partner') {
    refuse(
      `The fades of ${pair} cannot follow each other: they are out of sync or have other lengths`,
    );
  }
  touch(draft, otherId, 'partner');
  other.fadeInMs = own.fadeInMs;
  other.fadeOutMs = own.fadeOutMs;
  fitFades(other, clipDuration(other, draft.tl.clockRate));
  return { label: `Link the fades of ${pair}`, select: [edit.from, otherId] };
}
