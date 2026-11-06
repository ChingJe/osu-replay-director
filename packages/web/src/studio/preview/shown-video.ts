/**
 * The layout and the time line the preview shows: the project's, or the project's with the HUD
 * hidden. Hiding the HUD makes new objects; they are made again only when the project or the
 * hiding changed, so that what compares them by identity (the loudness measured once per project)
 * sees the same ones until then.
 */

import type { EditTimeline } from '@ord/core/edit';
import { ALWAYS_SEEN, reconcileElementClips } from '@ord/core/edit';
import type { VideoLayout } from '@ord/core';
import { shownLayout } from '../../playback/video-look.ts';

export interface ShownVideo {
  readonly layout: VideoLayout;
  readonly timeline: EditTimeline;
}

export class ShownVideoCache {
  private last: {
    layout: Readonly<VideoLayout>;
    timeline: EditTimeline;
    hidden: boolean;
    value: ShownVideo;
  } | null = null;

  of(layout: Readonly<VideoLayout>, timeline: EditTimeline, hidden: boolean): ShownVideo {
    const last = this.last;
    if (
      last !== null &&
      last.layout === layout &&
      last.timeline === timeline &&
      last.hidden === hidden
    ) {
      return last.value;
    }
    // Hiding the HUD only disables clips, so no element needs to know when it is seen.
    const shown = shownLayout(layout, hidden);
    const value = {
      layout: shown,
      timeline: hidden ? reconcileElementClips(timeline, shown, layout, ALWAYS_SEEN) : timeline,
    };
    this.last = { layout, timeline, hidden, value };
    return value;
  }
}
