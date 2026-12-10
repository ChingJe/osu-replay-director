import type { StudioView } from '../studio/control/studio-view.ts';
import type { Resume } from './playback-types.ts';

/** What `carryOver` needs of the studio on the screen. */
export interface StudioHere {
  readonly active: boolean;
  /** Where the playhead is for the next load (see `Studio.carryPosition`). */
  carryPosition(): { time: number; playing: boolean };
  /** What the studio shows for the next load (see `Studio.carryView`). */
  carryView(): StudioView;
}

/**
 * Where the studio's playhead was and what it showed, for the next load. The studio itself says
 * what to hand over while it still waits to put back what the load before it gave it, so that two
 * loads in a row do not lose the position and the view; without a studio on the screen the
 * load before is the source.
 */
export function carryOver(
  studio: StudioHere | undefined,
  previous: Resume | null,
): Pick<Resume, 'video' | 'view'> {
  const live = studio?.active === true;
  const video = live ? studio.carryPosition() : previous?.video;
  const view = live ? studio.carryView() : previous?.view;
  return {
    ...(video === undefined ? {} : { video }),
    ...(view === undefined ? {} : { view }),
  };
}
