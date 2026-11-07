// Builders of the audio schedule tests: gameplay clips joined one after another, each with its paired sound.
import { audioSchedule } from '../src/edit/audio-schedule.ts';
import type { AudioSchedule, AudioScheduleOptions, Level } from '../src/edit/audio-schedule.ts';
import type {
  AudioGroup,
  GameplayAudioClip,
  AudioTrack,
  EditTimeline,
  Link,
  Transition,
  VideoTrack,
} from '../src/edit/edit-timeline.ts';
import { gainAt } from '../src/edit/gain-curve.ts';
import type { PlayFacts } from '../src/edit/play-facts.ts';
import { audioTrack, facts, gameplay, playAudio, timeline, videoTrack } from './edit-fixtures.ts';

export const FRAME = 1000 / 60;

/** A play from 0 to 100 s at rate 1, so that borrowed sound is available at both ends. */
export const WIDE = facts({ start: 0, end: 100_000 });

export function options(extra: Partial<AudioScheduleOptions> = {}): AudioScheduleOptions {
  return {
    preview: false,
    solo: new Set(),
    range: null,
    offline: new Set(),
    elements: new Map(),
    frameMs: FRAME,
    ...extra,
  };
}

export function schedule(
  value: EditTimeline,
  extra: Partial<AudioScheduleOptions> = {},
  play: PlayFacts = WIDE,
): AudioSchedule {
  return audioSchedule(value, play, options(extra));
}

/** The gain of a level at video time `t`. */
export function levelAt(level: Level, t: number): number {
  return level.curves.reduce((gain, curve) => gain * gainAt(curve, t), level.constant);
}

export function link(video: string, audio: string, sync = 0): Link {
  return { id: `link-${video}`, video, audio, sync, fadesLinked: true };
}

/**
 * Gameplay clips `c0`, `c1`… touching on the track `v` (ranges `[inPoint, outPoint]`, with
 * `joins[i]` into clip i + 1) and the sound `s0`, `s1`… of each on the track `a`, linked.
 */
export function playTimeline(
  ranges: [number, number][],
  joins: Transition[] = [],
  clockRate = 1,
  extra: Partial<EditTimeline> = {},
  audioExtra: Partial<AudioTrack> = {},
): EditTimeline {
  let at = 0;
  const pictures = [];
  const sounds = [];
  const links = [];
  for (const [index, [inPoint, outPoint]] of ranges.entries()) {
    pictures.push(
      gameplay(`c${index}`, at, inPoint, outPoint, {
        transitionIn: index === 0 ? null : (joins[index - 1] ?? { kind: 'cut' }),
      }),
    );
    sounds.push(playAudio(`s${index}`, at, inPoint, outPoint));
    links.push(link(`c${index}`, `s${index}`));
    at += (outPoint - inPoint) / clockRate;
  }
  const video: VideoTrack[] = [videoTrack('v', pictures)];
  const audio: AudioTrack[] = [audioTrack('a', sounds, audioExtra)];
  return timeline({ clockRate, video, audio, links, ...extra });
}

export function audioGroup(id: string, extra: Partial<AudioGroup> = {}): AudioGroup {
  return {
    id,
    kind: 'audio',
    name: 'Group',
    collapsed: false,
    locked: false,
    muted: false,
    adjust: { volumeDb: { value: 0, keys: [] } },
    ...extra,
  };
}

export function key(id: string, at: number, value: number) {
  return { id, at, value, curve: [0, 0, 1, 1] as [number, number, number, number] };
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
    part: 'fail',
    duration,
  };
}
