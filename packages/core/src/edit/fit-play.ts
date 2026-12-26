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
import { playMomentAt } from './replay.ts';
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
  StoryboardAudioClip,
  StoryboardClip,
  VideoClip,
  VideoTrack,
} from './edit-timeline.ts';
import { CLOCK_RATE_LIMITS, MAX_VIDEO_MS, MIN_CLIP_MS, SCENE_CLIP_LIMITS } from './limits.ts';
import { MIN_SEGMENT_MS, playEnd } from './play-facts.ts';
import { settleTimelineRounding } from './settle-rounding.ts';
import { settleTimelineTransitions } from './settle-transitions.ts';
import { extentOf, factsOf, playOf, playsOf, readsAPlay, soundExtentOf } from './plays.ts';
import type { PlayExtents, PlayNumber, PlaysFacts } from './plays.ts';

type PlayAudio = Extract<AudioClip, { kind: 'gameplayAudio'; part: 'play' }>;
type Reader = PlayfieldClip | (ElementClip & { replay: { inPoint: number } }) | PlayAudio;

/** A clip that reads the replay, with its range in beatmap ms. */
function readerOf(clip: Readonly<VideoClip | AudioClip>): Reader | null {
  if (clip.kind === 'playfield') return clip;
  if (clip.kind === 'element' && clip.replay !== null) return clip as Reader;
  if (clip.kind === 'gameplayAudio' && clip.part === 'play') return clip;
  return null;
}

/** The beatmap range `[in, out)` of a reading clip at `rate`. */
function rangeOf(clip: Readonly<Reader>, rate: number): { in: number; out: number } {
  if (clip.kind === 'element') {
    return { in: clip.replay.inPoint, out: clip.replay.inPoint + clip.duration * rate };
  }
  return { in: clip.inPoint, out: clip.outPoint };
}

/** One reading clip before and after fitting: video times and beatmap ranges. */
interface Refit {
  from: { start: number; end: number; in: number; out: number };
  to: { start: number; end: number; in: number; out: number };
}

/** How video times move. */
interface VideoTimeMap {
  /** Where video time `t` goes. */
  map(t: number): number;
  /**
   * Where the first reading clip of the map that overlaps the old video span `[start, end)` begins
   * to overlap it (`at`), where that goes (`mapped`), and how much later in beatmap time the
   * replay is read there than it was (`shift`, as `map` keeps it); null when none overlaps.
   */
  readIn(start: number, end: number): { at: number; mapped: number; shift: number } | null;
}

/** The map of the refits that set it, in time order. */
class TimeMap implements VideoTimeMap {
  private readonly refits: readonly Refit[];
  private readonly rates: { from: number; to: number };

  constructor(refits: readonly Refit[], rates: { from: number; to: number }) {
    this.refits = refits;
    this.rates = rates;
  }

  /** Where the last of its clips ended and ends, video ms; null without clips. */
  get end(): { from: number; to: number } | null {
    const last = this.refits.at(-1);
    return last === undefined ? null : { from: last.from.end, to: last.to.end };
  }

  map(t: number): number {
    let shift = 0;
    for (const { from, to } of this.refits) {
      if (t < from.start - TIME_EPSILON) break;
      if (Math.abs(t - from.start) <= TIME_EPSILON) return to.start;
      if (Math.abs(t - from.end) <= TIME_EPSILON) return to.end;
      if (t < from.end) {
        // The same beatmap time, within what is left of the clip.
        const beatmap = from.in + (t - from.start) * this.rates.from;
        const kept = Math.min(to.out, Math.max(to.in, beatmap));
        // At one rate, and with nothing held back, going through beatmap time and back would only
        // move `t` by rounding errors (a clip's length off by the last bit); shift it instead.
        if (kept === beatmap && this.rates.from === this.rates.to) {
          return t + (to.start - from.start) + (from.in - to.in) / this.rates.to;
        }
        return to.start + (kept - to.in) / this.rates.to;
      }
      shift = to.end - from.end;
    }
    return t + shift;
  }

  /**
   * Where a clip that will read from `from` starts, to show what the clip of the map beside it that
   * it was in step with shows; null when it was in step with none.
   */
  startInStep(
    clip: Readonly<{ start: number; end: number; inPoint: number }>,
    from: number,
  ): number | null {
    const rate = this.rates.from;
    const origin = originOf(clip.start, clip.inPoint, rate);
    const same = this.refits.filter((refit) =>
      near(originOf(refit.from.start, refit.from.in, rate), origin),
    );
    const beside =
      same.find(({ from: old }) => from >= old.in - TIME_EPSILON && from < old.out) ??
      same.find(({ from: old }) => old.start < clip.end && old.end > clip.start);
    if (beside === undefined) return null;
    const start = beside.to.start + (from - beside.to.in) / this.rates.to;
    return start >= 0 ? start : null;
  }

  readIn(start: number, end: number): { at: number; mapped: number; shift: number } | null {
    for (const { from, to } of this.refits) {
      if (from.end <= start + TIME_EPSILON || from.start >= end - TIME_EPSILON) continue;
      const at = Math.max(start, from.start);
      if (Math.abs(at - from.start) <= TIME_EPSILON) {
        return { at, mapped: this.map(at), shift: to.in - from.in };
      }
      const beatmap = from.in + (at - from.start) * this.rates.from;
      const kept = Math.min(to.out, Math.max(to.in, beatmap));
      return { at, mapped: this.map(at), shift: kept - beatmap };
    }
    return null;
  }
}

/** The map of what reads no play: that of the play that ends last, and after every play the last end. */
class SharedMap implements VideoTimeMap {
  private readonly longest: TimeMap;
  private readonly end: { from: number; to: number } | null = null;

  constructor(maps: readonly TimeMap[]) {
    let longest = maps[0]!;
    for (const map of maps) {
      if (map.end === null) continue;
      if (longest.end === null || map.end.from > longest.end.from + TIME_EPSILON) longest = map;
      this.end = {
        from: Math.max(map.end.from, this.end?.from ?? map.end.from),
        to: Math.max(map.end.to, this.end?.to ?? map.end.to),
      };
    }
    this.longest = longest;
  }

  map(t: number): number {
    if (this.end === null || t < this.end.from - TIME_EPSILON) return this.longest.map(t);
    return t + this.end.to - this.end.from;
  }

  readIn(start: number, end: number): ReturnType<VideoTimeMap['readIn']> {
    return this.longest.readIn(start, end);
  }
}

/** A reading clip's range in the new extent; `fits` false when too little of it is left. */
function refitRange(
  range: Readonly<{ in: number; out: number }>,
  was: Readonly<ReplayRange>,
  now: Readonly<ReplayRange>,
  minimum: number,
) {
  const hold = (value: number): number => Math.min(now.end, Math.max(now.start, value));
  // An edge on an end of the old extent goes to the same end of the new one.
  const edge = (value: number, from: number, to: number): number =>
    Math.abs(value - from) <= TIME_EPSILON ? to : hold(value);
  const first = edge(range.in, was.start, now.start);
  // An end past the old extent's (a clip held at the last state) keeps what it ran over, in beatmap ms.
  const last =
    range.out > was.end + TIME_EPSILON
      ? now.end + (range.out - was.end)
      : edge(range.out, was.end, now.end);
  if (last - first >= minimum) return { in: first, out: last, fits: true };
  const start = Math.min(Math.max(now.start, range.in), now.end - minimum);
  return { in: start, out: start + minimum, fits: false };
}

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
  const play = playOf(card);
  const from = playMomentAt(timeline, start, play);
  const to = playMomentAt(timeline, card.start, play);
  if (from === null || to === null) return;
  const { inPoint } = card.replay;
  const { end } = extentOf(timeline, play);
  card.replay.inPoint = Math.max(inPoint, Math.min(end, inPoint + (to - from)));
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
  if (timeline.others === undefined) return refit(timeline, now, rate, 'together');
  // A map for each play leaves the others where they are. A new rate goes through one map first:
  // clips that overlap one of those that set it keep showing the moment it does.
  if (timeline.clockRate === rate) return refitPlays(timeline, now);
  const retimed = refit(timeline, timeline, rate, 'together');
  return { ...refitPlays(retimed.timeline, now), map: retimed.map };
}

/** Fits each play to its extent of `now`, once what all starts move by is done for all at once. */
function refitPlays(timeline: Readonly<EditTimeline>, now: PlayExtents): PlayFit {
  const rate = timeline.clockRate;
  const common = commonStart(timeline, now);
  const from = common === null ? timeline : refit(timeline, common, rate, 'inStep').timeline;
  return refit(from, now, rate, 'apart');
}

/**
 * The extents of `timeline` with every start moved by what the starts have in common on the way to
 * `now`; null when that is nothing, or the plays show no moment at the same time.
 */
function commonStart(timeline: Readonly<EditTimeline>, now: PlayExtents): PlayExtents | null {
  const moves = playsOf(timeline).map(
    (play) => extentOf(now, play).start - extentOf(timeline, play).start,
  );
  const later = Math.max(0, Math.min(...moves));
  const by = later > 0 ? later : Math.min(0, Math.max(...moves));
  const moved = ({ start, end }: Readonly<ReplayRange>) => ({ start: start + by, end });
  const extents = {
    playExtent: moved(timeline.playExtent),
    others: timeline.others!.map((other) => ({ ...other, playExtent: moved(other.playExtent) })),
  };
  const fits = playsOf(timeline).every((play) => {
    const { start, end } = extentOf(extents, play);
    return end - start >= MIN_SEGMENT_MS;
  });
  return by !== 0 && fits && playsAreInStep(timeline) ? extents : null;
}

/** Whether each other play has a clip that shows the same moment at the same time as one of the first. */
function playsAreInStep(timeline: Readonly<EditTimeline>): boolean {
  const origins = new Map<PlayNumber, number[]>(playsOf(timeline).map((play) => [play, []]));
  for (const track of [...timeline.video, ...timeline.audio]) {
    for (const clip of track.clips as (VideoClip | AudioClip)[]) {
      const reader = readerOf(clip);
      if (reader === null) continue;
      const range = rangeOf(reader, timeline.clockRate);
      origins.get(playOf(clip))!.push(originOf(clip.start, range.in, timeline.clockRate));
    }
  }
  const [first, ...others] = [...origins.values()];
  return others.every((other) => other.some((one) => first!.some((origin) => near(one, origin))));
}

/** The beatmap time that is at video time 0 for a clip that reads from `inPoint` at `start`. */
const originOf = (start: number, inPoint: number, rate: number): number => inPoint - start * rate;

const near = (a: number, b: number): boolean => Math.abs(a - b) <= TIME_EPSILON;

function rangeNow(facts: PlaysFacts, play: PlayNumber, rate: number): ReplayRange {
  const own = factsOf(facts, play).play;
  if (own.clockRate !== rate) throw new RangeError('The plays must have one clock rate');
  const range = { start: own.start, end: playEnd(own) };
  if (!(range.end - range.start >= MIN_SEGMENT_MS)) {
    throw new RangeError(`The play must last at least ${MIN_SEGMENT_MS} ms`);
  }
  return range;
}

function refit(
  before: Readonly<EditTimeline>,
  now: PlayExtents,
  rate: number,
  plays: 'together' | 'inStep' | 'apart',
): PlayFit {
  const rates = { from: before.clockRate, to: rate };
  const after = copyData(before) as EditTimeline;
  after.clockRate = rate;
  after.playExtent = { ...now.playExtent };
  for (const other of after.others ?? []) {
    other.playExtent = { ...extentOf(now, other.play) };
  }

  // The new range of every clip that reads the replay.
  const ranges = new Map<string, ReturnType<typeof refitRange>>();
  const oldRanges = new Map<string, { in: number; out: number }>();
  const tracks: (VideoTrack | AudioTrack)[] = [...after.video, ...after.audio];
  for (const track of tracks) {
    for (const clip of track.clips as (VideoClip | AudioClip)[]) {
      const reader = readerOf(clip);
      if (reader === null) continue;
      const old = rangeOf(reader, rates.from);
      oldRanges.set(clip.id, old);
      // A playfield and its sound last at least `MIN_SEGMENT_MS` of the replay; an element at least a clip.
      const minimum = reader.kind === 'element' ? MIN_CLIP_MS * rate : MIN_SEGMENT_MS;
      const play = playOf(clip);
      // A sound that runs on past its own play ends with the song.
      const own = extentOf(before, play).end;
      const runsOn = reader.kind === 'gameplayAudio' && old.out > own + TIME_EPSILON;
      const extent = runsOn ? soundExtentOf : extentOf;
      ranges.set(clip.id, refitRange(old, extent(before, play), extent(now, play), minimum));
    }
  }

  // The map: the reading clips that do not overlap one another (in the old video time), each
  // with its new length. The playfield clips come first, then the element clips that read the
  // replay, then the sound; within each, the lower track first. So a short, broken-up clip of an
  // element (a skip button) on a track under the playfield does not take the map from it.
  const rank = (clip: VideoClip | AudioClip): number =>
    clip.kind === 'playfield' ? 0 : clip.kind === 'element' ? 1 : 2;
  const candidates: { clip: VideoClip | AudioClip; order: number }[] = [];
  for (const track of tracks) {
    for (const clip of track.clips as (VideoClip | AudioClip)[]) {
      if (oldRanges.has(clip.id)) candidates.push({ clip, order: candidates.length });
    }
  }
  // Between plays in step, a clip whose range changes says how the time of both moves.
  const unchanged = ({ id }: { id: string }): number => {
    const [old, range] = [oldRanges.get(id)!, ranges.get(id)!];
    return plays === 'inStep' && near(old.in, range.in) && near(old.out, range.out) ? 1 : 0;
  };
  candidates.sort(
    (a, b) =>
      unchanged(a.clip) - unchanged(b.clip) || rank(a.clip) - rank(b.clip) || a.order - b.order,
  );
  const mapOf = (readers: readonly { clip: VideoClip | AudioClip }[]): TimeMap => {
    const accepted: Refit[] = [];
    for (const { clip } of readers) {
      const old = oldRanges.get(clip.id)!;
      const range = ranges.get(clip.id)!;
      const start = clip.start;
      const end = clipEnd(clip, rates.from);
      if (
        accepted.some(
          (other) => start < other.from.end - TIME_EPSILON && end > other.from.start + TIME_EPSILON,
        )
      ) {
        continue;
      }
      accepted.push({
        from: { start, end, in: old.in, out: old.out },
        to: { start, end: start, in: range.in, out: range.out },
      });
    }
    accepted.sort((a, b) => a.from.start - b.from.start);
    let shift = 0;
    for (const refitted of accepted) {
      refitted.to.start = refitted.from.start + shift;
      refitted.to.end = refitted.to.start + (refitted.to.out - refitted.to.in) / rate;
      shift = refitted.to.end - refitted.from.end;
    }
    return new TimeMap(accepted, rates);
  };
  const maps = new Map<PlayNumber, TimeMap>();
  if (plays === 'apart') {
    for (const play of playsOf(before)) {
      maps.set(play, mapOf(candidates.filter(({ clip }) => playOf(clip) === play)));
    }
  }
  const all = plays === 'apart' ? null : mapOf(candidates);
  const map: VideoTimeMap = all ?? new SharedMap([...maps.values()]);
  const mapFor = (clip: Readonly<VideoClip | AudioClip>): VideoTimeMap =>
    (readsAPlay(clip) ? maps.get(playOf(clip)) : undefined) ?? map;

  for (const [list, olds] of [
    [after.video, before.video],
    [after.audio, before.audio],
  ] as const) {
    list.forEach((track, index) => {
      track.clips.forEach((clip: VideoClip | AudioClip, n: number) => {
        const old = olds[index]!.clips[n]! as VideoClip | AudioClip;
        const range = ranges.get(clip.id);
        fitClip(clip, old, range, mapFor(clip), rates);
        if (plays === 'inStep' && range?.fits === true) {
          const { in: inPoint } = oldRanges.get(clip.id)!;
          const end = clipEnd(old, rates.from);
          clip.start = all!.startInStep({ start: old.start, end, inPoint }, range.in) ?? clip.start;
        }
        if (clip.kind === 'scene' && clip.replay !== undefined) {
          const play = playOf(clip);
          clip.replay.inPoint = refitCardStart(
            clip.replay.inPoint,
            extentOf(before, play),
            extentOf(now, play),
          );
        }
      });
    });
  }

  const cards = after.video
    .flatMap((track) => track.clips)
    .filter((clip) => clip.kind === 'scene' && clip.replay !== undefined) as ReplayCard[];
  const starts = new Map(cards.map((card) => [card, card.start]));
  for (const track of tracks) settleTrack(track.clips as (VideoClip | AudioClip)[], rate);
  for (const [card, start] of starts) movePushedCard(after, card, start);
  if (rates.from !== rates.to) retimeContents(before, after, map, rates);
  settleTimelineRounding(after);
  settleTimelineTransitions(after);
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
  rates: { from: number; to: number },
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
  range: ReturnType<typeof refitRange> | undefined,
  map: VideoTimeMap,
  rates: { from: number; to: number },
): void {
  const start = map.map(old.start);
  const end = map.map(clipEnd(old, rates.from));
  clip.start = start;
  if (range !== undefined) {
    if (clip.kind === 'playfield' || (clip.kind === 'gameplayAudio' && clip.part === 'play')) {
      clip.inPoint = range.in;
      clip.outPoint = range.out;
    } else if (clip.kind === 'element' && clip.replay !== null) {
      const was = old as ElementClip & { replay: { inPoint: number } };
      // A range at the same rate that did not change (an edge on the extent's end may differ from
      // the clip's own by the last bit) keeps its length: the way over beatmap ms and back is not exact.
      const kept =
        rates.from === rates.to &&
        Math.abs(range.in - was.replay.inPoint) <= TIME_EPSILON &&
        Math.abs(range.out - (was.replay.inPoint + was.duration * rates.from)) <= TIME_EPSILON;
      clip.replay.inPoint = range.in;
      if (!kept) clip.duration = (range.out - range.in) / rates.to;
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
