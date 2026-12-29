import { factsOf, playField, playOf, playsOf, rangeRead } from '../plays.ts';
import type { AudioClip, VideoClip } from '../edit-timeline.ts';
import type { PlayNumber } from '../plays.ts';
import { isOfOnePlay } from '../two-plays-sides.ts';
import { clipName, listed, placeOf, quoted, refuse, touch } from './draft.ts';
import type { AnyClip, Draft } from './draft.ts';
import { trimClip } from './geometry.ts';
import type { Outcome } from './outcome.ts';
import type { TimelineEdit } from './timeline-edit.ts';

const showsFailure = (clip: Readonly<AnyClip>): boolean =>
  clip.kind === 'fail' || (clip.kind === 'gameplayAudio' && clip.part === 'fail');

/** Takes off what of `clip` lies before the start of its play, so that it stays in step with the rest. */
function startInside(draft: Draft, clip: VideoClip | AudioClip): void {
  const from =
    clip.kind === 'playfield' || (clip.kind === 'gameplayAudio' && clip.part === 'play')
      ? clip.inPoint
      : clip.kind === 'element'
        ? clip.replay?.inPoint
        : undefined;
  if (from === undefined) return;
  const early = rangeRead(draft.tl, clip).start - from;
  if (early > 0) trimClip(draft, clip, 'start', clip.start + early / draft.tl.clockRate, 'own');
}

/** Has each clip read `edit.play`; where it is, its look and its sound stay the clip's own. */
export function setPlay(draft: Draft, edit: Extract<TimelineEdit, { op: 'setPlay' }>): Outcome {
  const ids = listed(draft, edit.clips);
  if (!playsOf(draft.tl).includes(edit.play)) refuse('This video does not have that play');
  for (const id of ids) {
    const { clip } = placeOf(draft, id);
    if (!isOfOnePlay(clip)) refuse(`${clipName(clip)} is of no one play`);
    if (showsFailure(clip) && !failed(draft, edit.play)) refuse('That play did not fail');
  }
  for (const id of ids) {
    const clip = touch(draft, id).clip as { play?: 2 } & AnyClip;
    if (playOf(clip) === edit.play) continue;
    delete clip.play;
    Object.assign(clip, playField(edit.play));
    startInside(draft, clip);
  }
  const of = ids.length === 1 ? quoted(placeOf(draft, ids[0]!).clip) : `${ids.length} clips`;
  return { label: `Player of ${of}` };
}

function failed(draft: Draft, play: PlayNumber): boolean {
  return factsOf(draft.ctx.facts, play).play.failTime !== null;
}
