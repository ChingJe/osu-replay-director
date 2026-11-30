/**
 * Writing the transitions the time line rules give: one place at a time, cleared first, so that
 * putting the same thing again leaves the time line as it was (`setRuleTransitions`,
 * `setPlaySideTransitions`).
 */

import { takenIds, uniqueId } from './ids.ts';
import type { EditTimeline, VideoClip, VideoTrack } from './edit-timeline.ts';
import type { TransitionSpec } from './rules.ts';
import { settleTrackTransitions, slotsOf, touchesNext } from './settle-transitions.ts';

/** Whether `clip`'s start (or end) is up against another clip of its track (it is a cut, not an edge). */
export function isCut(
  track: Readonly<VideoTrack>,
  clip: Readonly<VideoClip>,
  side: 'start' | 'end',
  rate: number,
): boolean {
  const index = track.clips.indexOf(clip);
  return side === 'start'
    ? index > 0 && touchesNext(track.clips, index - 1, rate)
    : touchesNext(track.clips, index, rate);
}

/** The two ways to write a rule's transition on `timeline`, in place. */
export interface TransitionWriter {
  /**
   * Clears the places `at` uses on `track`, then gives it `spec` (none for null), named
   * `transition-<name>` (made unique).
   */
  put(
    track: VideoTrack,
    at: VideoTrack['transitions'][number]['at'],
    spec: TransitionSpec | null,
    name: string,
  ): void;
  /** `put` on the `side` edge of `clip`; a side that is up against another clip is a cut and is left alone. */
  edge(
    found: { track: VideoTrack; clip: VideoClip },
    side: 'start' | 'end',
    spec: TransitionSpec | null,
    name: string,
  ): void;
}

/** A writer for the transitions of `timeline`. */
export function transitionWriter(timeline: EditTimeline): TransitionWriter {
  const rate = timeline.clockRate;
  const taken = takenIds(timeline);
  const put: TransitionWriter['put'] = (track, at, spec, name) => {
    const slots = slotsOf(at);
    const cleared = track.transitions.filter((transition) =>
      slotsOf(transition.at).some((slot) => slots.includes(slot)),
    );
    track.transitions = track.transitions.filter((transition) => !cleared.includes(transition));
    // The ids of what was there are free again, so that putting the same back gives the same ids.
    for (const transition of cleared) taken.delete(transition.id);
    if (spec === null) return;
    track.transitions.push({
      id: uniqueId(taken, `transition-${name}`),
      kind: spec.kind,
      durationMs: spec.durationMs,
      at,
    });
    settleTrackTransitions(track, rate);
  };
  const edge: TransitionWriter['edge'] = (found, side, spec, name) => {
    if (isCut(found.track, found.clip, side, rate)) return;
    put(found.track, { edge: side, clip: found.clip.id }, spec, name);
  };
  return { put, edge };
}
