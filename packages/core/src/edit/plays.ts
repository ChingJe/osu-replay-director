import type {
  AudioClip,
  EditTimeline,
  ElementClip,
  OtherPlay,
  SceneClip,
  VideoClip,
} from './edit-timeline.ts';
import type { ClipLayer } from './frame-plan.ts';
import { playEnd } from './play-facts.ts';
import type { PlayFacts } from './play-facts.ts';
import type { ReplayRange } from './replay.ts';
import { FIRST_PLAY, LEFT_PLAY_KEY, SECOND_PLAY } from '../styles/comparison-option.ts';
import type { OptionValues } from '../styles/option-schema.ts';

const PLAY_KINDS: readonly string[] = ['playfield', 'fail', 'element', 'gameplayAudio'];

export type PlayNumber = 1 | OtherPlay;

export type PlayExtents = Readonly<Pick<EditTimeline, 'playExtent' | 'others'>>;

/** A clip, in a time line or to be put in one, as far as it says which plays it is of. */
export interface PlayClip extends PlayPart {
  readonly kind: string;
}

/** What a plan or a schedule says of one play: a layer, a playback read, a sound. */
export interface PlayPart {
  readonly play?: OtherPlay | undefined;
}

/** The play `part` is of. The field itself is read nowhere else: left out, it means the first. */
export function playOf(part: Readonly<VideoClip | AudioClip | ClipLayer> | PlayPart): PlayNumber {
  return ('play' in part ? part.play : undefined) ?? 1;
}

export function playsOf(timeline: PlayExtents): PlayNumber[] {
  return [1, ...(timeline.others ?? []).map(({ play }) => play)];
}

/** Whether clips of `kind` can say which play they are of. */
export function canNameAPlay(kind: string): boolean {
  return PLAY_KINDS.includes(kind);
}

/**
 * Whether `clip` keeps in time with one play; the others keep in time with the video, an element
 * that does not read the replay (a caption, a picture) among them.
 */
export function readsAPlay(clip: Readonly<VideoClip | AudioClip>): boolean {
  return canNameAPlay(clip.kind) && !(clip.kind === 'element' && clip.replay === null);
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

/** From the first start of the plays to the last end. */
export function extentOfAll(extents: PlayExtents): Readonly<ReplayRange> {
  if (extents.others === undefined) return extents.playExtent;
  const ranges = playsOf(extents).map((play) => extentOf(extents, play));
  return {
    start: Math.min(...ranges.map(({ start }) => start)),
    end: Math.max(...ranges.map(({ end }) => end)),
  };
}

/**
 * The beatmap range a game sound clip of `play` has something to play in. The first play's clips
 * have the song, which sounds while any play is there.
 */
export function soundExtentOf(extents: PlayExtents, play: PlayNumber): Readonly<ReplayRange> {
  return play === 1 ? extentOfAll(extents) : extentOf(extents, play);
}

/** A comparison, or a card in a style for two plays, whose options say which play is on its left. */
type ComparingClip = (ElementClip & { type: 'comparison' }) | SceneClip;

/** Whether `clip` shows two plays against each other: it is of both, and names neither. */
export function comparesPlays(clip: Readonly<{ kind: string }>): clip is ComparingClip {
  if (clip.kind === 'scene') {
    const left = (clip as SceneClip).options[LEFT_PLAY_KEY];
    return left === FIRST_PLAY || left === SECOND_PLAY;
  }
  return clip.kind === 'element' && (clip as ElementClip).type === 'comparison';
}

/** The plays a comparison has on its left and on its right (above and below in a vertical video). */
export function sidesOf(clip: Readonly<Pick<ComparingClip, 'options'>>): [PlayNumber, PlayNumber] {
  return clip.options[LEFT_PLAY_KEY] === SECOND_PLAY ? [2, 1] : [1, 2];
}

/** `options` of a clip that compares two plays, with `left` on its left; any other's as they are. */
export function withLeftPlay(options: OptionValues, left: PlayNumber): OptionValues {
  if (!Object.hasOwn(options, LEFT_PLAY_KEY)) return options;
  return { ...options, [LEFT_PLAY_KEY]: left === 1 ? FIRST_PLAY : SECOND_PLAY };
}

/** The plays `clip` shows, in the order of their numbers. */
export function playsRead(clip: Readonly<PlayClip>): readonly PlayNumber[] {
  return comparesPlays(clip) ? [1, 2] : [playOf(clip)];
}

/**
 * The beatmap range `clip` has something to read in: its play's; every play's for what shows both,
 * for an element, which shows how its play ended while another goes on, and for the song.
 */
export function rangeRead(extents: PlayExtents, clip: Readonly<PlayClip>): Readonly<ReplayRange> {
  if (clip.kind === 'element' || comparesPlays(clip)) return extentOfAll(extents);
  const read = clip.kind === 'gameplayAudio' ? soundExtentOf : extentOf;
  return read(extents, playOf(clip));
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

/** Undefined for a play of the time line that is not loaded. */
export function knownFactsOf(facts: PlaysFacts, play: PlayNumber): Readonly<PlayFacts> | undefined {
  if (play === 1) return facts.first;
  return facts.others.find((other) => other.play === play)?.facts;
}

export function factsOf(facts: PlaysFacts, play: PlayNumber): Readonly<PlayFacts> {
  const known = knownFactsOf(facts, play);
  if (known === undefined) throw new RangeError(`There are no facts of play ${play}`);
  return known;
}

/** One value for each play of a video, asked for by the play's number. */
export class PerPlay<T> {
  readonly first: T;
  private readonly others: ReadonlyMap<OtherPlay, T>;

  constructor(first: T, others: Iterable<readonly [OtherPlay, T]> = []) {
    this.first = first;
    this.others = new Map(others);
  }

  of(play: PlayNumber): T {
    if (play === 1) return this.first;
    if (!this.others.has(play)) throw new RangeError(`There is nothing of play ${play}`);
    return this.others.get(play)!;
  }

  all(): T[] {
    return [this.first, ...this.others.values()];
  }

  entries(): [PlayNumber, T][] {
    return [[1, this.first], ...this.others];
  }

  map<U>(make: (value: T, play: PlayNumber) => U): PerPlay<U> {
    const first = make(this.first, 1);
    const others = [...this.others].map(([play, value]) => [play, make(value, play)] as const);
    return new PerPlay(first, others);
  }
}

export function factsOfPlays(
  facts: PerPlay<Readonly<PlayFacts>>,
  plays: readonly PlayNumber[],
): PlaysFacts {
  return {
    first: facts.first,
    others: plays.flatMap((play) => (play === 1 ? [] : [{ play, facts: facts.of(play) }])),
  };
}

type Clips = Pick<EditTimeline, 'video' | 'audio' | 'others'>;

/**
 * `timeline` with the clips of `play` alone. What names no play (a card of one play, the
 * storyboard, the background) is the first's; what compares the plays is of every one (see `clipOfPlay`).
 */
export function clipsOfPlay<T extends Clips>(timeline: Readonly<T>, play: PlayNumber): Readonly<T> {
  if (timeline.others === undefined) return timeline;
  return {
    ...timeline,
    video: timeline.video.map((track) => ({
      ...track,
      clips: track.clips.flatMap((clip) => clipOfPlay(clip, play) ?? []),
    })),
    audio: timeline.audio.map((track) => ({
      ...track,
      clips: track.clips.filter((clip) => playOf(clip) === play),
    })),
  };
}

/**
 * `clip` as what it shows of `play`; null when it shows nothing of that play. A card of two plays
 * has the values typed for the player of `play` as its `player`.
 */
export function clipOfPlay(
  clip: Readonly<VideoClip>,
  play: PlayNumber,
): Readonly<VideoClip> | null {
  if (!comparesPlays(clip)) return playOf(clip) === play ? clip : null;
  if (clip.kind !== 'scene') return clip;
  const { player, secondPlayer, ...card } = clip;
  const own = play === 1 ? player : secondPlayer;
  return own === undefined ? card : { ...card, player: own };
}
