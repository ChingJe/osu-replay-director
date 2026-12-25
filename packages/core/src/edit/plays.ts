import type { AudioClip, EditTimeline, OtherPlay, VideoClip } from './edit-timeline.ts';
import { playEnd } from './play-facts.ts';
import type { PlayFacts } from './play-facts.ts';
import type { ReplayRange } from './replay.ts';

const PLAY_KINDS: readonly string[] = ['playfield', 'fail', 'element', 'gameplayAudio'];

export type PlayNumber = 1 | OtherPlay;

export type PlayExtents = Readonly<Pick<EditTimeline, 'playExtent' | 'others'>>;

export function playOf(clip: Readonly<VideoClip | AudioClip>): PlayNumber {
  return ('play' in clip ? clip.play : undefined) ?? 1;
}

export function playsOf(timeline: PlayExtents): PlayNumber[] {
  return [1, ...(timeline.others ?? []).map(({ play }) => play)];
}

/** Whether `clip` is of the kinds that belong to one play; the others belong to the video. */
export function readsAPlay(clip: Readonly<{ kind: string }>): boolean {
  return PLAY_KINDS.includes(clip.kind);
}

/** `play` as a clip or a layer names it. */
export function playField(play: PlayNumber): { play?: OtherPlay } {
  return play === 1 ? {} : { play };
}

export function extentOf(extents: PlayExtents, play: PlayNumber): Readonly<ReplayRange> {
  if (play === 1) return extents.playExtent;
  const entry = extents.others?.find((other) => other.play === play);
  if (entry === undefined) throw new RangeError(`The time line has no play ${play}`);
  return entry.playExtent;
}

/** The facts of every play of a time line; those of the song are the same in each. */
export interface PlaysFacts {
  readonly first: Readonly<PlayFacts>;
  readonly others: readonly { readonly play: OtherPlay; readonly facts: Readonly<PlayFacts> }[];
}

export function onePlay(first: Readonly<PlayFacts>): PlaysFacts {
  return { first, others: [] };
}

/** How long the plays last side by side, video ms: from the first start to the last end. */
export function playsDuration({ first, others }: PlaysFacts): number {
  const plays = [first, ...others.map(({ facts }) => facts)].map(({ play }) => play);
  const start = Math.min(...plays.map((play) => play.start));
  return (Math.max(...plays.map(playEnd)) - start) / first.play.clockRate;
}

export function factsOf(facts: PlaysFacts, play: PlayNumber): Readonly<PlayFacts> {
  if (play === 1) return facts.first;
  const entry = facts.others.find((other) => other.play === play);
  if (entry === undefined) throw new RangeError(`There are no facts of play ${play}`);
  return entry.facts;
}
