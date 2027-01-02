/**
 * Fitting a time line to changed play facts (`fitTimelineToPlay`): the clock rate (Auto's mods
 * changed) or the replay's extent (skipping the intro switched on, a different fail) is no longer
 * the one the time line was cut for.
 *
 * Every track is fitted by one **time map** from the old video time to the new. The clips that
 * read the replay set it: what they cover is mapped by the same beatmap time (so it stretches
 * when the speed changes), and the time between and after them is shifted. Every clip on every
 * track, the cards, the backgrounds and the sounds included, has its edges mapped by it.
 */

import { copyData } from '../field-checks.ts';
import { mapOfOnePlay, movedRange, rangeWithin, setRange } from './fit-map.ts';
import type { NewRange, Rates, Reader, VideoTimeMap } from './fit-map.ts';
import { settleBeside } from './fit-room.ts';
import { placeInStep } from './fit-two-plays.ts';
import { goesOnIn } from './plan/card-timing.ts';
import { momentOfClip } from './replay.ts';
import type { ReplayRange } from './replay.ts';
import { clipDuration, clipEnd, fitFades, TIME_EPSILON } from './clips.ts';
import { isBeatmapVideoTrack } from './beatmap-video.ts';
import type {
  Animated,
  AudioClip,
  AudioTrack,
  EditTimeline,
  ElementClip,
  PlayfieldClip,
  SceneClip,
  SongClip,
  StoryboardAudioClip,
  StoryboardClip,
  VideoClip,
  VideoTrack,
} from './edit-timeline.ts';
import { CLOCK_RATE_LIMITS, MAX_VIDEO_MS, MIN_CLIP_MS, SCENE_CLIP_LIMITS } from './limits.ts';
import { MIN_SEGMENT_MS, playEnd } from './play-facts.ts';
import { settleTimelineRounding } from './settle-rounding.ts';
import { settleTimelineTransitions } from './settle-transitions.ts';
import { extentOf, factsOf, playOf, rangeRead, readsAPlay } from './plays.ts';
import type { PlayExtents, PlayNumber, PlaysFacts } from './plays.ts';

type PlayAudio = Extract<AudioClip, { kind: 'gameplayAudio'; part: 'play' }>;
type ReadingClip = PlayfieldClip | (ElementClip & { replay: { inPoint: number } }) | PlayAudio;

/** A clip that reads the replay, with its range in beatmap ms. */
function readerOf(clip: Readonly<VideoClip | AudioClip>): ReadingClip | null {
  if (clip.kind === 'playfield') return clip;
  if (clip.kind === 'element' && clip.replay !== null) return clip as ReadingClip;
  if (clip.kind === 'gameplayAudio' && clip.part === 'play') return clip;
  return null;
}

/** The beatmap range `[in, out)` of a reading clip at `rate`. */
function rangeOf(clip: Readonly<ReadingClip>, rate: number): { in: number; out: number } {
  if (clip.kind === 'element') {
    return { in: clip.replay.inPoint, out: clip.replay.inPoint + clip.duration * rate };
  }
  return { in: clip.inPoint, out: clip.outPoint };
}

/** The least a clip may read, beatmap ms: a playfield or its sound a segment, an element the shortest clip. */
const leastOf = (clip: Readonly<ReadingClip>, rate: number): number =>
  clip.kind === 'element' ? MIN_CLIP_MS * rate : MIN_SEGMENT_MS;

/** Where a card that reads the replay from `inPoint` reads it in the new extent. */
function refitCardStart(
  inPoint: number,
  was: Readonly<ReplayRange>,
  now: Readonly<ReplayRange>,
): number {
  if (Math.abs(inPoint - was.start) <= TIME_EPSILON) return now.start;
  // At or past the end of the play: as far past the new one.
  if (inPoint > was.end - TIME_EPSILON) return now.end + (inPoint - was.end);
  return Math.min(now.end, Math.max(now.start, inPoint));
}

type ReplayCard = SceneClip & { replay: { inPoint: number } };

/** A card the one before it pushed on from `start` reads as much later as the play is there. */
function movePushedCard(timeline: Readonly<EditTimeline>, card: ReplayCard, start: number): void {
  if (card.start === start) return;
  const from = momentOfClip(timeline, card, start);
  const to = momentOfClip(timeline, card, card.start);
  if (from === null || to === null) return;
  const { inPoint } = card.replay;
  const { end } = rangeRead(timeline, card);
  card.replay.inPoint = Math.max(inPoint, Math.min(end, inPoint + (to - from)));
}

type Piece = SceneClip | SongClip;

/** Ms of its card or of the song `clip` plays at `rate`: a song at the play's rate plays it faster. */
const playedOf = (clip: Readonly<Piece>, rate: number): number =>
  clip.kind === 'song' && clip.speed === 'play' ? clip.duration * rate : clip.duration;

/** Whether `later` goes on from where `earlier` stops, in time and in its card or song, at `rate`. */
function goesOn(earlier: Readonly<Piece>, later: Readonly<Piece>, rate: number): boolean {
  if (earlier.kind === 'scene' || later.kind === 'scene') {
    return earlier.kind === 'scene' && later.kind === 'scene' && goesOnIn(earlier, later);
  }
  return (
    earlier.speed === later.speed &&
    Math.abs(later.start - (earlier.start + earlier.duration)) <= TIME_EPSILON &&
    Math.abs(later.inPoint - (earlier.inPoint + playedOf(earlier, rate))) <= TIME_EPSILON
  );
}

/**
 * A card or a song cut into pieces stays one when the pieces' lengths change: each later piece
 * goes on in the card or the song from where the one before it now stops.
 */
function joinPieces(before: Readonly<EditTimeline>, after: EditTimeline): void {
  const piecesOf = (timeline: Readonly<EditTimeline>): Piece[] =>
    [...timeline.video, ...timeline.audio]
      .flatMap((track) => track.clips as readonly (VideoClip | AudioClip)[])
      .filter((clip): clip is Piece => clip.kind === 'scene' || clip.kind === 'song')
      .toSorted((a, b) => a.start - b.start);
  const olds = piecesOf(before);
  const now = new Map(piecesOf(after).map((piece) => [piece.id, piece]));
  // In the order of the video: the piece before has its new place when the next one reads it.
  for (const later of olds) {
    const earlier = olds.find((piece) => goesOn(piece, later, before.clockRate));
    if (earlier === undefined) continue;
    const went = now.get(earlier.id)!;
    const piece = now.get(later.id)!;
    const inPoint = went.inPoint + playedOf(went, after.clockRate);
    if (Math.abs(piece.inPoint - inPoint) > TIME_EPSILON) piece.inPoint = inPoint;
  }
}

/** A time line fitted to a play, and where the video times of the old one went. */
export interface PlayFit {
  readonly timeline: EditTimeline;
  /**
   * Where video time `t` of the old time line is in the fitted one (what the project keeps beside
   * the time line, the In and Out marks, goes through it). With the same rate it is the identity:
   * only a change of the rate moves what lies inside the clips.
   */
  map(t: number): number;
}

/** {@link fitTimelineToPlayWithMap} without the map. */
export function fitTimelineToPlay(
  timeline: Readonly<EditTimeline>,
  facts: PlaysFacts,
): EditTimeline {
  return fitTimelineToPlayWithMap(timeline, facts).timeline;
}

/**
 * `timeline` fitted to `facts`; `timeline` itself is not changed.
 *
 * - **Ranges.** Each clip that reads the replay (a playfield, an element's replay range, the
 *   play's sound): an edge on an end of the old extent moves to the same end of the new one; an
 *   end past the old extent's keeps what it ran over past the new one's; any other edge is kept,
 *   within the new extent. A clip left with too little (a playfield or its
 *   sound under `MIN_SEGMENT_MS`, an element under the shortest clip) keeps that length at the
 *   nearest place inside the replay and is disabled. Disabling is one-way: when a later fit gives
 *   the clip room again it stays disabled, and the user enables it. The user may have disabled or
 *   re-enabled it by hand since, and the fit cannot tell a clip it disabled from one the user did.
 * - **Time map.** The clock rate becomes the facts'. Where two clips read different replay
 *   times at one video time, a playfield sets the map, then an element, then the sound (the lower
 *   track first among equals). A clip
 *   that reads the replay starts where the map puts its start and lasts its range over the new
 *   rate; every other clip has its start and end mapped, so an edge inside a reading clip stays at
 *   the same beatmap time and a clip after the replay moves as a whole.
 * - A results card that reads the replay has its edges mapped like any other clip that does not set
 *   the map (after the play it keeps its length, over the play it is stretched with it) and
 *   starts reading at the same beatmap time, within the new extent.
 * - A clip that would now overlap the one before it on its track starts where that one ends.
 * - A new rate also moves what lies inside the clips: the keys of a video clip's properties are
 *   mapped like the clip's edges (they stay at the same beatmap time, and strictly in order), and
 *   the beatmap's own video, when it still plays at the old rate, plays at the new one from the
 *   same place in its file. The volume lines are in the sound's own time and need nothing. With the
 *   same rate none of this is done.
 * - Two plays. Clips in step with each other, of either play, stay in step, and one that is not
 *   keeps its distance: they move as one, and nothing that is off moves them (`placeInStep`).
 * - Links keep their offsets: a natural pair's sync stays 0; any other pair's `sync` is set
 *   again (a card and its song at the play's rate, say).
 *
 * Throws a `RangeError` for facts without a play of at least `MIN_SEGMENT_MS`.
 */
export function fitTimelineToPlayWithMap(
  timeline: Readonly<EditTimeline>,
  facts: PlaysFacts,
): PlayFit {
  const rate = facts.first.play.clockRate;
  if (!(rate >= CLOCK_RATE_LIMITS.min && rate <= CLOCK_RATE_LIMITS.max)) {
    throw new RangeError(
      `The clock rate must be from ${CLOCK_RATE_LIMITS.min} to ${CLOCK_RATE_LIMITS.max}`,
    );
  }
  const now: PlayExtents = {
    playExtent: rangeNow(facts, 1, rate),
    ...(timeline.others === undefined
      ? {}
      : {
          others: timeline.others.map((other) => ({
            ...other,
            playExtent: rangeNow(facts, other.play, rate),
          })),
        }),
  };
  return refit(timeline, now, rate);
}

function rangeNow(facts: PlaysFacts, play: PlayNumber, rate: number): ReplayRange {
  const own = factsOf(facts, play).play;
  if (own.clockRate !== rate) throw new RangeError('The plays must have one clock rate');
  const range = { start: own.start, end: playEnd(own) };
  if (!(range.end - range.start >= MIN_SEGMENT_MS)) {
    throw new RangeError(`The play must last at least ${MIN_SEGMENT_MS} ms`);
  }
  return range;
}

function refit(before: Readonly<EditTimeline>, now: PlayExtents, rate: number): PlayFit {
  const rates = { from: before.clockRate, to: rate };
  const after = copyData(before) as EditTimeline;
  after.clockRate = rate;
  after.playExtent = { ...now.playExtent };
  for (const other of after.others ?? []) {
    other.playExtent = { ...extentOf(now, other.play) };
  }

  // The new range of every clip that reads the replay.
  const ranges = new Map<string, NewRange>();
  const oldRanges = new Map<string, { in: number; out: number }>();
  const tracks: (VideoTrack | AudioTrack)[] = [...after.video, ...after.audio];
  for (const track of tracks) {
    for (const clip of track.clips as (VideoClip | AudioClip)[]) {
      const reader = readerOf(clip);
      if (reader === null) continue;
      const old = rangeOf(reader, rates.from);
      oldRanges.set(clip.id, old);
      const minimum = leastOf(reader, rate);
      const within = rangeRead(now, clip);
      const moved = movedRange(old, rangeRead(before, clip), within);
      ranges.set(clip.id, rangeWithin(moved, old.in, within, minimum));
    }
  }

  const readers = tracks.flatMap((track, index) =>
    (track.clips as (VideoClip | AudioClip)[]).flatMap((clip): Reader[] => {
      const from = oldRanges.get(clip.id);
      if (from === undefined) return [];
      const place = { start: clip.start, end: clipEnd(clip, rates.from) };
      const minimum = leastOf(readerOf(clip)!, rate);
      const range = ranges.get(clip.id)!;
      return [{ clip, track: index, from: { ...place, ...from }, range, minimum }];
    }),
  );
  const inStep = before.others === undefined ? null : placeInStep(readers, before, now, rates);
  const map: VideoTimeMap = inStep?.map ?? mapOfOnePlay(readers, rates);
  const mapFor = (clip: Readonly<VideoClip | AudioClip>): VideoTimeMap =>
    (readsAPlay(clip) ? inStep?.own.get(playOf(clip)) : undefined) ?? map;

  for (const [list, olds] of [
    [after.video, before.video],
    [after.audio, before.audio],
  ] as const) {
    list.forEach((track, index) => {
      track.clips.forEach((clip: VideoClip | AudioClip, n: number) => {
        const old = olds[index]!.clips[n]! as VideoClip | AudioClip;
        const place = inStep?.places.get(clip.id);
        const range = place && { ...place.range, fits: place.on };
        fitClip(clip, old, range ?? ranges.get(clip.id), mapFor(clip), rates);
        if (place !== undefined) clip.start = place.start;
        if (clip.kind === 'scene' && clip.replay !== undefined) {
          clip.replay.inPoint = refitCardStart(
            clip.replay.inPoint,
            rangeRead(before, clip),
            rangeRead(now, clip),
          );
        }
      });
    });
  }

  const cards = after.video
    .flatMap((track) => track.clips)
    .filter((clip) => clip.kind === 'scene' && clip.replay !== undefined) as ReplayCard[];
  const starts = new Map(cards.map((card) => [card, card.start]));
  tracks.forEach((track, index) => {
    const clips = track.clips as (VideoClip | AudioClip)[];
    const reads = inStep !== null && readers.some((reader) => reader.track === index);
    if (reads) settleBeside(clips, inStep.places, rate);
    else settleTrack(clips, rate);
  });
  for (const [card, start] of starts) movePushedCard(after, card, start);
  if (rates.from !== rates.to) retimeContents(before, after, map, rates);
  settleTimelineRounding(after);
  settleTimelineTransitions(after);
  joinPieces(before, after);
  // A clip whose length changed (a play re-rated or cut to another extent) holds shorter fades.
  for (const track of tracks) {
    for (const clip of track.clips as (VideoClip | AudioClip)[]) {
      fitFades(clip, clipDuration(clip, rate));
    }
  }
  return { timeline: after, map: (t) => (rates.from === rates.to ? t : map.map(t)) };
}

/** The least distance, ms, between two keys of one property that the map brought together. */
const KEY_GAP_MS = 0.001;

/** `animated`'s keys (ms from the clip's start) moved by `move`, kept in strict order within the limits of a key. */
function moveKeys(animated: Animated<unknown>, move: (at: number) => number): void {
  let previous = Number.NEGATIVE_INFINITY;
  for (const key of animated.keys) {
    const moved = Math.min(MAX_VIDEO_MS, Math.max(-MAX_VIDEO_MS, move(key.at)));
    key.at = moved > previous ? moved : previous + KEY_GAP_MS;
    previous = key.at;
  }
}

/**
 * What lies inside the clips of a play whose rate changed: the keys of every video clip's
 * properties go through the time map from the clip's old start to its new one, and the beatmap's
 * video, if it plays at the old rate, at the new one.
 */
function retimeContents(
  before: Readonly<EditTimeline>,
  after: EditTimeline,
  map: VideoTimeMap,
  rates: Rates,
): void {
  const olds = new Map<string, VideoClip>();
  for (const track of before.video) for (const clip of track.clips) olds.set(clip.id, clip);
  for (const track of after.video) {
    for (const clip of track.clips) {
      const old = olds.get(clip.id)!;
      const { transform } = clip;
      for (const property of [
        transform.position,
        transform.scale,
        transform.rotation,
        transform.opacity,
        transform.crop,
      ] as Animated<unknown>[]) {
        moveKeys(property, (at) => map.map(old.start + at) - clip.start);
      }
      if (
        clip.kind === 'element' &&
        clip.type === 'video' &&
        isBeatmapVideoTrack(track) &&
        Math.abs(clip.media.speed - rates.from) <= TIME_EPSILON
      ) {
        clip.media.speed = rates.to;
      }
    }
  }
}

/** Moves `clip` (a copy of `old`) through `map`; a reading clip takes its new range. */
function fitClip(
  clip: VideoClip | AudioClip,
  old: Readonly<VideoClip | AudioClip>,
  range: Readonly<NewRange> | undefined,
  map: VideoTimeMap,
  rates: Rates,
): void {
  const start = map.map(old.start);
  const end = map.map(clipEnd(old, rates.from));
  clip.start = start;
  if (range !== undefined) {
    setRange(clip, range, rates.to);
    if (clip.kind === 'element' && rates.from === rates.to) {
      const was = rangeOf(old as ReadingClip, rates.from);
      // A range at the same rate that did not change (an edge on the extent's end may differ from
      // the clip's own by the last bit) keeps its length: the way over beatmap ms and back is not exact.
      const kept =
        Math.abs(range.in - was.in) <= TIME_EPSILON &&
        Math.abs(range.out - was.out) <= TIME_EPSILON;
      if (kept) clip.duration = (old as ElementClip).duration;
    }
    if (!range.fits) clip.disabled = true;
    return;
  }
  // Both edges moved by the same amount: the length is the one it was, not `end - start`, which
  // is off by the last bit when the edges are far from zero.
  const lengthOf = (was: number): number =>
    Math.abs(end - start - was) <= TIME_EPSILON ? was : end - start;
  switch (clip.kind) {
    case 'scene':
      clip.duration = Math.min(
        SCENE_CLIP_LIMITS.max,
        Math.max(SCENE_CLIP_LIMITS.min, lengthOf(clip.duration)),
      );
      break;
    case 'storyboard':
    case 'storyboardAudio': {
      clip.duration = Math.max(MIN_CLIP_MS, lengthOf(clip.duration));
      // The storyboard keeps to the play it runs beside: where it first meets a clip that reads
      // the replay, it shows (and plays) the beatmap time it did there, moved as that clip's time
      // moved.
      const was = old as Readonly<StoryboardClip | StoryboardAudioClip>;
      const read = map.readIn(old.start, clipEnd(old, rates.from));
      if (read === null) break;
      const gapWas = read.at - old.start;
      const gapNow = read.mapped - start;
      clip.inPoint =
        rates.from === rates.to && Math.abs(gapWas - gapNow) <= TIME_EPSILON
          ? was.inPoint + read.shift
          : was.inPoint + gapWas * rates.from + read.shift - gapNow * rates.to;
      break;
    }
    case 'background':
    case 'element':
    case 'song':
    case 'media':
      clip.duration = Math.max(MIN_CLIP_MS, lengthOf(clip.duration));
      break;
    default:
      // A failure effect and its sound keep their length.
      break;
  }
}

/** A track after its clips moved: none overlapping the one before it (a later one starts where the earlier one ends). */
function settleTrack(clips: (VideoClip | AudioClip)[], rate: number): void {
  clips.sort((a, b) => a.start - b.start);
  let previous: VideoClip | AudioClip | null = null;
  for (const clip of clips) {
    if (previous !== null) {
      const end = clipEnd(previous, rate);
      if (clip.start < end - TIME_EPSILON) clip.start = end;
    }
    previous = clip;
  }
}
