/**
 * The segments on the player's timeline while the segments mode is on: the kept parts as boxes
 * with their letters, edges that can be dragged and a delete button on the selected one, the
 * skipped parts hatched, a lane of transition chips above the track and a ruler below it. A drag
 * on a free part keeps a new segment, a drag on an edge moves it (both snap to the timeline's
 * markers, breaks, objects, the other segments and the playhead), a press in a segment selects it
 * and moves the playback, a click on a free part moves the playback there.
 *
 * It takes the presses on the track before the player's own drag does, and only while active.
 */

import { el } from '../dom.ts';
import { timeAtFraction, timelineFraction } from './controls.ts';
import type { TimelineRange } from '../playback/timeline-range.ts';
import {
  formatLength,
  formatSeconds,
  formatTenths,
  freeSpanAt,
  segmentIndexAt,
  segmentLetter,
  skippedSpans,
} from './segment-edit.ts';
import type { EditResult, SegmentEditorState } from './segment-edit.ts';
import { snapTime } from './segment-model.ts';
import type { ScrubHandlers } from './timeline-drag.ts';
import { TRANSITION_INFO, chipLabel, played, transitionLabel } from './transition-labels.ts';

/** A time segment edges snap to, and what it is. */
export interface SnapTarget {
  readonly time: number;
  readonly label: string;
}

export interface SegmentTimelineConfig {
  /** The span of the timeline (where a time is on the track). */
  readonly range: TimelineRange;
  readonly state: SegmentEditorState;
  readonly clockRate: number;
  /** The fixed snap targets: markers, breaks, objects, the ends of the play. */
  readonly snapTargets: readonly SnapTarget[];
  snapEnabled(): boolean;
  /** Where the playback is. */
  playhead(): number;
  /** Pauses and moves the playback to `time`. */
  seek(time: number): void;
  /** Moves the playback along with a drag. */
  readonly scrub: ScrubHandlers;
  /** An action changed the segments (or the selection): show it, and tell the user `result`. */
  changed(result?: EditResult): void;
  /** A click on the chip of the transition after segment `index`. */
  openTransition(index: number, chip: HTMLElement): void;
}

/** A press moves this far (CSS px) before it is a drag rather than a click. */
const DRAG_THRESHOLD_PX = 5;
/** Edges snap to targets this close, CSS px. */
const SNAP_PX = 8;
/** Ruler marks are this far apart, beatmap ms. */
const RULER_STEP_MS = 30_000;
/** Labels inside boxes need this much room, CSS px. */
const LABEL_ROOM_PX = 90;

type Drag =
  /** Pressed on a free part: a click, or the start of a new segment. */
  | { kind: 'pending'; x: number; time: number }
  | { kind: 'create'; from: number; to: number; span: { start: number; end: number } }
  | { kind: 'edge'; index: number; edge: 'start' | 'end' }
  /** Pressed in a segment: moves the playback. */
  | { kind: 'scrub' };

export class SegmentTimeline {
  /** The transition chips, above the track. */
  readonly chipLane: HTMLElement;
  /** The boxes, edges and hatching, over the track. */
  readonly layer: HTMLElement;
  /** Minutes and seconds, below the track. */
  readonly ruler: HTMLElement;
  private readonly config: SegmentTimelineConfig;
  private readonly track: HTMLElement;
  private readonly tip: HTMLElement;
  private active = false;
  private drag: Drag | null = null;
  private snapped: SnapTarget | null = null;
  private openChip: number | null = null;
  private readonly lifetime = new AbortController();

  constructor(config: SegmentTimelineConfig, timeline: HTMLElement, track: HTMLElement) {
    this.config = config;
    this.track = track;
    this.chipLane = el('div', { class: 'seg-chips', attrs: { 'data-segments': 'chips' } });
    this.layer = el('div', { class: 'seg-layer', attrs: { 'data-segments': 'layer' } });
    this.ruler = el('div', { class: 'seg-ruler' });
    this.tip = el('div', { class: 'seg-tip', attrs: { role: 'status' } });
    this.tip.hidden = true;
    const listen = { signal: this.lifetime.signal, capture: true };
    timeline.addEventListener('pointerdown', (event) => this.press(event), listen);
    timeline.addEventListener('pointermove', (event) => this.move(event), listen);
    for (const type of ['pointerup', 'pointercancel'] as const) {
      timeline.addEventListener(type, (event) => this.release(event), listen);
    }
    this.chipLane.addEventListener('click', (event) => {
      const chip = (event.target as Element).closest<HTMLElement>('[data-transition]');
      if (chip) this.config.openTransition(Number(chip.dataset.transition), chip);
    });
    timeline.append(this.tip);
  }

  get dragging(): boolean {
    return this.drag !== null && this.drag.kind !== 'pending';
  }

  setActive(active: boolean): void {
    this.active = active;
    if (!active) this.cancelDrag();
    this.render();
  }

  /** Marks the chip of the transition whose popover is open (null for none). */
  setOpenChip(index: number | null): void {
    this.openChip = index;
    this.renderChips();
  }

  /** Esc during a drag: puts everything back. Returns whether there was a drag. */
  cancelDrag(): boolean {
    const drag = this.drag;
    if (drag === null || drag.kind === 'pending') {
      this.drag = null;
      return false;
    }
    this.drag = null;
    this.snapped = null;
    this.tip.hidden = true;
    if (drag.kind === 'edge') this.config.state.cancelDrag();
    this.config.scrub.scrubEnd();
    this.config.changed({ changed: false, message: 'Cancelled' });
    return true;
  }

  render(): void {
    this.renderLayer();
    this.renderChips();
    this.renderRuler();
  }

  destroy(): void {
    this.lifetime.abort();
  }

  // ---- Drawing ---------------------------------------------------------------------------

  private x(time: number): string {
    return `${timelineFraction(time, this.config.range) * 100}%`;
  }

  private width(from: number, to: number): string {
    const { range } = this.config;
    return `${(timelineFraction(to, range) - timelineFraction(from, range)) * 100}%`;
  }

  private pixels(from: number, to: number): number {
    const { range } = this.config;
    const fraction = timelineFraction(to, range) - timelineFraction(from, range);
    return fraction * this.track.clientWidth;
  }

  private place(element: HTMLElement, from: number, to: number): HTMLElement {
    element.style.left = this.x(from);
    element.style.width = this.width(from, to);
    return element;
  }

  private renderLayer(): void {
    if (!this.active) {
      this.layer.replaceChildren();
      return;
    }
    const { state } = this.config;
    const parts: HTMLElement[] = [];
    for (const span of skippedSpans(state.segments, state.span)) {
      const room = this.pixels(span.start, span.end);
      const length = formatSeconds(span.end - span.start);
      const text = room > 70 ? `skipped ${length}` : room > 34 ? length : '';
      const skip = el('div', { class: 'seg-skip', attrs: { 'data-tip': `Skipped ${length}` } }, [
        text ? el('span', { text }) : null,
      ]);
      parts.push(this.place(skip, span.start, span.end));
    }
    state.segments.forEach((segment, index) => {
      const selected = state.selected === index;
      const room = this.pixels(segment.start, segment.end);
      const letter = segmentLetter(index);
      const box = el(
        'div',
        {
          class: selected ? 'seg-box is-selected' : 'seg-box',
          attrs: { 'data-segment': String(index) },
        },
        [
          el('span', {
            class: 'seg-tab',
            text:
              room > LABEL_ROOM_PX
                ? `${letter} · ${formatSeconds(segment.end - segment.start)}`
                : letter,
          }),
          selected
            ? el('button', {
                class: 'seg-delete',
                text: '✕',
                attrs: {
                  type: 'button',
                  'aria-label': `Delete segment ${letter}`,
                  'data-tip': 'Delete segment',
                  'data-kbd': 'Del',
                  'data-delete': String(index),
                },
              })
            : null,
        ],
      );
      parts.push(this.place(box, segment.start, segment.end));
      for (const edge of ['start', 'end'] as const) {
        const handle = el('div', {
          class: 'seg-edge',
          attrs: {
            'data-edge': edge,
            'data-segment': String(index),
            'data-tip': edge === 'start' ? 'Drag to adjust the start' : 'Drag to adjust the end',
          },
        });
        handle.style.left = this.x(edge === 'start' ? segment.start : segment.end);
        parts.push(handle);
      }
    });
    const drag = this.drag;
    if (drag?.kind === 'create') {
      const from = Math.min(drag.from, drag.to);
      const to = Math.max(drag.from, drag.to);
      const ghost = el('div', { class: 'seg-box is-ghost' }, [
        el('span', { class: 'seg-tab', text: `new · ${formatSeconds(to - from)}` }),
      ]);
      parts.push(this.place(ghost, from, to));
    }
    if (state.pendingIn !== null) {
      const flag = el('div', { class: 'seg-in' }, [el('span', { text: 'IN' })]);
      flag.style.left = this.x(state.pendingIn);
      parts.push(flag);
    }
    if (this.snapped) {
      const line = el('div', { class: 'seg-snap' }, [
        el('span', { text: `snap: ${this.snapped.label}` }),
      ]);
      line.style.left = this.x(this.snapped.time);
      parts.push(line);
    }
    this.layer.replaceChildren(...parts);
  }

  private renderChips(): void {
    if (!this.active) {
      this.chipLane.replaceChildren();
      return;
    }
    const { segments } = this.config.state;
    if (segments.length === 0) {
      this.chipLane.replaceChildren(
        el('div', { class: 'seg-hint' }, [
          el('b', { text: 'Whole replay kept.' }),
          ' Drag on the timeline to keep only a part · or ',
          el('span', { class: 'kbd', text: 'I' }),
          ' / ',
          el('span', { class: 'kbd', text: 'O' }),
          ' at the playhead',
        ]),
      );
      return;
    }
    const chips: HTMLElement[] = [];
    for (let i = 1; i < segments.length; i++) {
      const before = segments[i - 1]!;
      const after = segments[i]!;
      const plays = played(before, after, this.config.clockRate);
      const info = TRANSITION_INFO[plays.kind];
      const chip = el(
        'button',
        {
          class: this.openChip === i - 1 ? 'seg-chip is-open' : 'seg-chip',
          attrs: {
            type: 'button',
            'data-transition': String(i - 1),
            'data-kind': plays.kind,
            'data-tip': `${transitionLabel(before.transition, plays)} · click to change`,
          },
        },
        [el('i', { text: info.mark }), chipLabel(before.transition, plays)],
      );
      chip.style.left = this.x((before.end + after.start) / 2);
      chip.style.setProperty('--tc', info.colour);
      chips.push(chip);
    }
    this.chipLane.replaceChildren(...chips);
  }

  private renderRuler(): void {
    if (!this.active) {
      this.ruler.replaceChildren();
      return;
    }
    const { range } = this.config;
    const marks: HTMLElement[] = [];
    for (
      let time = Math.ceil(range.start / RULER_STEP_MS) * RULER_STEP_MS;
      time <= range.end;
      time += RULER_STEP_MS
    ) {
      const mark = el('span', { text: formatSeconds(time) });
      mark.style.left = this.x(time);
      marks.push(mark);
    }
    this.ruler.replaceChildren(...marks);
  }

  private showTip(text: string, clientX: number): void {
    const timeline = this.tip.parentElement;
    if (!timeline) return;
    this.tip.textContent = text;
    this.tip.hidden = false;
    const box = timeline.getBoundingClientRect();
    const half = this.tip.offsetWidth / 2;
    this.tip.style.left = `${Math.min(box.width - half, Math.max(half, clientX - box.left))}px`;
  }

  // ---- Input -----------------------------------------------------------------------------

  private timeAt(clientX: number): number {
    const rect = this.track.getBoundingClientRect();
    return timeAtFraction((clientX - rect.left) / Math.max(1, rect.width), this.config.range);
  }

  /** `time` snapped (when snapping is on), leaving out the edges of segment `skip`. */
  private snap(time: number, skip: number | null): number {
    this.snapped = null;
    if (!this.config.snapEnabled()) return time;
    const targets: SnapTarget[] = [...this.config.snapTargets];
    this.config.state.segments.forEach((segment, index) => {
      if (index === skip) return;
      const letter = segmentLetter(index);
      targets.push({ time: segment.start, label: `Segment ${letter} start` });
      targets.push({ time: segment.end, label: `Segment ${letter} end` });
    });
    targets.push({ time: this.config.playhead(), label: 'Playhead' });
    const { range } = this.config;
    const tolerance = (SNAP_PX * (range.end - range.start)) / Math.max(1, this.track.clientWidth);
    const result = snapTime(
      time,
      targets.map((target) => target.time),
      tolerance,
    );
    if (result !== time) this.snapped = targets.find((target) => target.time === result) ?? null;
    return result;
  }

  private press(event: PointerEvent): void {
    if (!this.active || event.button !== 0) return;
    const target = event.target as Element;
    if (!this.track.contains(target)) return;
    event.stopPropagation();
    try {
      this.track.setPointerCapture(event.pointerId);
    } catch {
      // The pointer may already be gone.
    }
    const { state } = this.config;
    const deleteButton = target.closest<HTMLElement>('[data-delete]');
    if (deleteButton) {
      this.config.changed(state.remove(Number(deleteButton.dataset.delete)));
      return;
    }
    const time = this.timeAt(event.clientX);
    const edge = target.closest<HTMLElement>('.seg-edge');
    if (edge) {
      const index = Number(edge.dataset.segment);
      this.drag = { kind: 'edge', index, edge: edge.dataset.edge === 'start' ? 'start' : 'end' };
      state.select(index);
      this.config.scrub.scrubStart();
      this.config.changed();
      return;
    }
    const index = segmentIndexAt(state.segments, time);
    if (index >= 0) {
      state.select(index);
      this.drag = { kind: 'scrub' };
      this.config.scrub.scrubStart();
      this.config.scrub.scrub(time);
      this.config.changed();
      return;
    }
    this.drag = { kind: 'pending', x: event.clientX, time };
  }

  private move(event: PointerEvent): void {
    const drag = this.drag;
    if (!this.active || drag === null) return;
    event.stopPropagation();
    if ((event.buttons & 1) === 0) {
      this.release(event);
      return;
    }
    const { state } = this.config;
    const time = this.timeAt(event.clientX);
    switch (drag.kind) {
      case 'pending': {
        if (Math.abs(event.clientX - drag.x) < DRAG_THRESHOLD_PX) return;
        const span = freeSpanAt(state.segments, drag.time, state.span);
        const from = Math.min(span.end, Math.max(span.start, this.snap(drag.time, null)));
        this.drag = { kind: 'create', from, to: from, span };
        this.config.scrub.scrubStart();
        this.move(event);
        return;
      }
      case 'create': {
        const to = Math.min(drag.span.end, Math.max(drag.span.start, this.snap(time, null)));
        drag.to = to;
        this.config.scrub.scrub(to);
        const from = Math.min(drag.from, to);
        const end = Math.max(drag.from, to);
        this.showTip(
          `new segment ${formatTenths(from)} → ${formatTenths(end)} · ${formatLength(end - from)}`,
          event.clientX,
        );
        this.renderLayer();
        return;
      }
      case 'edge': {
        const snapped = this.snap(time, drag.index);
        state.dragEdge(drag.index, drag.edge, snapped);
        const segment = state.segments[drag.index]!;
        const value = drag.edge === 'start' ? segment.start : segment.end;
        // The edge stopped at a neighbour or the shortest length: no longer at the target.
        if (this.snapped && Math.abs(this.snapped.time - value) > 1) this.snapped = null;
        this.config.scrub.scrub(value);
        this.showTip(
          `${segmentLetter(drag.index)} ${drag.edge} ${formatTenths(value)} · length ${formatLength(segment.end - segment.start)}`,
          event.clientX,
        );
        this.config.changed();
        return;
      }
      case 'scrub':
        this.config.scrub.scrub(time);
        return;
    }
  }

  private release(event: PointerEvent): void {
    const drag = this.drag;
    if (!this.active || drag === null) return;
    event.stopPropagation();
    this.drag = null;
    this.snapped = null;
    this.tip.hidden = true;
    const { state } = this.config;
    switch (drag.kind) {
      case 'pending':
        this.config.seek(drag.time);
        this.config.changed();
        return;
      case 'create':
        this.config.scrub.scrubEnd();
        this.config.changed(state.add(drag.from, drag.to));
        return;
      case 'edge':
        state.commitDrag();
        this.config.scrub.scrubEnd();
        this.config.changed();
        return;
      case 'scrub':
        this.config.scrub.scrubEnd();
        return;
    }
  }
}
