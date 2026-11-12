/**
 * The song of the audio schedule: a song clip. See `audio-schedule.ts`.
 */

import { clipLevel } from './audio-context.ts';
import type { Context } from './audio-context.ts';
import type { AudioSchedule } from './audio-schedule.ts';
import type { AudioTrack, SongClip } from './edit-timeline.ts';

export function addSong(
  ctx: Context,
  out: AudioSchedule,
  track: Readonly<AudioTrack>,
  clip: Readonly<SongClip>,
): void {
  const rate = ctx.timeline.clockRate;
  const end = clip.start + clip.duration;
  const scale = clip.speed === 'play' ? 1 / rate : 1;
  const span = { start: clip.start, end, at: clip.start, last: end };
  const toVideo = (time: number): number => clip.start + (time - clip.inPoint) * scale;
  out.songs.push({
    clipId: clip.id,
    track: track.id,
    at: clip.start,
    duration: clip.duration,
    from: clip.inPoint,
    speed: clip.speed,
    level: clipLevel(ctx, track, clip, span, toVideo, []),
  });
}
