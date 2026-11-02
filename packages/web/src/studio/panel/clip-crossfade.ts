/**
 * "Crossfade over the overlap": a picture that lies over another on a track below it fades in or
 * out across the time they share, by two opacity keyframes (a start that is inside the other clip
 * fades in, an end inside it fades out). It is one step of the history and uses the same edits as
 * the keyframe controls.
 */

import { clipEnd, clipPlaces } from '@ord/core/edit';
import type { TimelineEdit } from '@ord/core/edit';
import type { PanelContext } from './context.ts';
import { actions, button, note } from './parts.ts';

/** The edits that fade `clipId` over a clip below it, and the time they cover; null when none overlaps. */
function crossfadeEdits(
  ctx: PanelContext,
  clipId: string,
): { edits: TimelineEdit[]; from: number; to: number } | null {
  const { timeline } = ctx.state;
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
    if (!(to - from > ctx.frameMs)) continue;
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
  const found = crossfadeEdits(ctx, clipId);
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
