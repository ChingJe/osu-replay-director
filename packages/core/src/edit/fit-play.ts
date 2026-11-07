/**
 * Fitting a time line to changed play facts (`fitTimelineToPlay`): the clock rate (Auto's mods
 * changed) or the play's extent (skipping the intro switched on, a different fail) is no longer
 * the one the time line was cut for.
 */

import { copyData } from '../field-checks.ts';
import { clipDuration, clipEnd, clipPlaces, fitFades, TIME_EPSILON } from './clips.ts';
import type { AudioClip, EditTimeline, GameplayClip, VideoClip } from './edit-timeline.ts';
import { joinKind, startingTransition } from './join-kind.ts';
import { CLOCK_RATE_LIMITS, MIN_CLIP_MS } from './limits.ts';
import { isNaturalPair, pairOffset } from './links.ts';
import { MIN_SEGMENT_MS, playEnd } from './play-facts.ts';
import type { PlayFacts } from './play-facts.ts';

/** A gameplay clip before and after fitting: video times and beatmap ranges. */
interface Refit {
  from: { start: number; end: number; inPoint: number; outPoint: number };
  to: { start: number; end: number; inPoint: number; outPoint: number };
}

/** How video times of one track move: its gameplay clips' refits, in order. */
class TrackMap {
  private readonly refits: readonly Refit[];
  private readonly rates: { from: number; to: number };

  constructor(refits: readonly Refit[], rates: { from: number; to: number }) {
    this.refits = refits;
    this.rates = rates;
  }

  /** Where video time `t` of the track goes. */
  map(t: number): number {
    let shift = 0;
    for (const { from, to } of this.refits) {
      if (t < from.start - TIME_EPSILON) break;
      if (Math.abs(t - from.start) <= TIME_EPSILON) return to.start;
      if (Math.abs(t - from.end) <= TIME_EPSILON) return to.end;
      if (t < from.end) {
        // The same beatmap time, within what is left of the clip.
        const beatmap = from.inPoint + (t - from.start) * this.rates.from;
        const kept = Math.min(to.outPoint, Math.max(to.inPoint, beatmap));
        return to.start + (kept - to.inPoint) / this.rates.to;
      }
      shift = to.end - from.end;
    }
    return t + shift;
  }
}

/** A gameplay clip's beatmap range in the new extent; `fits` false when too little of it is left. */
function refitRange(clip: Readonly<GameplayClip>, facts: Readonly<PlayFacts>) {
  const first = facts.play.start;
  const last = playEnd(facts.play);
  const clamp = (value: number): number => Math.min(last, Math.max(first, value));
  const inPoint = clip.followsPlay.start ? first : clamp(clip.inPoint);
  const outPoint = clip.followsPlay.end ? last : clamp(clip.outPoint);
  if (outPoint - inPoint >= MIN_SEGMENT_MS) return { inPoint, outPoint, fits: true };
  const start = Math.min(Math.max(first, clip.inPoint), last - MIN_SEGMENT_MS);
  return { inPoint: start, outPoint: start + MIN_SEGMENT_MS, fits: false };
}

/**
 * `timeline` fitted to `facts`; `timeline` itself is not changed.
 *
 * - Each gameplay clip's beatmap range: an edge that follows the play moves to the play's start
 *   or end (its end or fail); any other edge is kept, within the play. A clip left shorter than
 *   `MIN_SEGMENT_MS` keeps that length at the nearest place inside the play and is disabled (with
 *   its gameplay audio). Disabling is one-way: when a later fit gives the clip room again it stays
 *   disabled, and the user enables it. The user may have disabled or re-enabled it by hand since,
 *   and the fit cannot tell a clip it disabled from one the user did.
 * - The clock rate becomes the facts', so gameplay clips last their range over the new rate. On
 *   a track with gameplay clips, every later clip moves by how much the gameplay clips before it
 *   grew or shrank (a ripple: touching clips stay touching, so the joins stay).
 * - An element clip following a track with gameplay clips is mapped through that track's times:
 *   an edge on a gameplay clip's edge stays on it, one inside a gameplay clip stays at the same
 *   beatmap time (clamped to what is left of the clip), one elsewhere moves with the ripple.
 *   Other clips keep their times, except linked audio, which moves with its picture (and keeps
 *   its picture's start and length when it had them; a gameplay audio clip of the play with its
 *   picture's range takes the new range).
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
  if (!(playEnd(facts.play) - facts.play.start >= MIN_SEGMENT_MS)) {
    throw new RangeError(`The play must last at least ${MIN_SEGMENT_MS} ms`);
  }
  const before = timeline;
  const after = copyData(timeline) as EditTimeline;
  after.clockRate = rate;
  const rates = { from: before.clockRate, to: rate };
  const maps = new Map<string, TrackMap>();
  const moved = new Map<string, { from: VideoClip; to: VideoClip }>();

  after.video.forEach((track, index) => {
    if (!track.clips.some((clip) => clip.kind === 'gameplay')) return;
    const refits: Refit[] = [];
    let shift = 0;
    track.clips.forEach((clip, n) => {
      const old = before.video[index]!.clips[n]!;
      clip.start = old.start + shift;
      if (clip.kind === 'gameplay' && old.kind === 'gameplay') {
        const range = refitRange(old, facts);
        clip.inPoint = range.inPoint;
        clip.outPoint = range.outPoint;
        if (!range.fits) clip.disabled = true;
        const to = { start: clip.start, end: clipEnd(clip, rate), ...range };
        const from = {
          start: old.start,
          end: clipEnd(old, rates.from),
          inPoint: old.inPoint,
          outPoint: old.outPoint,
        };
        refits.push({ from, to });
        shift = to.end - from.end;
      }
      moved.set(clip.id, { from: old, to: clip });
    });
    maps.set(track.id, new TrackMap(refits, rates));
  });

  after.video.forEach((track, index) => {
    if (maps.has(track.id)) return;
    track.clips.forEach((clip, n) => {
      const old = before.video[index]!.clips[n]!;
      if (clip.kind !== 'element' || clip.follows === null) return;
      const map = maps.get(clip.follows);
      if (map === undefined) return;
      clip.start = map.map(old.start);
      clip.duration = Math.max(MIN_CLIP_MS, map.map(clipEnd(old, rates.from)) - clip.start);
      moved.set(clip.id, { from: old, to: clip });
    });
  });

  moveLinkedAudio(before, after, moved, rates);
  for (const track of [...after.video, ...after.audio]) settleTrack(track.clips, rate);
  keepOffsets(before, after);
  // A clip whose length changed (a play re-rated or cut to another extent) holds shorter fades.
  for (const track of [...after.video, ...after.audio]) {
    for (const clip of track.clips) fitFades(clip, clipDuration(clip, rate));
  }
  return after;
}

/** Moves each audio clip linked to a moved picture with it. */
function moveLinkedAudio(
  before: Readonly<EditTimeline>,
  after: EditTimeline,
  moved: ReadonlyMap<string, { from: VideoClip; to: VideoClip }>,
  rates: { from: number; to: number },
): void {
  const audioOf = clipPlaces(after);
  const oldAudio = clipPlaces(before);
  for (const link of after.links) {
    const picture = moved.get(link.video);
    const place = audioOf.get(link.audio);
    const old = oldAudio.get(link.audio);
    if (picture === undefined || place?.kind !== 'audio' || old?.kind !== 'audio') continue;
    const sound = place.clip;
    const { from, to } = picture;
    if (sound.kind === 'gameplayAudio' && sound.part === 'play' && to.kind === 'gameplay') {
      const was = old.clip as Extract<AudioClip, { part: 'play' }>;
      const paired =
        from.kind === 'gameplay' &&
        Math.abs(was.start - from.start) <= TIME_EPSILON &&
        Math.abs(was.inPoint - from.inPoint) <= TIME_EPSILON &&
        Math.abs(was.outPoint - from.outPoint) <= TIME_EPSILON;
      if (paired) {
        Object.assign(sound, { start: to.start, inPoint: to.inPoint, outPoint: to.outPoint });
        if (to.disabled) sound.disabled = true;
        continue;
      }
    }
    sound.start = old.clip.start + (to.start - from.start);
    const aligned =
      Math.abs(old.clip.start - from.start) <= TIME_EPSILON &&
      Math.abs(clipDuration(old.clip, rates.from) - clipDuration(from, rates.from)) <= TIME_EPSILON;
    if (aligned && (sound.kind === 'song' || sound.kind === 'media')) {
      sound.duration = Math.max(MIN_CLIP_MS, clipDuration(to, rates.to));
    }
  }
}

/**
 * A track after its clips moved: none overlapping the one before it (a later one starts where
 * the earlier one ends), and a join exactly where two clips that make one touch (a new one starts
 * as `startingTransition` gives, a cut here, as the fit knows no defaults). The clips keep their kinds, so a join that stays keeps its transition as it fits.
 */
function settleTrack(clips: (VideoClip | AudioClip)[], rate: number): void {
  clips.sort((a, b) => a.start - b.start);
  let previous: VideoClip | AudioClip | null = null;
  for (const clip of clips) {
    if (previous !== null) {
      const end = clipEnd(previous, rate);
      if (clip.start < end - TIME_EPSILON) clip.start = end;
    }
    if (clip.kind === 'gameplay' || clip.kind === 'scene') {
      const touching =
        previous !== null && Math.abs(clipEnd(previous, rate) - clip.start) <= TIME_EPSILON;
      const join = touching ? joinKind(previous as VideoClip, clip) : null;
      if (join === null) clip.transitionIn = null;
      else if (clip.transitionIn === null) clip.transitionIn = startingTransition(join);
    }
    previous = clip;
  }
}

/** Sets each link's `sync` so that its offset is what it was (a natural pair's stays 0). */
function keepOffsets(before: Readonly<EditTimeline>, after: EditTimeline): void {
  const oldPlaces = clipPlaces(before);
  const newPlaces = clipPlaces(after);
  for (const link of after.links) {
    const oldVideo = oldPlaces.get(link.video);
    const oldAudio = oldPlaces.get(link.audio);
    const video = newPlaces.get(link.video);
    const audio = newPlaces.get(link.audio);
    if (oldVideo?.kind !== 'video' || oldAudio?.kind !== 'audio') continue;
    if (video?.kind !== 'video' || audio?.kind !== 'audio') continue;
    if (isNaturalPair(video.clip, audio.clip)) continue;
    const offset = pairOffset(oldVideo.clip, oldAudio.clip, link.sync, before.clockRate);
    link.sync = pairOffset(video.clip, audio.clip, 0, after.clockRate) - offset;
  }
}
