/**
 * The media sound of the audio schedule: a sound clip from a file or a video element, silent
 * where the picture it follows is gone. See `audio-schedule.ts`.
 */

import { clipLevel } from './audio-context.ts';
import type { Context } from './audio-context.ts';
import type { AudioSchedule } from './audio-schedule.ts';
import type { AudioTrack, MediaAudioClip } from './edit-timeline.ts';
import { trackJoins } from './transition.ts';

/** The windows of the track `trackId` where its picture is gone: its fast-forwards and time skips. */
function silentWindowsOf(ctx: Context, trackId: string): { at: number; duration: number }[] {
  const known = ctx.silent.get(trackId);
  if (known !== undefined) return known;
  const track = ctx.timeline.video.find((candidate) => candidate.id === trackId);
  const windows: { at: number; duration: number }[] = [];
  if (track !== undefined) {
    const joins = trackJoins(track, ctx.timeline.clockRate, ctx.options.frameMs);
    for (const join of joins.values()) {
      if (join.kind === 'fastForward' || join.kind === 'timeJump') {
        windows.push({ at: join.start, duration: join.duration });
      }
    }
  }
  windows.sort((a, b) => a.at - b.at);
  ctx.silent.set(trackId, windows);
  return windows;
}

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
  const link = ctx.timeline.links.find((candidate) => candidate.audio === clip.id);
  const partner = link === undefined ? undefined : ctx.places.get(link.video);
  const follows =
    partner?.kind === 'video' && partner.clip.kind === 'element' ? partner.clip.follows : null;
  // The windows that do not meet the clip are dropped when the schedule is cut to its span.
  const silentDuring = follows === null ? [] : silentWindowsOf(ctx, follows);
  const span = { start: clip.start, end, at: clip.start, last: end };
  const toVideo = (time: number): number => clip.start + (time - clip.inPoint);
  out.media.push({
    clipId: clip.id,
    track: track.id,
    asset,
    at: clip.start,
    duration: clip.duration,
    inPoint: clip.inPoint,
    loop: clip.loop,
    level: clipLevel(ctx, track, clip, span, toVideo, []),
    silentDuring: silentDuring.map((window) => ({ ...window })),
  });
}
