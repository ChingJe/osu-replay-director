/**
 * The media sound of the audio schedule: a sound clip from a file or a video element. See
 * `audio-schedule.ts`.
 */

import { clipLevel } from './audio-context.ts';
import type { Context } from './audio-context.ts';
import type { AudioSchedule } from './audio-schedule.ts';
import type { AudioTrack, MediaAudioClip } from './edit-timeline.ts';

export function addMedia(
  ctx: Context,
  out: AudioSchedule,
  track: Readonly<AudioTrack>,
  clip: Readonly<MediaAudioClip>,
): void {
  const { options } = ctx;
  let asset = null;
  if (clip.source.kind === 'asset') asset = clip.source.asset;
  else {
    const element = options.elements.get(clip.source.elementId);
    if (element?.type === 'video') asset = element.asset;
  }
  if (asset === null || options.offline.has(asset.sha256)) return;
  const end = clip.start + clip.duration;
  const span = { start: clip.start, end, at: clip.start, last: end };
  const toVideo = (time: number): number => clip.start + (time - clip.inPoint) / clip.speed;
  out.media.push({
    clipId: clip.id,
    track: track.id,
    asset,
    at: clip.start,
    duration: clip.duration,
    inPoint: clip.inPoint,
    streams: clip.streams === undefined ? [clip.stream] : [...clip.streams],
    loop: clip.loop,
    speed: clip.speed,
    keepPitch: clip.keepPitch,
    level: clipLevel(ctx, track, clip, span, toVideo, []),
  });
}
