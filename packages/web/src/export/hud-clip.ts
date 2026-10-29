/**
 * Which gameplay clip of the job's time line a drawn frame's HUD belongs to: elements shown only
 * in their spans show by that clip's spans (`Hud.update`). A gameplay clip's frames are its own.
 * A transition's frames show the play around both clips it joins, and its HUD is the incoming
 * clip's (as its numbers are, see `hudDuring`), except in the first half of a fade, which still
 * shows the outgoing clip. Scenes and the failure effect draw no HUD.
 *
 * The program's gameplay clips name their segment by index; the time line's gameplay clips are
 * those segments in order (`programFromTimeline`), so segment `i` is the `i`-th gameplay clip.
 */

import type { ProgramTimeline, Timeline } from '@ord/core';

/** The ids of the time line's gameplay clips, in order: segment `i`'s is the `i`-th. */
export function gameplayClipIds(timeline: Pick<Timeline, 'clips'>): string[] {
  return timeline.clips.filter((clip) => clip.kind === 'gameplay').map((clip) => clip.id);
}

/**
 * The gameplay clip (of `ids`, see {@link gameplayClipIds}) the HUD of program clip `index` at
 * video time `videoMs` belongs to; null for a clip that draws no HUD.
 */
export function hudClipAt(
  program: ProgramTimeline,
  ids: readonly string[],
  index: number,
  videoMs: number,
): string | null {
  const clip = program.clips[index];
  const segmentOf = (at: number): string | null => {
    const candidate = program.clips[at];
    return candidate?.kind === 'gameplay' ? (ids[candidate.segment] ?? null) : null;
  };
  switch (clip?.kind) {
    case 'gameplay':
      return segmentOf(index);
    case 'transition': {
      // As `programFrameAt` splits a fade: its first half shows the outgoing side.
      const outgoing = clip.transition === 'fade' && videoMs - clip.start < clip.duration / 2;
      return segmentOf(outgoing ? index - 1 : index + 1);
    }
    default:
      return null;
  }
}
