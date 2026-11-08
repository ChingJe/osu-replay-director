/**
 * The markers of the player's timeline, as the DOM shows them: a row of
 * filter chips (one per kind, with its count) and the previous / next
 * buttons above the timeline; the markers over its top edge, stacked in
 * lanes where they crowd; a flag where the player failed, with the rest of
 * the track greyed out; and a tooltip below the track, so that it never
 * covers the chips. Auto has no markers (all 300s): the row says so instead.
 */

import { el } from '../dom.ts';
import { icon } from '../ui/icons.ts';
import { formatPlayerTime, timelineFraction } from './controls.ts';
import type { TimelineRange } from '../playback/timeline-range.ts';
import type { GameEvent } from '@ord/core';
import {
  MARKER_KINDS,
  MARKER_LABELS,
  adjacentMarker,
  failTime,
  markerCounts,
  markerTarget,
  markerTip,
  markersBeforeFail,
  timelineMarkers,
} from '../playback/timeline-markers.ts';
import type { MarkerKind, TimelineMarker } from '../playback/timeline-markers.ts';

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

export interface MarkersViewConfig extends MarkersContent {
  readonly range: TimelineRange;
  /** Moves the playback to `time` and pauses (a click on a marker or the flag). */
  seekTo(time: number): void;
  /** A press on the previous / next buttons. */
  jump(direction: 1 | -1): void;
}

/** Markers closer than this (CSS px) go into different lanes. */
const LANE_GAP_PX = 9;
/** Lanes markers are stacked in. */
const LANES = 3;
/** From this far along the timeline (0–1), the fail flag's label is on the left of its pole. */
const FLAG_FLIP_FRACTION = 0.9;
/** How long a marker stays highlighted after a jump to it (ms). */
const HIGHLIGHT_MS = 1600;

/** The CSS colour of each kind of marker. */
const MARKER_COLOURS: Readonly<Record<MarkerKind, string>> = {
  miss: 'var(--color-judge-miss)',
  sliderBreak: 'var(--color-slider-break)',
  hit100: 'var(--color-judge-100)',
  hit50: 'var(--color-judge-50)',
};

export class TimelineMarkersView {
  /** The row above the timeline: the chips and the jump buttons, or Auto's note. */
  readonly bar: HTMLElement;
  /** The markers and the flag: goes into the timeline's `.timeline__markers`. */
  readonly layer: HTMLElement;
  /** The greyed part after a fail: goes into the track (none without a fail). */
  readonly failedSpan: HTMLElement | null;
  /** The tooltip below the track: goes into the `.timeline`. */
  readonly tip: HTMLElement;
  private readonly config: MarkersViewConfig;
  private readonly shown = new Set<MarkerKind>(MARKER_KINDS);
  private readonly elements = new Map<TimelineMarker, HTMLElement>();
  private highlightTimer = 0;

  constructor(config: MarkersViewConfig) {
    this.config = config;
    this.tip = el('div', { class: 'timeline__tip', attrs: { role: 'tooltip' } });
    this.tip.hidden = true;
    this.layer = el('div', { class: 'timeline__marker-layer' });
    this.bar = config.auto ? this.autoNote() : this.filterBar();
    for (const marker of config.markers) this.layer.append(this.markerElement(marker));
    if (config.failTime === null) {
      this.failedSpan = null;
    } else {
      this.layer.append(this.flag(config.failTime));
      this.failedSpan = el('div', {
        class: 'timeline__failed',
        attrs: { 'data-player': 'failed-span' },
      });
      const left = timelineFraction(config.failTime, config.range) * 100;
      this.failedSpan.style.left = `${left}%`;
      this.failedSpan.style.width = `${100 - left}%`;
    }
  }

  /**
   * Where a jump to the next (1) or previous (-1) marker of the kinds shown goes from `time`
   * (the marker is highlighted); null when there is none that way.
   */
  jumpTarget(time: number, direction: 1 | -1): number | null {
    const marker = adjacentMarker(
      this.config.markers,
      this.shown,
      time,
      direction,
      this.config.range,
    );
    if (marker === null) return null;
    this.highlight(marker);
    return markerTarget(marker.time, this.config.range);
  }

  /** Stacks crowded markers in lanes for a track `width` CSS px wide. */
  layout(width: number): void {
    const lanes = new Array<number>(LANES).fill(Number.NEGATIVE_INFINITY);
    for (const marker of this.config.markers) {
      const element = this.elements.get(marker);
      if (!element || element.hidden) continue;
      const x = timelineFraction(marker.time, this.config.range) * width;
      let lane = lanes.findIndex((last) => x - last >= LANE_GAP_PX);
      if (lane < 0) lane = lanes.indexOf(Math.min(...lanes));
      lanes[lane] = x;
      element.dataset.lane = String(lane);
    }
  }

  destroy(): void {
    window.clearTimeout(this.highlightTimer);
  }

  private autoNote(): HTMLElement {
    return el('div', { class: 'timeline-markers', attrs: { 'data-player': 'markers' } }, [
      el('span', {
        class: 'timeline-markers__note',
        text: 'Auto is all 300s, so there are no markers.',
      }),
    ]);
  }

  private filterBar(): HTMLElement {
    const counts = markerCounts(this.config.markers);
    const chips = MARKER_KINDS.map((kind) => {
      const dot = el('span', { class: 'dot' });
      dot.style.setProperty('--dc', MARKER_COLOURS[kind]);
      const chip = el(
        'button',
        {
          class: 'chip',
          attrs: {
            type: 'button',
            'aria-pressed': 'true',
            'data-tip': `Show the ${MARKER_LABELS[kind].toLowerCase()} markers`,
            'data-marker-chip': kind,
          },
        },
        [dot, MARKER_LABELS[kind], el('b', { text: String(counts[kind]) })],
      );
      chip.addEventListener('click', () => {
        const show = !this.shown.has(kind);
        if (show) this.shown.add(kind);
        else this.shown.delete(kind);
        chip.setAttribute('aria-pressed', String(show));
        for (const [marker, element] of this.elements) {
          if (marker.kind === kind) element.hidden = !show;
        }
        this.layout(this.layer.clientWidth);
      });
      return chip;
    });
    const jumpButton = (direction: 1 | -1): HTMLButtonElement => {
      const label = direction > 0 ? 'Next' : 'Previous';
      const button = el(
        'button',
        {
          class: 'btn btn--ghost btn--sm',
          attrs: {
            type: 'button',
            'data-tip': `${label} marker`,
            'data-kbd': direction > 0 ? 'N' : 'Shift+N',
            'data-player': direction > 0 ? 'next-marker' : 'previous-marker',
          },
        },
        direction > 0 ? [label, icon('chevron-right')] : [icon('chevron-left'), label],
      );
      button.addEventListener('click', () => this.config.jump(direction));
      return button;
    };
    return el('div', { class: 'timeline-markers', attrs: { 'data-player': 'markers' } }, [
      el('span', { class: 'timeline-markers__label', text: 'Markers' }),
      ...chips,
      el('span', { class: 'toolbar__sep' }),
      jumpButton(-1),
      jumpButton(1),
    ]);
  }

  private markerElement(marker: TimelineMarker): HTMLElement {
    const element = el('div', {
      class: 'timeline__marker',
      attrs: { 'data-kind': marker.kind, 'data-time': String(Math.round(marker.time)) },
    });
    element.style.left = `${timelineFraction(marker.time, this.config.range) * 100}%`;
    element.style.setProperty('--mc', MARKER_COLOURS[marker.kind]);
    this.attach(element, markerTip(marker, formatPlayerTime(marker.time)), () => {
      this.highlight(marker);
      this.config.seekTo(markerTarget(marker.time, this.config.range));
    });
    this.elements.set(marker, element);
    return element;
  }

  private flag(time: number): HTMLElement {
    const element = el(
      'div',
      {
        class: 'timeline__fail',
        attrs: { 'data-player': 'fail-flag', 'data-time': String(Math.round(time)) },
      },
      [el('span', { class: 'timeline__fail-label', text: 'Failed' })],
    );
    const fraction = timelineFraction(time, this.config.range);
    element.style.left = `${fraction * 100}%`;
    // Near the end the label goes to the left of the pole.
    element.toggleAttribute('data-end', fraction > FLAG_FLIP_FRACTION);
    this.attach(element, `Failed · ${formatPlayerTime(time)} · the replay ends here`, () =>
      this.config.seekTo(markerTarget(time, this.config.range)),
    );
    return element;
  }

  /** Shows `tip` below the track while the pointer is on `element`; a click runs `onClick`. */
  private attach(element: HTMLElement, tip: string, onClick: () => void): void {
    element.addEventListener('pointerenter', () => this.showTip(element, tip));
    element.addEventListener('pointerleave', () => {
      this.tip.hidden = true;
    });
    element.addEventListener('click', (event) => {
      event.stopPropagation();
      onClick();
    });
  }

  private showTip(anchor: HTMLElement, text: string): void {
    const timeline = this.tip.parentElement;
    if (!timeline) return;
    this.tip.textContent = text;
    this.tip.hidden = false;
    const box = timeline.getBoundingClientRect();
    const rect = anchor.getBoundingClientRect();
    const half = this.tip.offsetWidth / 2;
    const centre = rect.left + rect.width / 2 - box.left;
    this.tip.style.left = `${Math.min(box.width - half, Math.max(half, centre))}px`;
  }

  private highlight(marker: TimelineMarker): void {
    for (const element of this.elements.values()) element.classList.remove('is-current');
    const element = this.elements.get(marker);
    if (!element) return;
    element.classList.add('is-current');
    window.clearTimeout(this.highlightTimer);
    this.highlightTimer = window.setTimeout(
      () => element.classList.remove('is-current'),
      HIGHLIGHT_MS,
    );
  }
}
