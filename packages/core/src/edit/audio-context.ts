/**
 * What the pieces of the audio schedule share: the context one schedule is made in, which tracks
 * are mixed, and the level of a clip. See `audio-schedule.ts`.
 */

import { constantLevel, dbGain, levelOf, masterGain, volumeLineGain } from './audio-levels.ts';
import type { AudioScheduleOptions } from './audio-schedule.ts';
import { TIME_EPSILON } from './clips.ts';
import type { clipPlaces } from './clips.ts';
import type { AudioClip, AudioTrack, EditTimeline, GameplayAudioClip } from './edit-timeline.ts';
import type { GainCurve } from './gain-curve.ts';
import { rampDown, rampUp } from './gain-curve.ts';
import { playOf } from './plays.ts';
import type { PlayNumber, PlaysFacts } from './plays.ts';

export type PlayAudio = Extract<GameplayAudioClip, { part: 'play' }>;
export type FailAudio = Extract<GameplayAudioClip, { part: 'fail' }>;

/** What the entries of one schedule are made from. */
export interface Context {
  timeline: Readonly<EditTimeline>;
  facts: PlaysFacts;
  options: Readonly<AudioScheduleOptions>;
  places: ReturnType<typeof clipPlaces>;
  /** Whether the preview's solo is on (some soloed track exists). */
  soloOn: boolean;
  /** The mixed failure sounds of an effect: where the gameplay sound that ends there joins them. */
  failJoins: FailJoin[];
  /** The mixed songs that start with no fade in, to carry on a gameplay sound: where, and from where in the beatmap. */
  songStarts: { at: number; from: number }[];
}

/** A failure sound that the gameplay sound before it flows into. */
export interface FailJoin {
  play: PlayNumber;
  start: number;
  /** The length of the crossfade, ms. */
  edge: number;
}

/** Whether `track` is mixed: not muted and, with solo on, soloed. */
export function audible(ctx: Context, track: Readonly<AudioTrack>): boolean {
  if (track.muted) return false;
  return !ctx.soloOn || ctx.options.solo.has(track.id);
}

/** Where a clip's gains apply: its own span (for fades) and the span its sound covers. */
export interface Span {
  start: number;
  end: number;
  at: number;
  last: number;
}

/**
 * The level of a clip: its track's volume × its gain × its fades × its volume line
 * (`toVideo` maps the line's source time to video time) × the master volume (unless the master
 * normalises, see `masterGain`), and the `extra` curves.
 */
export function clipLevel(
  ctx: Context,
  track: Readonly<AudioTrack>,
  clip: Readonly<AudioClip>,
  span: Span,
  toVideo: (sourceTime: number) => number,
  extra: readonly GainCurve[],
) {
  const line = volumeLineGain(clip.volume, toVideo, span.at, span.last);
  const constant =
    dbGain(track.volumeDb) * dbGain(clip.gainDb) * line.constant * masterGain(ctx.timeline.master);
  return levelOf(constant, [
    rampUp(span.start, span.start + clip.fadeInMs),
    rampDown(span.end - clip.fadeOutMs, span.end),
    line.curve,
    ...extra,
  ]);
}

/** Whether a game sound clip of the first play sounds the song across video time `time`. */
export function songGoesOnAt(ctx: Context, time: number): boolean {
  const { audio, clockRate } = ctx.timeline;
  return audio.some(
    (track) =>
      audible(ctx, track) &&
      track.clips.some(
        (clip) =>
          clip.kind === 'gameplayAudio' &&
          clip.part === 'play' &&
          !clip.disabled &&
          playOf(clip) === 1 &&
          clip.start < time + TIME_EPSILON &&
          clip.start + (clip.outPoint - clip.inPoint) / clockRate > time + TIME_EPSILON,
      ),
  );
}

/** The levels of a game sound clip's song, hit sounds and skin sounds. */
export function stemsOf(clip: Readonly<PlayAudio | FailAudio>) {
  return {
    music: constantLevel(dbGain(clip.stems.musicDb)),
    hitsounds: constantLevel(dbGain(clip.stems.hitsoundsDb)),
    effects: constantLevel(dbGain(clip.stems.effectsDb)),
  };
}
