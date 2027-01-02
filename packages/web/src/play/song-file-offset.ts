import type { StudioProject } from '../project/project.ts';

/**
 * How much further in its file the song is than the beatmap time says, ms: as the mix moves it
 * (`planMix`), whatever speed the player plays at.
 */
export function songFileOffset(
  state: {
    readonly project: Pick<StudioProject, 'songOffsetMs'>;
    readonly timeline: Pick<StudioProject['timeline'], 'clockRate'>;
  } | null,
): number {
  return state === null ? 0 : (state.project.songOffsetMs ?? 0) * state.timeline.clockRate;
}
