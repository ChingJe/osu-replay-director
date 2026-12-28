/**
 * The gameplay sound of the audio schedule: how a play's sound meets the one next to it on its
 * track, and the entry of a play's sound. See `audio-schedule.ts`.
 */

import { failTailEdge, leadEdge, tailEdge } from './audio-edges.ts';
import type { Edge, Neighbour } from './audio-edges.ts';
import { audible, clipLevel, stemsOf } from './audio-context.ts';
import type { Context, PlayAudio } from './audio-context.ts';
import { constantLevel } from './audio-levels.ts';
import type { AudioSchedule } from './audio-schedule.ts';
import { TIME_EPSILON } from './clips.ts';
import type { AudioTrack } from './edit-timeline.ts';
import { playEnd } from './play-facts.ts';
import { extentOf, factsOf, playField, playOf, soundExtentOf } from './plays.ts';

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
  const own = extentOf(ctx.timeline, play);
  const { start: replayStart, end: replayEnd } = soundExtentOf(ctx.timeline, play);
  const firstSound = facts.play.start + (replayStart - own.start);
  const roomBefore = Math.max(0, (clip.inPoint - firstSound) / rate);
  const lastSound = playEnd(facts.play) + (replayEnd - own.end);
  const roomAfter = Math.max(0, (lastSound - clip.outPoint) / rate);
  const lead: Edge = leadEdge(clip.start, length, neighbours.into, roomBefore);
  // A clip lengthened past what it has to play is silent from there on: the sound ends there like
  // a sound alone, whatever touches the clip's own end.
  const over = clip.outPoint > replayEnd + TIME_EPSILON * rate;
  const soundEnd = over ? clip.start + (replayEnd - clip.inPoint) / rate : end;
  // A failure's sound that starts here carries on from this one (see `failTailEdge`).
  const failingAt = (time: number) =>
    ctx.failJoins.find((fail) => fail.play === play && Math.abs(fail.start - time) <= TIME_EPSILON);
  const failing = failingAt(end);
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
  const once = play === 1 && ctx.timeline.others !== undefined;
  const span = { start: clip.start, end, at: lead.at, last: tail.at };
  const toVideo = (time: number): number => clip.start + (time - clip.inPoint) / rate;
  const stems = stemsOf(clip);
  // How the song ends: with the sound, but where a failure starts it is the next sound's, or the
  // failure's.
  let songTail = tail;
  if (once && !over && failing !== undefined) {
    songTail = { at: end, curves: [] };
    if (neighbours.outOf === 'cut') {
      songTail = tailEdge(end, length, neighbours.outOf, roomAfter);
      const stop = [1, 0].map((gain) => ({ at: songTail.at, gain }));
      stems.music.curves.push(...songTail.curves, stop);
    } else {
      ctx.songFillers.push({ music: stems.music, from: end, to: tail.at });
    }
  }
  // Where the song sounds alone, the play's own sounds begin and end as they do in a clip that
  // begins or ends there.
  const songBefore = replayStart < own.start && clip.inPoint < own.start - TIME_EPSILON * rate;
  const songAfter = replayEnd > own.end && clip.outPoint > own.end + TIME_EPSILON * rate;
  if (songBefore || songAfter) {
    const first = songBefore ? toVideo(own.start) : clip.start;
    const last = songAfter ? toVideo(own.end) : end;
    if (last - first <= TIME_EPSILON) {
      stems.hitsounds = constantLevel(0);
      stems.effects = constantLevel(0);
    } else {
      const curves = songBefore ? leadEdge(first, last - first, 'none', 0).curves : [];
      if (songAfter) {
        const join = failingAt(last);
        const { curves: out } =
          join === undefined
            ? tailEdge(last, last - first, 'none', 0)
            : failTailEdge(last, join.edge);
        curves.push(...out);
      }
      stems.hitsounds.curves.push(...curves);
      stems.effects.curves.push(...curves);
    }
  }
  const level = clipLevel(ctx, track, clip, span, toVideo, [...lead.curves, ...tail.curves]);
  if (once && level.constant * stems.music.constant > 0) {
    const curves = [...lead.curves, ...songTail.curves];
    ctx.songStretches.push({ at: lead.at, last: songTail.at, curves });
  }
  out.gameplay.push({
    clipId: clip.id,
    ...playField(play),
    track: track.id,
    at: lead.at,
    duration: tail.at - lead.at,
    source: { from: clip.inPoint + (lead.at - clip.start) * rate, rate },
    kind: 'play',
    windDown: null,
    level,
    stems,
    ignoreBeatmapHitsounds: clip.ignoreBeatmapHitsounds,
    skinId: clip.skinId ?? null,
  });
}
