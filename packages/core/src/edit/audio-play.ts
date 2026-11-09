/**
 * The gameplay sound of the audio schedule: which sound goes with which picture, how the joins
 * between pictures shape it, and the entry of a play's sound. See `audio-schedule.ts`.
 */

import { failTailEdge, leadEdge, tailEdge } from './audio-edges.ts';
import type { Edge } from './audio-edges.ts';
import { clipLevel, stemsOf } from './audio-context.ts';
import type { Context, PlayAudio } from './audio-context.ts';
import type { AudioSchedule } from './audio-schedule.ts';
import { TIME_EPSILON } from './clips.ts';
import type { AudioTrack } from './edit-timeline.ts';
import { gameplayAudioPair } from './links.ts';
import { playEnd } from './play-facts.ts';
import { effectiveTransition } from './transition.ts';
import type { EffectiveTransition } from './transition.ts';

/** The gameplay clip a gameplay audio clip plays for, by the id of the audio clip (null: it plays alone). */
export function pairsOf(ctx: Context): Map<string, string> {
  const frameMs = ctx.options.frameMs;
  const pairs = new Map<string, string>();
  for (const track of ctx.timeline.audio) {
    for (const clip of track.clips) {
      if (clip.kind !== 'gameplayAudio' || clip.part !== 'play') continue;
      const picture = gameplayAudioPair(ctx.timeline, clip.id, frameMs, ctx.places);
      if (picture !== null) pairs.set(picture, clip.id);
    }
  }
  return pairs;
}

/**
 * The joins that shape the gameplay sounds, by the id of each side's clip: a join between two
 * gameplay clips whose sounds are both paired, and a join of a paired gameplay clip with a card
 * (the sound follows its picture there). A join between two cards, and one with a play whose
 * sound is not paired, shapes nothing.
 */
export function pairedJoins(ctx: Context, pairs: ReadonlyMap<string, string>) {
  const into = new Map<string, EffectiveTransition>();
  const outOf = new Map<string, EffectiveTransition>();
  const context = { facts: ctx.facts, frameMs: ctx.options.frameMs };
  for (const track of ctx.timeline.video) {
    for (const clip of track.clips) {
      if ((clip.kind !== 'gameplay' && clip.kind !== 'scene') || clip.transitionIn === null) {
        continue;
      }
      const join = effectiveTransition(ctx.timeline, clip.id, context);
      if (join === null) continue;
      if (join.join.kind === 'play') {
        if (!pairs.has(join.left) || !pairs.has(join.right)) continue;
        into.set(join.right, join);
        outOf.set(join.left, join);
      } else if (join.join.card === 'left' && pairs.has(join.right)) {
        into.set(join.right, join);
      } else if (join.join.card === 'right' && pairs.has(join.left)) {
        outOf.set(join.left, join);
      }
    }
  }
  return { into, outOf };
}

export function addPlay(
  ctx: Context,
  out: AudioSchedule,
  track: Readonly<AudioTrack>,
  clip: Readonly<PlayAudio>,
  join: { into: EffectiveTransition | null; outOf: EffectiveTransition | null },
): void {
  const { facts } = ctx;
  const rate = ctx.timeline.clockRate;
  const length = (clip.outPoint - clip.inPoint) / rate;
  const end = clip.start + length;
  const roomBefore = Math.max(0, (clip.inPoint - facts.play.start) / rate);
  const roomAfter = Math.max(0, (playEnd(facts.play) - clip.outPoint) / rate);
  // Only a sound paired with a picture is shaped by that picture's joins (`join` is null otherwise).
  const lead: Edge = leadEdge(clip.start, length, join.into, roomBefore);
  // A failure's sound that starts here carries on from this one (see `failTailEdge`).
  const failing = ctx.failJoins.find((fail) => Math.abs(fail.start - end) <= TIME_EPSILON);
  const tail: Edge =
    failing === undefined
      ? tailEdge(end, length, join.outOf, roomAfter)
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
    stems: stemsOf(clip),
  });
}
