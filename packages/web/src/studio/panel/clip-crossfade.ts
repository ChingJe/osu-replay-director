/**
 * "Crossfade over the overlap": a picture that lies over another on a track below it fades in or
 * out across the time they share, by two opacity keyframes (a start that is inside the other clip
 * fades in, an end inside it fades out). It is one step of the history and uses the same edits as
 * the keyframe controls.
 */

import { clipEnd, clipPlaces } from '@ord/core/edit';
import type { EditTimeline, TimelineEdit } from '@ord/core/edit';
import type { PanelContext } from './context.ts';
import { actions, button, note } from './parts.ts';

/**
 * The edits that fade `clipId` over a clip below it, and the time they cover; null when none
 * overlaps in a way a fade makes sense of: a clip that lies over the other on both sides would be
 * left invisible after the fade, so it gets none.
 *
 * @internal Exported for the tests.
 */
export function crossfadeEdits(
  timeline: Readonly<EditTimeline>,
  clipId: string,
  frameMs: number,
): { edits: TimelineEdit[]; from: number; to: number } | null {
  const rate = timeline.clockRate;
  const places = clipPlaces(timeline);
  const mine = places.get(clipId);
  if (mine === undefined || mine.kind !== 'video') return null;
  const start = mine.clip.start;
  const end = clipEnd(mine.clip, rate);
  for (const [id, other] of places) {
    if (id === clipId || other.kind !== 'video' || other.trackIndex >= mine.trackIndex) continue;
    if (other.clip.disabled) continue;
    const otherEnd = clipEnd(other.clip, rate);
    const from = Math.max(start, other.clip.start);
    const to = Math.min(end, otherEnd);
    if (!(to - from > frameMs)) continue;
    // The other lies inside this clip: fading in or out would leave one side invisible.
    if (start < other.clip.start && end > otherEnd) continue;
    // Over the part where it comes in (it starts inside the other) or goes out (it ends inside it).
    const fadeIn = start >= other.clip.start && start < otherEnd;
    const key = (at: number, value: number): TimelineEdit[] => [
      {
        op: 'keyframe',
        clip: clipId,
        property: 'opacity',
        action: { kind: 'add', at: at - start },
      },
      { op: 'setProperty', clip: clipId, property: 'opacity', at, value },
    ];
    return {
      edits: fadeIn ? [...key(from, 0), ...key(to, 1)] : [...key(from, 1), ...key(to, 0)],
      from,
      to,
    };
  }
  return null;
}

/** The button and its note, when the clip overlaps another on a track below it. */
export function crossfadeRows(ctx: PanelContext, clipId: string): HTMLElement[] {
  const found = crossfadeEdits(ctx.state.timeline, clipId, ctx.frameMs);
  if (found === null) return [];
  return [
    actions(
      button('Crossfade over the overlap', 'crossfade-overlap', () => {
        ctx.state.edit(found.edits);
      }),
    ),
    note('Adds two opacity keyframes over the time this clip shares with the one below it.'),
  ];
}
