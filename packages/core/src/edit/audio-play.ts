/**
 * The gameplay sound of the audio schedule: how a play's sound meets the one next to it on its
 * track, and the entry of a play's sound. See `audio-schedule.ts`.
 */

import { failTailEdge, leadEdge, tailEdge } from './audio-edges.ts';
import type { Edge, Neighbour } from './audio-edges.ts';
import { clipLevel, stemsOf } from './audio-context.ts';
import type { Context, PlayAudio } from './audio-context.ts';
import type { AudioSchedule } from './audio-schedule.ts';
import { TIME_EPSILON } from './clips.ts';
import type { AudioTrack } from './edit-timeline.ts';
import { playEnd } from './play-facts.ts';

/** What touches each play sound on its track, by the id of the sound. */
export interface PlayNeighbours {
  into: Neighbour;
  outOf: Neighbour;
}

/** The origin of a play sound: the beatmap time at video time 0 (two stretches of one source share it). */
function originOf(clip: Readonly<PlayAudio>, rate: number): number {
  return clip.inPoint - clip.start * rate;
}

/**
 * How the enabled play sounds of `track` that touch (within `TIME_EPSILON`) meet: the stretches of
 * one source (the same origin) are one sound cut in two, any other pair is crossed over.
 * Sounds with no touching neighbour are not listed.
 */
export function playNeighbours(
  track: Readonly<AudioTrack>,
  rate: number,
): Map<string, PlayNeighbours> {
  const result = new Map<string, PlayNeighbours>();
  const of = (id: string): PlayNeighbours => {
    let found = result.get(id);
    if (found === undefined) {
      found = { into: 'none', outOf: 'none' };
      result.set(id, found);
    }
    return found;
  };
  let previous: PlayAudio | null = null;
  for (const clip of track.clips) {
    if (clip.disabled) continue;
    if (clip.kind !== 'gameplayAudio' || clip.part !== 'play') {
      previous = null;
      continue;
    }
    if (previous !== null) {
      const end = previous.start + (previous.outPoint - previous.inPoint) / rate;
      if (Math.abs(end - clip.start) <= TIME_EPSILON) {
        const how: Neighbour =
          Math.abs(originOf(previous, rate) - originOf(clip, rate)) <= TIME_EPSILON * rate
            ? 'continuous'
            : 'cut';
        of(previous.id).outOf = how;
        of(clip.id).into = how;
      }
    }
    previous = clip;
  }
  return result;
}

export function addPlay(
  ctx: Context,
  out: AudioSchedule,
  track: Readonly<AudioTrack>,
  clip: Readonly<PlayAudio>,
  neighbours: PlayNeighbours,
): void {
  const { facts } = ctx;
  const rate = ctx.timeline.clockRate;
  const length = (clip.outPoint - clip.inPoint) / rate;
  const end = clip.start + length;
  const roomBefore = Math.max(0, (clip.inPoint - facts.play.start) / rate);
  const roomAfter = Math.max(0, (playEnd(facts.play) - clip.outPoint) / rate);
  const lead: Edge = leadEdge(clip.start, length, neighbours.into, roomBefore);
  // A clip lengthened past the replay's end is silent from there on: the sound ends at the replay's
  // end like a sound alone, whatever touches the clip's own end.
  const replayEnd = ctx.timeline.playExtent.end;
  const over = clip.outPoint > replayEnd + TIME_EPSILON * rate;
  const soundEnd = over ? clip.start + (replayEnd - clip.inPoint) / rate : end;
  // A failure's sound that starts here carries on from this one (see `failTailEdge`).
  const failing = ctx.failJoins.find((fail) => Math.abs(fail.start - end) <= TIME_EPSILON);
  const tail: Edge = over
    ? tailEdge(soundEnd, soundEnd - clip.start, 'none', 0)
    : failing === undefined
      ? tailEdge(end, length, neighbours.outOf, roomAfter)
      : failTailEdge(end, failing.style, failing.edge);
  if (!(tail.at - lead.at > TIME_EPSILON)) return;
  const span = { start: clip.start, end, at: lead.at, last: tail.at };
  const toVideo = (time: number): number => clip.start + (time - clip.inPoint) / rate;
  out.gameplay.push({
    clipId: clip.id,
    track: track.id,
    at: lead.at,
    duration: tail.at - lead.at,
    source: { from: clip.inPoint + (lead.at - clip.start) * rate, rate },
    kind: 'play',
    windDown: null,
    level: clipLevel(ctx, track, clip, span, toVideo, [...lead.curves, ...tail.curves]),
    stems: stemsOf(track),
  });
}
