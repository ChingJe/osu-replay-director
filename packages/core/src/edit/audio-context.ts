/**
 * What the pieces of the audio schedule share: the context one schedule is made in, which tracks
 * are mixed, and the level of a clip. See `audio-schedule.ts`.
 */

import {
  constantLevel,
  dbGain,
  groupVolumeGain,
  levelOf,
  masterGain,
  volumeLineGain,
} from './audio-levels.ts';
import type { SpanGain } from './audio-levels.ts';
import type { AudioScheduleOptions } from './audio-schedule.ts';
import type { clipPlaces } from './clips.ts';
import type {
  AudioClip,
  AudioGroup,
  AudioTrack,
  EditTimeline,
  GameplayAudioClip,
} from './edit-timeline.ts';
import type { GainCurve } from './gain-curve.ts';
import { rampDown, rampUp } from './gain-curve.ts';
import type { PlayFacts } from './play-facts.ts';

export type PlayAudio = Extract<GameplayAudioClip, { part: 'play' }>;
export type FailAudio = Extract<GameplayAudioClip, { part: 'fail' }>;

/** What the entries of one schedule are made from. */
export interface Context {
  timeline: Readonly<EditTimeline>;
  facts: Readonly<PlayFacts>;
  options: Readonly<AudioScheduleOptions>;
  places: ReturnType<typeof clipPlaces>;
  groups: Map<string, AudioGroup>;
  /** Whether the preview's solo is on (some soloed track exists). */
  soloOn: boolean;
  silent: Map<string, { at: number; duration: number }[]>;
  /** The mixed failure sounds of a known style: where the gameplay sound that ends there joins them. */
  failJoins: FailJoin[];
  /** Where the mixed gameplay sounds end (video ms): a failure sound that starts there follows one. */
  playEnds: number[];
}

/** A failure sound that the gameplay sound before it flows into. */
export interface FailJoin {
  start: number;
  style: 'classic' | 'freeze';
  /** The length of the classic effect's crossfade, ms (unused by a freeze). */
  edge: number;
}

/** Whether `track` is mixed: not muted (itself or by its group) and, with solo on, soloed. */
export function audible(ctx: Context, track: Readonly<AudioTrack>): boolean {
  if (track.muted) return false;
  if (track.group !== null && ctx.groups.get(track.group)?.muted === true) return false;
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
 * The level of a clip: its track's volume × its group's × its gain × its fades × its volume line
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
  const group = track.group === null ? undefined : ctx.groups.get(track.group);
  const ofGroup: SpanGain =
    group === undefined ? { constant: 1, curve: [] } : groupVolumeGain(group, span.at, span.last);
  const line = volumeLineGain(clip.volume, toVideo, span.at, span.last);
  const constant =
    dbGain(track.volumeDb) *
    dbGain(clip.gainDb) *
    ofGroup.constant *
    line.constant *
    masterGain(ctx.timeline.master);
  return levelOf(constant, [
    ofGroup.curve,
    rampUp(span.start, span.start + clip.fadeInMs),
    rampDown(span.end - clip.fadeOutMs, span.end),
    line.curve,
    ...extra,
  ]);
}

export function stemsOf(clip: Readonly<GameplayAudioClip>) {
  return {
    music: constantLevel(dbGain(clip.stems.musicDb)),
    hitsounds: constantLevel(dbGain(clip.stems.hitsoundsDb)),
    effects: constantLevel(dbGain(clip.stems.effectsDb)),
  };
}
