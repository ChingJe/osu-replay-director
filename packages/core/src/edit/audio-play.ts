/**
 * The gameplay sound of the audio schedule: how a play's sound meets the one next to it on its
 * track, and the entry of a play's sound. See `audio-schedule.ts`.
 */

import { failTailEdge, leadEdge, tailEdge } from './audio-edges.ts';
import type { Edge, Neighbour } from './audio-edges.ts';
import { audible, clipLevel, stemsOf } from './audio-context.ts';
import type { Context, PlayAudio } from './audio-context.ts';
import type { AudioSchedule } from './audio-schedule.ts';
import { TIME_EPSILON } from './clips.ts';
import type { AudioTrack } from './edit-timeline.ts';
import { playEnd } from './play-facts.ts';
import { extentOf, factsOf, playField, playOf } from './plays.ts';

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
 * one source (the same play and origin) are one sound cut in two, any other pair is crossed over.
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
          playOf(previous) === playOf(clip) &&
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

/** Finds the mixed songs that start at full level, for the gameplay sound that leads into one. */
export function collectSongStarts(ctx: Context): void {
  for (const track of ctx.timeline.audio) {
    if (!audible(ctx, track)) continue;
    for (const clip of track.clips) {
      if (clip.disabled || clip.kind !== 'song' || clip.speed !== 'play' || clip.fadeInMs > 0)
        continue;
      ctx.songStarts.push({ at: clip.start, from: clip.inPoint });
    }
  }
}

export function addPlay(
  ctx: Context,
  out: AudioSchedule,
  track: Readonly<AudioTrack>,
  clip: Readonly<PlayAudio>,
  neighbours: PlayNeighbours,
): void {
  const play = playOf(clip);
  const facts = factsOf(ctx.facts, play);
  const rate = ctx.timeline.clockRate;
  const length = (clip.outPoint - clip.inPoint) / rate;
  const end = clip.start + length;
  const roomBefore = Math.max(0, (clip.inPoint - facts.play.start) / rate);
  const roomAfter = Math.max(0, (playEnd(facts.play) - clip.outPoint) / rate);
  const lead: Edge = leadEdge(clip.start, length, neighbours.into, roomBefore);
  // A clip lengthened past the replay's end is silent from there on: the sound ends at the replay's
  // end like a sound alone, whatever touches the clip's own end.
  const replayEnd = extentOf(ctx.timeline, play).end;
  const over = clip.outPoint > replayEnd + TIME_EPSILON * rate;
  const soundEnd = over ? clip.start + (replayEnd - clip.inPoint) / rate : end;
  // A failure's sound that starts here carries on from this one (see `failTailEdge`).
  const failing = ctx.failJoins.find(
    (fail) => fail.play === play && Math.abs(fail.start - end) <= TIME_EPSILON,
  );
  // A song that goes on from where this sound stops (the results card's music) carries it on.
  const carried = ctx.songStarts.some(
    (song) =>
      Math.abs(song.at - end) <= TIME_EPSILON &&
      Math.abs(song.from - clip.outPoint) <= TIME_EPSILON * rate,
  );
  const outOf = neighbours.outOf === 'none' && carried ? 'continuous' : neighbours.outOf;
  const tail: Edge = over
    ? tailEdge(soundEnd, soundEnd - clip.start, 'none', 0)
    : failing === undefined
      ? tailEdge(end, length, outOf, roomAfter)
      : failTailEdge(end, failing.edge);
  if (!(tail.at - lead.at > TIME_EPSILON)) return;
  const span = { start: clip.start, end, at: lead.at, last: tail.at };
  const toVideo = (time: number): number => clip.start + (time - clip.inPoint) / rate;
  out.gameplay.push({
    clipId: clip.id,
    ...playField(play),
    track: track.id,
    at: lead.at,
    duration: tail.at - lead.at,
    source: { from: clip.inPoint + (lead.at - clip.start) * rate, rate },
    kind: 'play',
    windDown: null,
    level: clipLevel(ctx, track, clip, span, toVideo, [...lead.curves, ...tail.curves]),
    stems: stemsOf(clip),
    ignoreBeatmapHitsounds: clip.ignoreBeatmapHitsounds,
    skinId: clip.skinId ?? null,
  });
}
