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
import type { ReplayRange } from './replay.ts';
import { clipDuration, clipEnd, fitFades, TIME_EPSILON } from './clips.ts';
import type {
  AudioClip,
  AudioTrack,
  EditTimeline,
  ElementClip,
  PlayfieldClip,
  VideoClip,
  VideoTrack,
} from './edit-timeline.ts';
import { CLOCK_RATE_LIMITS, MIN_CLIP_MS, SCENE_CLIP_LIMITS } from './limits.ts';
import { MIN_SEGMENT_MS, playEnd } from './play-facts.ts';
import { settleTimelineTransitions } from './settle-transitions.ts';
import type { PlayFacts } from './play-facts.ts';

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

/** How video times of the whole time line move: the refits that set it, in time order. */
class TimeMap {
  private readonly refits: readonly Refit[];
  private readonly rates: { from: number; to: number };

  constructor(refits: readonly Refit[], rates: { from: number; to: number }) {
    this.refits = refits;
    this.rates = rates;
  }

  /** Where video time `t` goes. */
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
 * - A clip that would now overlap the one before it on its track starts where that one ends.
 * - Links keep their offsets: a natural pair's sync stays 0; any other pair's `sync` is set
 *   again (a card and its song at the play's rate, say).
 *
 * Throws a `RangeError` for facts without a play of at least `MIN_SEGMENT_MS`.
 */
export function fitTimelineToPlay(
  timeline: Readonly<EditTimeline>,
  facts: Readonly<PlayFacts>,
): EditTimeline {
  const rate = facts.play.clockRate;
  if (!(rate >= CLOCK_RATE_LIMITS.min && rate <= CLOCK_RATE_LIMITS.max)) {
    throw new RangeError(
      `The clock rate must be from ${CLOCK_RATE_LIMITS.min} to ${CLOCK_RATE_LIMITS.max}`,
    );
  }
  const now: ReplayRange = { start: facts.play.start, end: playEnd(facts.play) };
  if (!(now.end - now.start >= MIN_SEGMENT_MS)) {
    throw new RangeError(`The play must last at least ${MIN_SEGMENT_MS} ms`);
  }
  const before = timeline;
  const was = before.playExtent;
  const rates = { from: before.clockRate, to: rate };
  const after = copyData(timeline) as EditTimeline;
  after.clockRate = rate;
  after.playExtent = { ...now };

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
      ranges.set(clip.id, refitRange(old, was, now, minimum));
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
  candidates.sort((a, b) => rank(a.clip) - rank(b.clip) || a.order - b.order);
  const accepted: Refit[] = [];
  for (const { clip } of candidates) {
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
  for (const refit of accepted) {
    refit.to.start = refit.from.start + shift;
    refit.to.end = refit.to.start + (refit.to.out - refit.to.in) / rate;
    shift = refit.to.end - refit.from.end;
  }
  const map = new TimeMap(accepted, rates);

  for (const [list, olds] of [
    [after.video, before.video],
    [after.audio, before.audio],
  ] as const) {
    list.forEach((track, index) => {
      track.clips.forEach((clip: VideoClip | AudioClip, n: number) => {
        const old = olds[index]!.clips[n]! as VideoClip | AudioClip;
        fitClip(clip, old, ranges.get(clip.id), map, rates);
      });
    });
  }

  for (const track of tracks) settleTrack(track.clips as (VideoClip | AudioClip)[], rate);
  settleTimelineTransitions(after);
  // A clip whose length changed (a play re-rated or cut to another extent) holds shorter fades.
  for (const track of tracks) {
    for (const clip of track.clips as (VideoClip | AudioClip)[]) {
      fitFades(clip, clipDuration(clip, rate));
    }
  }
  return after;
}

/** Moves `clip` (a copy of `old`) through `map`; a reading clip takes its new range. */
function fitClip(
  clip: VideoClip | AudioClip,
  old: Readonly<VideoClip | AudioClip>,
  range: ReturnType<typeof refitRange> | undefined,
  map: TimeMap,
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
