import type { StudioView } from '../studio/control/studio-view.ts';
import type { Resume } from './playback-types.ts';

/** What `carryOver` needs of the studio on the screen. */
export interface StudioHere {
  readonly active: boolean;
  /** The playhead and the view it was made with are still to be put back. */
  readonly playheadPending: boolean;
  readonly viewPending: boolean;
  position(): { time: number; playing: boolean };
  captureView(): StudioView;
}

/**
 * Where the studio's playhead was and what it showed, for the next load. A studio that is still
 * waiting to put back what the load before it handed over (its preview is not made, its lanes
 * have no width) shows a start, not where the user was: the load before it is the better source,
 * so that two loads in a row do not lose the position and the view.
 */
export function carryOver(
  studio: StudioHere | undefined,
  previous: Resume | null,
): Pick<Resume, 'video' | 'view'> {
  const live = studio?.active === true;
  const video = live && !studio.playheadPending ? studio.position() : previous?.video;
  const view = live && !studio.viewPending ? studio.captureView() : previous?.view;
  return {
    ...(video === undefined ? {} : { video }),
    ...(view === undefined ? {} : { view }),
  };
}
