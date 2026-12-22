/** The song of the results card, laid after the play's own sound when the card is moved. */

import { TIME_EPSILON, clipEnd, fitFades } from '../clips.ts';
import type { AudioClip, EditTimeline, SceneClip } from '../edit-timeline.ts';
import { MIN_CLIP_MS } from '../limits.ts';
import { endOf, touch } from './draft.ts';
import type { AnyClip, Draft } from './draft.ts';
import { sourceRate } from './geometry.ts';

type PlaySound = Extract<AudioClip, { kind: 'gameplayAudio'; part: 'play' }>;

const near = (a: number, b: number): boolean => Math.abs(a - b) <= TIME_EPSILON;

const isPlaySound = (clip: Readonly<AnyClip>): clip is PlaySound =>
  clip.kind === 'gameplayAudio' && clip.part === 'play';

/** Where the replay ends in a sound of the play, which is silent from there on; no bound for any other clip. */
export function replayedEnd(clip: Readonly<AnyClip>, timeline: Readonly<EditTimeline>): number {
  if (!isPlaySound(clip)) return Infinity;
  return clip.start + (timeline.playExtent.end - clip.inPoint) / timeline.clockRate;
}

/** The sounds of the play that are heard, on every track. */
function playSounds(timeline: Readonly<EditTimeline>): PlaySound[] {
  return timeline.audio
    .filter((track) => !track.muted)
    .flatMap((track) => track.clips.filter(isPlaySound))
    .filter((clip) => !clip.disabled);
}

/** Until when the play is heard over a card that covers `span`: the card's start when it is not. */
function heardUntil(
  timeline: Readonly<EditTimeline>,
  span: { start: number; end: number },
): number {
  return playSounds(timeline)
    .filter((clip) => clip.start < span.end)
    .map((clip) =>
      Math.min(span.end, clipEnd(clip, timeline.clockRate), replayedEnd(clip, timeline)),
    )
    .reduce((latest, end) => Math.max(latest, end), span.start);
}

/** The time of the song the play is at, at video time `at`: read from the play's sound that reaches it. */
function songTimeAt(timeline: Readonly<EditTimeline>, at: number): number | null {
  const rate = timeline.clockRate;
  const sound = playSounds(timeline).find(
    (clip) => clip.start <= at + TIME_EPSILON && clipEnd(clip, rate) >= at - TIME_EPSILON,
  );
  return sound === undefined ? null : sound.inPoint + (at - sound.start) * rate;
}

/**
 * Lays the songs among `carried` (already moved with `card`, which was at its place of
 * `draft.before` and now covers `now`): a song that began with the card, or where the play's sound
 * stopped, begins where the play's sound stops now. One that went on from the play's sound still
 * does. Where the play is heard to the end of the card the song is switched off; once it is not
 * any more, the song is back on.
 */
export function followSound(
  draft: Draft,
  card: Readonly<SceneClip>,
  now: { start: number; end: number },
  carried: ReadonlySet<string>,
): void {
  const rate = draft.tl.clockRate;
  const then = { start: card.start, end: card.start + card.duration };
  const heardThen = heardUntil(draft.before, then);
  const heard = heardUntil(draft.tl, now);
  const covers = (span: { end: number }, until: number): boolean => span.end - until < MIN_CLIP_MS;
  const before = draft.before.audio.flatMap((track) => (track.locked ? [] : track.clips));
  for (const was of before) {
    if ((was.kind !== 'song' && was.kind !== 'media') || !carried.has(was.id)) continue;
    if (!near(was.start, then.start) && !near(was.start, heardThen)) continue;
    const { clip } = touch(draft, was.id);
    if (clip.kind !== 'song' && clip.kind !== 'media') continue;
    const covered = covers(now, heard);
    const start = covered ? now.start : heard;
    const end = near(endOf(draft, clip), now.end) || clip.disabled ? now.end : endOf(draft, clip);
    if (end - start < MIN_CLIP_MS) continue;
    const played =
      was.kind === 'song' && was.speed === 'play' ? songTimeAt(draft.before, was.start) : null;
    const goesOn = played !== null && Math.abs(played - was.inPoint) < 1;
    const later = (start - now.start - (was.start - then.start)) * sourceRate(was, rate);
    clip.inPoint = Math.max(
      0,
      (goesOn ? songTimeAt(draft.tl, start) : null) ?? was.inPoint + later,
    );
    clip.start = start;
    clip.duration = end - start;
    fitFades(clip, clip.duration);
    if (covered) clip.disabled = true;
    else if (covers(then, heardThen)) clip.disabled = false;
  }
}
