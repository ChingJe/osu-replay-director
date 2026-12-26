import { firstProblem, number } from '../../field-checks.ts';
import { clipDuration, REPLAY_ELEMENT_TYPES } from '../clips.ts';
import type { EditTimeline, ElementClip, SceneClip } from '../edit-timeline.ts';
import { MAX_SOURCE_MS } from '../limits.ts';
import { extentOf, playOf, rangeRead } from '../plays.ts';
import type { PlayNumber } from '../plays.ts';
import { playfieldTimeAt, readsReplay, stepWithPlay } from '../replay.ts';
import type { ReplayClip } from '../replay.ts';
import { clipName, listed, placeOf, quoted, refuse, touch } from './draft.ts';
import type { AnyClip, Draft } from './draft.ts';
import type { Outcome } from './outcome.ts';
import type { TimelineEdit } from './timeline-edit.ts';

type SetReplay = Extract<TimelineEdit, { op: 'setReplay' }>;

/** A clip that shows the play's result or the replay, as its user chooses. */
type Reader = ElementClip | SceneClip;

export function canReadReplay(clip: Readonly<AnyClip>): clip is Reader {
  return clip.kind === 'scene'
    ? clip.scene === 'results'
    : clip.kind === 'element' && REPLAY_ELEMENT_TYPES.includes(clip.type);
}

export function heldInReplay(
  timeline: Readonly<EditTimeline>,
  ms: number,
  play: PlayNumber,
): number {
  const { start, end } = extentOf(timeline, play);
  return Math.min(end, Math.max(start, ms));
}

export function showSource(draft: Draft, clip: Reader, source: 'replay' | 'result'): void {
  if (clip.kind === 'scene') {
    if (source === 'result') delete clip.replay;
    else clip.replay = { inPoint: stepWithPlay(draft.tl, clip.start, playOf(clip)) };
    return;
  }
  if (source === 'result') {
    clip.replay = null;
    return;
  }
  // From the replay at the playfield's moment, kept so that the clip ends inside the replay when it
  // fits; a clip longer than the replay starts at its start and holds the last state past its end.
  const extent = rangeRead(draft.tl, clip);
  const rate = draft.tl.clockRate;
  const reach = clipDuration(clip, rate) * rate;
  const wanted = playfieldTimeAt(draft.tl, clip.start, playOf(clip)) ?? extent.start;
  clip.replay = {
    inPoint: Math.max(extent.start, Math.min(Math.max(wanted, extent.start), extent.end - reach)),
  };
}

const subject = (clips: readonly Readonly<AnyClip>[]): string =>
  clips.length === 1 ? quoted(clips[0]!) : `${clips.length} clips`;

function setStart(draft: Draft, clips: readonly AnyClip[], startsAt: number | 'match'): Outcome {
  const readers = clips.map((clip): Exclude<ReplayClip, { kind: 'playfield' }> => {
    if (!readsReplay(clip) || clip.kind === 'playfield') {
      refuse(`${clipName(clip)} does not count along with the replay`);
    }
    return clip;
  });
  if (startsAt !== 'match') {
    const problem = firstProblem(() => number(startsAt, 'start', -MAX_SOURCE_MS, MAX_SOURCE_MS));
    if (problem !== null) refuse(`Not a valid start: ${problem}`);
  }
  for (const clip of readers) {
    touch(draft, clip.id);
    clip.replay.inPoint =
      startsAt === 'match'
        ? stepWithPlay(draft.tl, clip.start, playOf(clip))
        : heldInReplay(draft.tl, startsAt, playOf(clip));
  }
  return {
    label:
      startsAt === 'match'
        ? `Match ${subject(readers)} to the play`
        : `Set the replay start of ${subject(readers)}`,
  };
}

export function setReplay(draft: Draft, edit: SetReplay): Outcome {
  const clips = listed(draft, edit.clips).map((id) => placeOf(draft, id).clip);
  const { patch } = edit;
  if ('startsAt' in patch) return setStart(draft, clips, patch.startsAt);
  if ('source' in patch) {
    const readers = clips.map((clip): Reader => {
      if (!canReadReplay(clip)) refuse(`${clipName(clip)} has no source`);
      return clip;
    });
    for (const clip of readers) {
      touch(draft, clip.id);
      showSource(draft, clip, patch.source);
    }
    return { label: `Show the ${patch.source} in ${subject(readers)}` };
  }
  const cards = clips.map((clip): SceneClip => {
    if (clip.kind !== 'scene' || clip.scene !== 'results') {
      refuse(`${clipName(clip)} is not a results card`);
    }
    return clip;
  });
  for (const card of cards) {
    touch(draft, card.id);
    if (patch.finalTag) card.finalTag = true;
    else delete card.finalTag;
  }
  const verb = patch.finalTag ? 'Show' : 'Hide';
  return { label: `${verb} the “Final result” tag of ${subject(cards)}` };
}
