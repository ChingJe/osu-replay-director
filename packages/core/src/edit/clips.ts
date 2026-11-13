/**
 * Small readers of an edit time line shared by its checks, its pure functions and the edit
 * operations: a clip's length and end, and where a clip is.
 */

import type {
  AudioClip,
  AudioTrack,
  EditTimeline,
  VideoClip,
  VideoTrack,
} from './edit-timeline.ts';
import { ELEMENT_TYPE_INFO, ELEMENT_TYPES } from '../styles/element-types.ts';
import type { ElementType } from '../styles/element-types.ts';

/**
 * Two times closer than this (ms) are the same instant: clips touch, an edge is
 * aligned. Edits keep times on the project's frame grid, so real differences are far larger.
 */
export const TIME_EPSILON = 1e-6;

/** Element types that draw from a file, so `media.inPoint` says where in it a clip starts. */
export const MEDIA_ELEMENT_TYPES: readonly ElementType[] = ['image', 'video', 'logo'];

/**
 * Element types that read the replay (`ElementClip.replay`): the game's HUD, the application's
 * information widgets and text, whose tokens read the play's state. Pictures, videos and logos
 * read nothing of it.
 */
export const REPLAY_ELEMENT_TYPES: readonly ElementType[] = ELEMENT_TYPES.filter(
  (type) =>
    type === 'text' ||
    ELEMENT_TYPE_INFO[type].group === 'hud' ||
    ELEMENT_TYPE_INFO[type].group === 'info',
);

/** A clip's length, video ms. */
export function clipDuration(clip: Readonly<VideoClip | AudioClip>, clockRate: number): number {
  switch (clip.kind) {
    case 'playfield':
      return (clip.outPoint - clip.inPoint) / clockRate;
    case 'gameplayAudio':
      return clip.part === 'play' ? (clip.outPoint - clip.inPoint) / clockRate : clip.duration;
    default:
      return clip.duration;
  }
}

/**
 * Keeps a clip's fades inside its length, in place: each at most the length, and together at
 * most the length (a shorter clip cannot hold the longer fades; the fade out gives way). The sum
 * is never above the length even by rounding: `length - fadeIn` can round up, so the fade out is
 * brought down until `fadeIn + fadeOut` is within the length as the check adds them.
 */
export function fitFades(fades: { fadeInMs: number; fadeOutMs: number }, length: number): void {
  fades.fadeInMs = Math.min(fades.fadeInMs, length);
  fades.fadeOutMs = Math.min(fades.fadeOutMs, length - fades.fadeInMs);
  const step = Math.max(Number.EPSILON * length, Number.MIN_VALUE);
  while (fades.fadeInMs + fades.fadeOutMs > length && fades.fadeOutMs > 0) {
    fades.fadeOutMs = Math.max(0, fades.fadeOutMs - step);
  }
}

/** Where a clip ends, video ms. */
export function clipEnd(clip: Readonly<VideoClip | AudioClip>, clockRate: number): number {
  return clip.start + clipDuration(clip, clockRate);
}

/** Where a clip is: its track and the track's index in `video` or `audio`. */
export type ClipPlace =
  | { kind: 'video'; clip: VideoClip; track: VideoTrack; trackIndex: number }
  | { kind: 'audio'; clip: AudioClip; track: AudioTrack; trackIndex: number };

/** Every clip of the time line by id (the first, if a malformed time line repeats an id). */
export function clipPlaces(timeline: Readonly<EditTimeline>): Map<string, ClipPlace> {
  const places = new Map<string, ClipPlace>();
  timeline.video.forEach((track, trackIndex) => {
    for (const clip of track.clips) {
      if (!places.has(clip.id)) places.set(clip.id, { kind: 'video', clip, track, trackIndex });
    }
  });
  timeline.audio.forEach((track, trackIndex) => {
    for (const clip of track.clips) {
      if (!places.has(clip.id)) places.set(clip.id, { kind: 'audio', clip, track, trackIndex });
    }
  });
  return places;
}

/**
 * The time line's length, video ms: the end of the last enabled clip on an enabled track (a video track
 * that is not disabled, nor in a disabled group; audio tracks cannot be disabled), video and audio alike. A muted audio track still
 * counts; a disabled clip or track is empty time.
 */
export function timelineEnd(timeline: Readonly<EditTimeline>): number {
  const off = new Set(
    timeline.groups
      .filter((group) => group.kind === 'video' && group.disabled)
      .map((group) => group.id),
  );
  let end = 0;
  for (const track of [...timeline.video, ...timeline.audio]) {
    if (track.kind === 'video' && track.disabled) continue;
    if (track.group !== null && off.has(track.group)) continue;
    for (const clip of track.clips) {
      if (!clip.disabled) end = Math.max(end, clipEnd(clip, timeline.clockRate));
    }
  }
  return end;
}
