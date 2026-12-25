// Builders of the audio schedule tests: playfield clips joined one after another, each with its paired sound.
import { audioSchedule } from '../src/edit/audio-schedule.ts';
import type { AudioSchedule, AudioScheduleOptions, Level } from '../src/edit/audio-schedule.ts';
import type {
  GameplayAudioClip,
  AudioTrack,
  EditTimeline,
  Link,
  VideoTrack,
} from '../src/edit/edit-timeline.ts';
import { gainAt } from '../src/edit/gain-curve.ts';
import { onePlay } from '../src/edit/plays.ts';
import type { PlayFacts } from '../src/edit/play-facts.ts';
import { audioTrack, facts, gameplay, playAudio, timeline, videoTrack } from './edit-fixtures.ts';

const FRAME = 1000 / 60;

/** A play from 0 to 100 s at rate 1, so that borrowed sound is available at both ends. */
const WIDE = facts({ start: 0, end: 100_000 });

function options(extra: Partial<AudioScheduleOptions> = {}): AudioScheduleOptions {
  return {
    preview: false,
    solo: new Set(),
    range: null,
    offline: new Set(),
    frameMs: FRAME,
    ...extra,
  };
}

export function schedule(
  value: EditTimeline,
  extra: Partial<AudioScheduleOptions> = {},
  play: PlayFacts = WIDE,
): AudioSchedule {
  return audioSchedule(value, onePlay(play), options(extra));
}

/** The gain of a level at video time `t`. */
export function levelAt(level: Level, t: number): number {
  return level.curves.reduce((gain, curve) => gain * gainAt(curve, t), level.constant);
}

export function link(video: string, audio: string): Link {
  return { id: `link-${video}`, clips: [video, audio].sort(), fadesLinked: true };
}

/**
 * Playfield clips `c0`, `c1`… touching on the track `v` (ranges `[inPoint, outPoint]`) and the
 * sound `s0`, `s1`… of each, touching on the track `a`, linked.
 */
export function playTimeline(
  ranges: [number, number][],
  clockRate = 1,
  extra: Partial<EditTimeline> = {},
  audioExtra: Partial<AudioTrack> = {},
): EditTimeline {
  let at = 0;
  const pictures = [];
  const sounds = [];
  const links = [];
  for (const [index, [inPoint, outPoint]] of ranges.entries()) {
    pictures.push(gameplay(`c${index}`, at, inPoint, outPoint));
    sounds.push(playAudio(`s${index}`, at, inPoint, outPoint));
    links.push(link(`c${index}`, `s${index}`));
    at += (outPoint - inPoint) / clockRate;
  }
  const video: VideoTrack[] = [videoTrack('v', pictures)];
  const audio: AudioTrack[] = [audioTrack('a', sounds, audioExtra)];
  return timeline({ clockRate, video, audio, links, ...extra });
}

export type FailAudioClip = Extract<GameplayAudioClip, { part: 'fail' }>;

/** The sound of a failure effect (the sound of the play after the fail). */
export function failAudio(id: string, start: number, duration: number): FailAudioClip {
  return {
    id,
    kind: 'gameplayAudio',
    start,
    disabled: false,
    name: null,
    gainDb: 0,
    fadeInMs: 0,
    fadeOutMs: 0,
    volume: [],
    stems: { musicDb: 0, hitsoundsDb: 0, effectsDb: 0 },
    ignoreBeatmapHitsounds: false,
    part: 'fail',
    duration,
  };
}
