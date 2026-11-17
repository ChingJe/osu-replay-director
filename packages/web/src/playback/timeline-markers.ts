/**
 * The marks on the player's timeline, worked out from the events of the
 * play (`recordPlay`): misses, slider breaks, 100s and 50s, and where the
 * player failed; and where the marker jumps go. Pure, so that it can be
 * tested.
 */

import type { GameEvent } from '@ord/core';
import { MARKER_KINDS } from '../prefs/studio-layout-prefs.ts';
import type { MarkerKind } from '../prefs/studio-layout-prefs.ts';
import { clampToTimeline } from './timeline-range.ts';
import type { TimelineRange } from './timeline-range.ts';

/** The kinds of markers, in the order the filter chips show them. */
export { MARKER_KINDS };
export type { MarkerKind };

/** How the player names each kind. */
export const MARKER_LABELS: Readonly<Record<MarkerKind, string>> = Object.freeze({
  miss: 'Miss',
  sliderBreak: 'Slider break',
  hit100: '100',
  hit50: '50',
});

/** The CSS colour of each kind (the tokens the player's timeline and the studio's marker lane share). */
export const MARKER_COLOURS: Readonly<Record<MarkerKind, string>> = Object.freeze({
  miss: 'var(--color-judge-miss)',
  sliderBreak: 'var(--color-slider-break)',
  hit100: 'var(--color-judge-100)',
  hit50: 'var(--color-judge-50)',
});

/** A jump to a marker lands this long (beatmap ms) before it, so that the lead-up shows. */
export const MARKER_LEAD_MS = 1000;

/** One mark on the timeline. */
export interface TimelineMarker {
  /** When it happened (beatmap ms). */
  readonly time: number;
  readonly kind: MarkerKind;
  /** The object it belongs to (for a slider break, the slider). */
  readonly objectIndex: number;
  /**
   * The combo that was lost: set for misses (0 when there was none to lose) and slider
   * breaks.
   */
  readonly comboBefore?: number;
  /** For a 100 or 50 of a circle hit by a click: the click's offset (beatmap ms, + is late). */
  readonly hitOffset?: number;
}

/** A marker while it is worked out: a miss gets its `comboBefore` later. */
type Draft = { -readonly [K in keyof TimelineMarker]: TimelineMarker[K] };

/**
 * The markers of a play, in time order (events of the same time keep the engine's order):
 *
 * - a miss, 100 or 50 for every judgement with that result: of an object (a circle, a whole
 *   slider, a spinner), and of a slider's part when the rules judge it like an object (lazer's
 *   slider head, and its tail under Strict Tracking), so that the markers add up to the play's
 *   counts (`recordPlay`) and to the replay's header; a 100 or 50 has the click's `hitOffset`
 *   when the event has one;
 * - a slider break for every combo break with no missed object at the same time: the combo
 *   broke on a slider's head, tick, repeat or tail. It belongs to the object of the judgement
 *   that broke it (the event just before the combo break). A combo break at the time of a
 *   miss is that miss's: it gives the miss its `comboBefore`.
 *
 * Which results break the combo depends on the rules (lazer's sliders, say): the combo
 * breaks the engine reports are taken as they come.
 */
export function timelineMarkers(events: readonly GameEvent[]): TimelineMarker[] {
  const markers: { marker: Draft; order: number }[] = [];
  /** The misses at each time, waiting for the combo they lost. */
  const missesAt = new Map<number, Draft[]>();
  events.forEach((event, order) => {
    if (event.type !== 'judgement' && event.type !== 'sliderPoint') return;
    if (event.result === 0) {
      const miss: Draft = { time: event.time, kind: 'miss', objectIndex: event.objectIndex };
      const list = missesAt.get(event.time) ?? [];
      list.push(miss);
      missesAt.set(event.time, list);
      markers.push({ marker: miss, order });
      return;
    }
    if (event.result !== 100 && event.result !== 50) return;
    markers.push({
      marker: {
        time: event.time,
        kind: event.result === 100 ? 'hit100' : 'hit50',
        objectIndex: event.objectIndex,
        ...(event.hitOffset === undefined ? {} : { hitOffset: event.hitOffset }),
      },
      order,
    });
  });
  events.forEach((event, order) => {
    if (event.type !== 'comboBreak') return;
    const misses = missesAt.get(event.time);
    if (misses !== undefined) {
      const miss = misses.find((candidate) => candidate.comboBefore === undefined);
      if (miss !== undefined) miss.comboBefore = event.combo;
      return;
    }
    markers.push({
      marker: {
        time: event.time,
        kind: 'sliderBreak',
        objectIndex: breakingObject(events, order),
        comboBefore: event.combo,
      },
      order,
    });
  });
  for (const misses of missesAt.values()) for (const miss of misses) miss.comboBefore ??= 0;
  return markers
    .sort((a, b) => a.marker.time - b.marker.time || a.order - b.order)
    .map(({ marker }) => marker);
}

/** The object whose judgement broke the combo at `events[index]`: the nearest one before it. */
function breakingObject(events: readonly GameEvent[], index: number): number {
  for (let k = index - 1; k >= 0; k--) {
    const event = events[k]!;
    if ('objectIndex' in event) return event.objectIndex;
  }
  return -1;
}

/**
 * When the player failed and the play stopped (the engine's `failed` event); null for a play
 * that did not stop. The replay, the failure effect and the pp end here.
 */
export function failTime(events: readonly GameEvent[]): number | null {
  for (const event of events) if (event.type === 'failed') return event.time;
  return null;
}

/**
 * When the play was marked failed, so that its grade is F from there: where it stopped
 * (`failTime`), or, for a play that goes on after failing (lazer's multiplayer), where its
 * health ran out (the `markedFailed` event). Null for a play that did not fail.
 */
export function markedFailTime(events: readonly GameEvent[]): number | null {
  for (const event of events) {
    if (event.type === 'failed' || event.type === 'markedFailed') return event.time;
  }
  return null;
}

/**
 * The markers up to a fail at `failTime` (all of them without a fail). After a fail the
 * engine still misses the objects that come due during the fail animation; the timeline
 * leaves those out, since the replay ends at the fail.
 */
export function markersBeforeFail(
  markers: readonly TimelineMarker[],
  failTime: number | null,
): TimelineMarker[] {
  return failTime === null ? [...markers] : markers.filter((marker) => marker.time <= failTime);
}

/** How many markers there are of each kind. */
export function markerCounts(markers: readonly TimelineMarker[]): Record<MarkerKind, number> {
  const counts: Record<MarkerKind, number> = { miss: 0, sliderBreak: 0, hit100: 0, hit50: 0 };
  for (const marker of markers) counts[marker.kind]++;
  return counts;
}

/** Where a jump to `time` (a marker's or the fail's) goes: `MARKER_LEAD_MS` before, on the timeline. */
export function markerTarget(time: number, range: TimelineRange): number {
  return clampToTimeline(time - MARKER_LEAD_MS, range);
}

/** How far (ms) a jump target must be from the playback's time to count as before or after it. */
const SAME_TIME_MS = 1;

/**
 * The marker the next (`direction` 1) or previous (-1) marker jump goes to from `time`, among
 * those of the `shown` kinds; null when there is none that way. Markers are compared by where
 * a jump to them lands (`markerTarget`), so that the next jump from a marker goes on to the
 * one after it; a marker whose jump would land where the playback already is is skipped.
 */
export function adjacentMarker(
  markers: readonly TimelineMarker[],
  shown: ReadonlySet<MarkerKind>,
  time: number,
  direction: 1 | -1,
  range: TimelineRange,
): TimelineMarker | null {
  let found: TimelineMarker | null = null;
  for (const marker of markers) {
    if (!shown.has(marker.kind)) continue;
    const target = markerTarget(marker.time, range);
    if (direction > 0 && target > time + SAME_TIME_MS) return marker;
    if (direction < 0 && target < time - SAME_TIME_MS) found = marker;
  }
  return found;
}

/** A time offset as the marker tooltips show it: `+12 ms`, `−8 ms`. */
function formatOffset(ms: number): string {
  const rounded = Math.round(ms);
  return `${rounded < 0 ? '−' : '+'}${Math.abs(rounded)} ms`;
}

/**
 * What a marker's tooltip says, after its time (`formattedTime`): `Miss · 1:02.34 · combo 120
 * → 0`; `100 · 1:02.34 · +23 ms`.
 */
export function markerTip(marker: TimelineMarker, formattedTime: string): string {
  const parts = [MARKER_LABELS[marker.kind], formattedTime];
  if (marker.comboBefore !== undefined) parts.push(`combo ${marker.comboBefore} → 0`);
  if (marker.hitOffset !== undefined) parts.push(formatOffset(marker.hitOffset));
  return parts.join(' · ');
}

/** What the markers show. */
export interface MarkersContent {
  readonly markers: readonly TimelineMarker[];
  /** When the player failed; null when they did not. */
  readonly failTime: number | null;
  /** Auto plays: there are no markers, and a note says why. */
  readonly auto: boolean;
}

/** The markers of a replay's timeline: those up to the fail, if it fails. */
export function markersOf(events: readonly GameEvent[]): MarkersContent {
  const fail = failTime(events);
  return { markers: markersBeforeFail(timelineMarkers(events), fail), failTime: fail, auto: false };
}
