/**
 * The song of the audio schedule: a song clip, and the fades of the music of a card. See
 * `audio-schedule.ts`.
 */

import { clipLevel } from './audio-context.ts';
import type { Context } from './audio-context.ts';
import type { AudioSchedule } from './audio-schedule.ts';
import type { AudioTrack, SongClip } from './edit-timeline.ts';
import type { GainCurve } from './gain-curve.ts';
import { rampDown, rampUp } from './gain-curve.ts';
import { effectiveTransition } from './transition.ts';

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
    level: clipLevel(ctx, track, clip, span, toVideo, cardMusicCurves(ctx, clip)),
  });
}

/**
 * The fades of the music of a card, a song linked to a card that has a transition with a play
 * (or a failure effect): the music follows the card over the part of the window that lies on the
 * card, falling where the card fades out to the play, rising where it fades in from it. A fade
 * through black does so over its half of the window that shows the card. A join between two
 * cards leaves the music alone: the songs of consecutive cards go on one after another.
 */
function cardMusicCurves(ctx: Context, song: Readonly<SongClip>): GainCurve[] {
  const link = ctx.timeline.links.find((candidate) => candidate.audio === song.id);
  const place = link === undefined ? undefined : ctx.places.get(link.video);
  if (place?.kind !== 'video' || place.clip.kind !== 'scene') return [];
  const context = { facts: ctx.facts, frameMs: ctx.options.frameMs };
  const curves: GainCurve[] = [];
  const next = place.track.clips[place.track.clips.indexOf(place.clip) + 1];
  // The join into the card (it fades in) and the one out of it (it fades out).
  for (const [join, rising] of [
    [effectiveTransition(ctx.timeline, place.clip.id, context), true],
    [next === undefined ? null : effectiveTransition(ctx.timeline, next.id, context), false],
  ] as const) {
    if (join === null || join.join.kind !== 'card' || join.join.card === 'both') continue;
    if (join.duration <= 0 || join.kind === 'cut') continue;
    const half = join.duration / 2;
    if (rising) {
      curves.push(rampUp(join.kind === 'fade' ? join.end - half : join.cut, join.end));
    } else {
      curves.push(rampDown(join.start, join.kind === 'fade' ? join.start + half : join.cut));
    }
  }
  return curves;
}
