/**
 * The studio's marker lane, apart from the DOM: the play's markers in video time (one per play
 * clip that shows them), which kinds are shown (kept on this computer), and the jump to the
 * previous or next one shown. Pure but for the storage, which is passed in.
 */

import type { EditTimeline } from '@ord/core/edit';
import { MARKER_KINDS, markerTip } from '../../playback/timeline-markers.ts';
import type { MarkerKind, TimelineMarker } from '../../playback/timeline-markers.ts';
import { formatClock } from '../../ui/time-format.ts';
import { videoTimesOf } from './regions.ts';

/** One marker on the lane. */
export interface LaneMarker {
  /** Video time, ms. */
  readonly at: number;
  readonly kind: MarkerKind;
  /** "Miss · 1:02.34 · combo 120 → 0". */
  readonly tip: string;
}

/** A jump goes to a marker further than this from the playhead (video ms). */
const SAME_TIME_MS = 1;

/** The markers in video time, in time order: a marker in two play clips is on the lane twice. */
export function laneMarkers(
  markers: readonly TimelineMarker[],
  timeline: Readonly<EditTimeline>,
): LaneMarker[] {
  return markers
    .flatMap((marker) =>
      videoTimesOf(timeline, marker.time).map((at) => ({
        at,
        kind: marker.kind,
        tip: markerTip(marker, formatClock(at)),
      })),
    )
    .sort((a, b) => a.at - b.at);
}

/** How many markers there are of each kind. */
export function laneCounts(markers: readonly LaneMarker[]): Record<MarkerKind, number> {
  const counts: Record<MarkerKind, number> = { miss: 0, sliderBreak: 0, hit100: 0, hit50: 0 };
  for (const marker of markers) counts[marker.kind]++;
  return counts;
}

/** The markers of the kinds in `shown`. */
export function shownMarkers(
  markers: readonly LaneMarker[],
  shown: ReadonlySet<MarkerKind>,
): LaneMarker[] {
  return markers.filter((marker) => shown.has(marker.kind));
}

/**
 * The marker the jump goes to from the playhead at `time` (video ms): the next (`direction` 1)
 * or the previous (-1) of the kinds in `shown`; null when there is none that way.
 */
export function adjacentLaneMarker(
  markers: readonly LaneMarker[],
  shown: ReadonlySet<MarkerKind>,
  time: number,
  direction: 1 | -1,
): LaneMarker | null {
  let found: LaneMarker | null = null;
  for (const marker of markers) {
    if (!shown.has(marker.kind)) continue;
    if (direction > 0 && marker.at > time + SAME_TIME_MS) return marker;
    if (direction < 0 && marker.at < time - SAME_TIME_MS) found = marker;
  }
  return found;
}

const STORAGE_KEY = 'ord.studio.markerKinds';

/** What of the storage is read and written. */
type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

/** The kinds shown, as last kept on this computer; all of them when nothing was kept or it cannot be read. */
export function readShownKinds(storage: Storage | null): Set<MarkerKind> {
  try {
    const kept = JSON.parse(storage?.getItem(STORAGE_KEY) ?? 'null') as unknown;
    if (Array.isArray(kept)) {
      return new Set(MARKER_KINDS.filter((kind) => kept.includes(kind)));
    }
  } catch {
    // A private window, blocked site data, a damaged value: every kind shows.
  }
  return new Set(MARKER_KINDS);
}

/** Keeps the kinds shown on this computer. */
export function writeShownKinds(storage: Storage | null, shown: ReadonlySet<MarkerKind>): void {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify([...shown]));
  } catch {
    // Not kept: the filter still works for this session.
  }
}
