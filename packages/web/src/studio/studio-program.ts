/**
 * The program the studio's time line makes, as an export of the project builds it: built again
 * only when the time line changes (the studio asks for it on every frame of the preview's
 * element clock), null while it makes no video.
 */

import { buildProgram, elementTimeAtBeatmap, programFromTimeline } from '@ord/core';
import type { PlayExtent, ProgramTimeline, Timeline } from '@ord/core';

export class StudioProgram {
  private readonly timeline: () => Readonly<Timeline>;
  private readonly play: PlayExtent;
  /** The program last built, and the time line it was built from. */
  private built: { readonly timeline: unknown; readonly program: ProgramTimeline | null } | null =
    null;

  constructor(timeline: () => Readonly<Timeline>, play: PlayExtent) {
    this.timeline = timeline;
    this.play = play;
  }

  /**
   * The program of the time line now; null when none can be made (the fitting when the studio
   * opens prevents it; this keeps a slip from breaking the screen).
   */
  get(): ProgramTimeline | null {
    const timeline = this.timeline();
    if (this.built?.timeline === timeline) return this.built.program;
    let program: ProgramTimeline | null = null;
    try {
      program = buildProgram(programFromTimeline(timeline), this.play);
    } catch (error) {
      console.error('The timeline makes no video:', error);
    }
    this.built = { timeline, program };
    return program;
  }

  /**
   * The element clock where the video shows beatmap time `time` (the export's at that frame, see
   * `elementTimeAtBeatmap`); null when the time line makes no video.
   */
  elementTimeAt(time: number): number | null {
    const program = this.get();
    return program === null ? null : elementTimeAtBeatmap(program, time);
  }
}
