/**
 * What the marker lane's header does: the filter menu of the kinds, and the jumps to the previous
 * and next marker shown. Keeps the kinds shown and the markers in video time
 * for as long as the timeline and the markers are the same arrays.
 */

import type { EditTimeline } from '@ord/core/edit';
import { MARKER_KINDS } from '../../playback/timeline-markers.ts';
import type { MarkerKind, TimelineMarker } from '../../playback/timeline-markers.ts';
import { adjacentLaneMarker, laneCounts, laneMarkers, shownMarkers } from './marker-lane.ts';
import type { LaneMarker } from './marker-lane.ts';
import { openMarkerMenu } from './marker-menu.ts';
import type { LaneMarks } from './view-model.ts';

/** The kinds shown, as kept for this computer (the studio's layout prefs). */
export interface MarkerKindsPref {
  get(): readonly MarkerKind[];
  set(kinds: readonly MarkerKind[]): void;
}

export interface MarkerLaneHost {
  readonly markerKinds: MarkerKindsPref;
  /** The play's markers (beatmap time). */
  markers(): readonly TimelineMarker[];
  timeline(): Readonly<EditTimeline>;
  /** Moves the playhead to video time `ms`. */
  seek(ms: number): void;
  /** The kinds shown changed: draw the lane again. */
  changed(): void;
  /** Says something on the status line; null clears it. */
  say(message: string | null): void;
}

export class MarkerLaneControl {
  private readonly host: MarkerLaneHost;
  private readonly shown: Set<MarkerKind>;
  private cache: {
    timeline: unknown;
    source: readonly TimelineMarker[];
    markers: LaneMarker[];
  } | null = null;

  constructor(host: MarkerLaneHost) {
    this.host = host;
    this.shown = new Set(host.markerKinds.get());
  }

  /** Every marker of the play in video time (worked out again when the timeline or the markers are replaced). */
  private every(): LaneMarker[] {
    const timeline = this.host.timeline();
    const source = this.host.markers();
    if (this.cache?.timeline !== timeline || this.cache.source !== source) {
      this.cache = { timeline, source, markers: laneMarkers(source, timeline) };
    }
    return this.cache.markers;
  }

  /** What the lane draws: the markers of the kinds shown, how many of each kind, the kinds shown. */
  marks(): Pick<LaneMarks, 'markers' | 'counts' | 'shown'> {
    const every = this.every();
    return {
      markers: shownMarkers(every, this.shown),
      counts: laneCounts(every),
      shown: this.shown as ReadonlySet<MarkerKind>,
    };
  }

  /** Moves the playhead from `time` (video ms) to the next or previous marker shown; false when none. */
  jump(time: number, direction: 1 | -1): boolean {
    const target = adjacentLaneMarker(this.every(), this.shown, time, direction);
    if (target === null) return false;
    this.host.seek(target.at);
    return true;
  }

  /** Runs the header button `button` if it is one of the lane's (`data-act`); whether it was. */
  click(button: HTMLElement, time: number): boolean {
    switch (button.dataset.act) {
      case 'marker-filter':
        openMarkerMenu(button, laneCounts(this.every()), this.shown, () => {
          this.host.markerKinds.set(MARKER_KINDS.filter((kind) => this.shown.has(kind)));
          this.host.changed();
        });
        return true;
      case 'marker-prev':
      case 'marker-next':
        this.host.say(
          this.jump(time, button.dataset.act === 'marker-next' ? 1 : -1)
            ? null
            : 'No marker that way',
        );
        return true;
      default:
        return false;
    }
  }
}
