/**
 * Keeping transitions on their clips. A transition hangs on a clip's edge or on a join, so it
 * follows the clip it is on, becomes a join when another clip comes up against its edge, and goes
 * when its clip or its join does. Run after anything that changes clips (the edits, fitting the
 * time line to a changed play).
 */

import { clipEnd, TIME_EPSILON } from './clips.ts';
import type { EditTimeline, VideoClip, VideoTrack, VideoTransition } from './edit-timeline.ts';
import { transitionPosition } from './transition-windows.ts';

/** The edges of clips a transition uses: `<clip id>:start` and `<clip id>:end`. */
export function slotsOf(at: VideoTransition['at']): string[] {
  if (at.edge === 'start') return [`${at.clip}:start`];
  if (at.edge === 'end') return [`${at.clip}:end`];
  return [`${at.left}:end`, `${at.right}:start`];
}

/** The ids of the clips a transition is on. */
export function clipsOf(at: VideoTransition['at']): string[] {
  return at.edge === 'join' ? [at.left, at.right] : [at.clip];
}

/** Whether clip `index` of `clips` ends where the next one starts. */
export function touchesNext(
  clips: readonly VideoClip[],
  index: number,
  clockRate: number,
): boolean {
  const next = clips[index + 1];
  return (
    next !== undefined && Math.abs(clipEnd(clips[index]!, clockRate) - next.start) <= TIME_EPSILON
  );
}

/** A place on a video track where a transition can be put, with the transition already there. */
export interface TransitionSlot {
  /** Where it goes (alignment of a join: the one a new transition gets by default). */
  at: VideoTransition['at'];
  /** The cut, or the clip's free edge, video ms. */
  cut: number;
  /** The transition a new one would replace; null when the place is free. */
  taken: VideoTransition | null;
}

/**
 * The places of `track` a transition goes (see `addTransition`): the start of a clip nothing
 * touches before, the end of one nothing touches after, and every cut between touching clips.
 */
export function transitionSlots(track: Readonly<VideoTrack>, clockRate: number): TransitionSlot[] {
  const { clips } = track;
  const taken = (at: VideoTransition['at']): VideoTransition | null => {
    const slots = slotsOf(at);
    return (
      track.transitions.find((existing) =>
        slotsOf(existing.at).some((slot) => slots.includes(slot)),
      ) ?? null
    );
  };
  const slots: TransitionSlot[] = [];
  clips.forEach((clip, index) => {
    const before = clips[index - 1];
    if (before !== undefined && touchesNext(clips, index - 1, clockRate)) {
      const at = { edge: 'join', left: before.id, right: clip.id, align: 'center' } as const;
      slots.push({ at, cut: clip.start, taken: taken(at) });
    } else {
      const at = { edge: 'start', clip: clip.id } as const;
      slots.push({ at, cut: clip.start, taken: taken(at) });
    }
    if (!touchesNext(clips, index, clockRate)) {
      const at = { edge: 'end', clip: clip.id } as const;
      slots.push({ at, cut: clipEnd(clip, clockRate), taken: taken(at) });
    }
  });
  return slots;
}

/**
 * Keeps the transitions of `track` consistent with its clips (sorted by start, not overlapping):
 * one whose clip is gone, or whose join no longer joins, is dropped; a start or an end that a
 * clip now touches becomes a join (at its old place: a clip's end stays "end at cut", a start
 * "start at cut"; where both edges had one, the first clip's stays); then in the order of the clips.
 */
export function settleTrackTransitions(track: VideoTrack, clockRate: number): void {
  if (track.transitions.length === 0) return;
  const { clips } = track;
  const at = new Map(clips.map((clip, index) => [clip.id, index]));
  const taken = new Set<string>();
  const kept: VideoTransition[] = [];
  const keep = (transition: VideoTransition): void => {
    const slots = slotsOf(transition.at);
    if (slots.some((slot) => taken.has(slot))) return;
    for (const slot of slots) taken.add(slot);
    kept.push(transition);
  };
  // Joins first, then ends, then starts: where two want one join, the first clip's wins.
  const rank = { join: 0, end: 1, start: 2 } as const;
  const ordered = [...track.transitions].sort((a, b) => rank[a.at.edge] - rank[b.at.edge]);
  for (const transition of ordered) {
    const place = transition.at;
    if (place.edge === 'join') {
      const left = at.get(place.left);
      const right = at.get(place.right);
      if (left !== undefined && right === left + 1 && touchesNext(clips, left, clockRate)) {
        keep(transition);
      }
    } else if (place.edge === 'end') {
      const index = at.get(place.clip);
      if (index === undefined) continue;
      if (touchesNext(clips, index, clockRate)) {
        keep({
          ...transition,
          at: { edge: 'join', left: place.clip, right: clips[index + 1]!.id, align: 'end' },
        });
      } else keep(transition);
    } else {
      const index = at.get(place.clip);
      if (index === undefined) continue;
      if (index > 0 && touchesNext(clips, index - 1, clockRate)) {
        keep({
          ...transition,
          at: { edge: 'join', left: clips[index - 1]!.id, right: place.clip, align: 'start' },
        });
      } else keep(transition);
    }
  }
  const position = (transition: VideoTransition): number =>
    transitionPosition(track, transition, clockRate) ?? 0;
  kept.sort((a, b) => position(a) - position(b));
  track.transitions = kept;
}

/** Settles the transitions of every video track of `timeline`, in place. */
export function settleTimelineTransitions(timeline: EditTimeline): void {
  for (const track of timeline.video) settleTrackTransitions(track, timeline.clockRate);
}

/**
 * A clip of `track` is cut into `clip` (left) and `right`: the transition on its end (and the join
 * it is the left of) goes to the right half, so that the cut itself has none.
 */
export function splitTransitions(track: VideoTrack, clip: string, right: string): void {
  for (const transition of track.transitions) {
    const { at } = transition;
    if (at.edge === 'end' && at.clip === clip) at.clip = right;
    else if (at.edge === 'join' && at.left === clip) at.left = right;
  }
}
