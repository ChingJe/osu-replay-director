/**
 * The segment editor of the player, apart from its DOM: the segments the user keeps, the HUD
 * across cuts, the selection, a pending in point and the undo history, and every action of the
 * segments mode (drag a new segment, drag an edge, I / O, split, delete, transitions, clear) with
 * what to tell the user about it. The list itself is changed by the pure functions of
 * `segment-model.ts`; this keeps one state per action so that each can be undone.
 */

import { DEFAULT_PROGRAM_SETTINGS, MAX_SEGMENTS, MIN_SEGMENT_MS, PLAY_TAIL_MS } from '@ord/core';
import type { HudContinuity, PlayExtent, Segment, Transition } from '@ord/core';
import {
  addSegment,
  normalizeSegments,
  removeSegment,
  setTransition,
  splitSegment,
} from './segment-model.ts';

/** The span segments can be kept from, beatmap ms. */
export interface EditSpan {
  readonly start: number;
  readonly end: number;
}

/** What one action leaves: the segments and the HUD across cuts. */
export interface SegmentState {
  readonly segments: readonly Segment[];
  readonly hudContinuity: HudContinuity;
}

/** The result of an action: what to tell the user, and whether anything changed. */
export interface EditResult {
  readonly changed: boolean;
  readonly message: string;
}

/** A segment's letter in the editor: A, B, …, Z, then A2, B2, …. */
export function segmentLetter(index: number): string {
  const round = Math.floor(index / 26);
  return String.fromCharCode(65 + (index % 26)) + (round > 0 ? String(round + 1) : '');
}

/** A time to the tenth of a second: `1:05.3`. */
export function formatTenths(ms: number): string {
  const sign = ms < 0 ? '-' : '';
  const tenths = Math.round(Math.abs(ms) / 100);
  const minutes = Math.floor(tenths / 600);
  const rest = tenths % 600;
  return `${sign}${minutes}:${String(Math.floor(rest / 10)).padStart(2, '0')}.${rest % 10}`;
}

/** A time to the second: `1:05`. */
export function formatSeconds(ms: number): string {
  const seconds = Math.round(Math.abs(ms) / 1000);
  const sign = ms < 0 && seconds > 0 ? '-' : '';
  return `${sign}${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** A length: `12.5 s` under a minute, `1:05` from one. */
export function formatLength(ms: number): string {
  return Math.abs(ms) < 60_000 ? `${(ms / 1000).toFixed(1)} s` : formatSeconds(ms);
}

/**
 * The play's extent for the program, from what the player knows: the timeline's start, the end
 * of the last object, the fail and the mods' clock rate.
 */
export function playExtent(
  start: number,
  lastObjectEnd: number,
  failTime: number | null,
  clockRate: number,
): PlayExtent {
  const end = failTime ?? lastObjectEnd + PLAY_TAIL_MS * clockRate;
  return { start, end: Math.max(start + 1, end), failTime, clockRate };
}

/** Index of the segment `time` is in (its ends included), -1 when it is in none. */
export function segmentIndexAt(segments: readonly Segment[], time: number): number {
  return segments.findIndex((segment) => segment.start <= time && time <= segment.end);
}

/** The free part of `span` around `time` that a new segment dragged from there may take. */
export function freeSpanAt(segments: readonly Segment[], time: number, span: EditSpan): EditSpan {
  let start = span.start;
  let end = span.end;
  for (const segment of segments) {
    if (segment.end <= time) start = Math.max(start, segment.end);
    if (segment.start >= time) end = Math.min(end, segment.start);
  }
  return { start, end };
}

/** The parts of `span` that no segment keeps (none while the whole play is kept). */
export function skippedSpans(segments: readonly Segment[], span: EditSpan): EditSpan[] {
  if (segments.length === 0) return [];
  const result: EditSpan[] = [];
  let at = span.start;
  for (const segment of segments) {
    if (segment.start > at) result.push({ start: at, end: segment.start });
    at = Math.max(at, segment.end);
  }
  if (span.end > at) result.push({ start: at, end: span.end });
  return result;
}

/**
 * The segments with edge `edge` of segment `index` moved to `time`: no further than its
 * neighbours and never shorter than `MIN_SEGMENT_MS`.
 */
export function moveEdge(
  segments: readonly Segment[],
  index: number,
  edge: 'start' | 'end',
  time: number,
  span: EditSpan,
): Segment[] {
  const result = segments.map((segment) => ({ ...segment, transition: { ...segment.transition } }));
  const segment = result[index];
  if (!segment || !Number.isFinite(time)) return result;
  if (edge === 'start') {
    const low = result[index - 1]?.end ?? span.start;
    segment.start = Math.min(segment.end - MIN_SEGMENT_MS, Math.max(low, time));
  } else {
    const high = result[index + 1]?.start ?? span.end;
    segment.end = Math.max(segment.start + MIN_SEGMENT_MS, Math.min(high, time));
  }
  return result;
}

/** How a list of states is undone and redone; each state has the label of the action that made it. */
export class EditHistory<T> {
  private readonly entries: { state: T; label: string }[];
  private index = 0;

  constructor(initial: T, label = 'Start') {
    this.entries = [{ state: initial, label }];
  }

  get current(): T {
    return this.entries[this.index]!.state;
  }

  /** The label of the action an undo would take back; null when there is none. */
  get undoLabel(): string | null {
    return this.index > 0 ? this.entries[this.index]!.label : null;
  }

  /** The label of the action a redo would do again; null when there is none. */
  get redoLabel(): string | null {
    return this.entries[this.index + 1]?.label ?? null;
  }

  /** Records `state`, made by `label`; whatever was undone before is gone. */
  push(state: T, label: string): void {
    this.entries.splice(this.index + 1);
    this.entries.push({ state, label });
    this.index = this.entries.length - 1;
  }

  /** Steps back; returns the label of the action undone, or null. */
  undo(): string | null {
    const label = this.undoLabel;
    if (label !== null) this.index--;
    return label;
  }

  /** Steps on again; returns the label of the action redone, or null. */
  redo(): string | null {
    const label = this.redoLabel;
    if (label !== null) this.index++;
    return label;
  }
}

/** Two lists of segments are the same. */
function sameSegments(a: readonly Segment[], b: readonly Segment[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

const UNCHANGED = (message: string): EditResult => ({ changed: false, message });

/** Why an action that would keep more than `MAX_SEGMENTS` segments (more than an export takes) is refused. */
const TOO_MANY = UNCHANGED(`At most ${MAX_SEGMENTS} segments · delete one to add another`);

export class SegmentEditorState {
  readonly span: EditSpan;
  private readonly history: EditHistory<SegmentState>;
  /** The segments while an edge is dragged (not yet in the history); null otherwise. */
  private dragged: Segment[] | null = null;
  private selectedIndex: number | null = null;
  private pending: number | null = null;

  constructor(span: EditSpan, initial?: SegmentState) {
    this.span = span;
    const segments = normalizeSegments(initial?.segments ?? [], span.start, span.end);
    this.history = new EditHistory<SegmentState>({
      segments,
      hudContinuity: initial?.hudContinuity ?? DEFAULT_PROGRAM_SETTINGS.hudContinuity,
    });
  }

  get segments(): readonly Segment[] {
    return this.dragged ?? this.history.current.segments;
  }

  get hudContinuity(): HudContinuity {
    return this.history.current.hudContinuity;
  }

  /** The selected segment's index; null when none is. */
  get selected(): number | null {
    return this.selectedIndex;
  }

  /** An in point set where no segment is, waiting for its out point; null when none is. */
  get pendingIn(): number | null {
    return this.pending;
  }

  get undoLabel(): string | null {
    return this.history.undoLabel;
  }

  get redoLabel(): string | null {
    return this.history.redoLabel;
  }

  select(index: number | null): void {
    this.selectedIndex = index !== null && this.segments[index] ? index : null;
  }

  clearPendingIn(): boolean {
    const had = this.pending !== null;
    this.pending = null;
    return had;
  }

  /** Adds the segment `[a, b]` (a drag on the timeline, either way); it becomes selected. */
  add(a: number, b: number, label = 'Add segment'): EditResult {
    const start = Math.max(this.span.start, Math.min(a, b));
    const end = Math.min(this.span.end, Math.max(a, b));
    if (end - start < MIN_SEGMENT_MS) {
      return UNCHANGED(`Too short: segments are at least ${MIN_SEGMENT_MS / 1000} s`);
    }
    const segments = addSegment(this.segments, start, end, this.span);
    if (segments.length > MAX_SEGMENTS) return TOO_MANY;
    this.pending = null;
    this.commit({ ...this.history.current, segments }, label);
    const index = segmentIndexAt(segments, (start + end) / 2);
    this.select(index);
    return {
      changed: true,
      message: `Segment ${segmentLetter(index)} added: ${formatSeconds(start)} → ${formatSeconds(end)}`,
    };
  }

  /**
   * I: the start of the segment at `time` moves there, or an in point waits for O. Where two
   * segments touch (a split), that is the start of the second.
   */
  setIn(time: number): EditResult {
    const t = this.clamp(time);
    const starting = this.segments.findIndex((segment) => segment.start <= t && t < segment.end);
    const index = starting >= 0 ? starting : segmentIndexAt(this.segments, t);
    const segment = this.segments[index];
    if (segment && segment.end - t >= MIN_SEGMENT_MS) {
      const segments = moveEdge(this.segments, index, 'start', t, this.span);
      this.commit({ ...this.history.current, segments }, 'Set in point');
      this.select(index);
      return {
        changed: true,
        message: `Segment ${segmentLetter(index)} now starts at ${formatTenths(segments[index]!.start)}`,
      };
    }
    this.pending = t;
    return UNCHANGED(`In point ${formatTenths(t)} · move to the end and press O`);
  }

  /**
   * O: with an in point waiting, adds the segment from it to `time`; otherwise the end of the
   * segment at `time` (or of the last one before it) moves there.
   */
  setOut(time: number): EditResult {
    const t = this.clamp(time);
    if (this.pending !== null) {
      if (t - this.pending < MIN_SEGMENT_MS) {
        return UNCHANGED(
          `The out point must be at least ${MIN_SEGMENT_MS / 1000} s after the in point`,
        );
      }
      return this.add(this.pending, t, 'Add segment (I/O)');
    }
    let index = segmentIndexAt(this.segments, t);
    if (index < 0) index = this.segments.findLastIndex((segment) => segment.start < t);
    const segment = this.segments[index];
    if (!segment) return UNCHANGED('Press I first to set an in point');
    if (t - segment.start < MIN_SEGMENT_MS) return UNCHANGED('Too short');
    const moved = this.segments.map((s, i) => (i === index ? { ...s, end: t } : s));
    const segments = normalizeSegments(moved, this.span.start, this.span.end);
    this.commit({ ...this.history.current, segments }, 'Set out point');
    const now = segmentIndexAt(segments, t);
    this.select(now);
    return {
      changed: true,
      message: `Segment ${segmentLetter(now)} now ends at ${formatTenths(t)}`,
    };
  }

  /** S: splits the segment at `time` (the whole play first, when none is kept). */
  split(time: number): EditResult {
    const t = this.clamp(time);
    const base =
      this.segments.length > 0
        ? this.segments
        : addSegment([], this.span.start, this.span.end, this.span);
    const segments = splitSegment(base, t);
    if (segments.length > MAX_SEGMENTS) return TOO_MANY;
    if (sameSegments(segments, base)) {
      return UNCHANGED(
        `Move the playhead inside a segment (at least ${MIN_SEGMENT_MS / 1000} s from its ends) to split`,
      );
    }
    this.commit({ ...this.history.current, segments }, 'Split');
    this.select(segmentIndexAt(segments, t + MIN_SEGMENT_MS / 2));
    return {
      changed: true,
      message: `Split at ${formatTenths(t)} · drag the new edges apart to skip a part`,
    };
  }

  /** Del: removes segment `index` (the selected one by default). */
  remove(index: number | null = this.selectedIndex): EditResult {
    if (index === null || !this.segments[index]) {
      return UNCHANGED('Select a segment first (click its letter)');
    }
    const segments = removeSegment(this.segments, index);
    this.commit({ ...this.history.current, segments }, 'Delete segment');
    if (this.selectedIndex === index) this.selectedIndex = null;
    else if (this.selectedIndex !== null && this.selectedIndex > index) this.selectedIndex--;
    return { changed: true, message: `Segment ${segmentLetter(index)} deleted · Ctrl+Z to undo` };
  }

  /** Removes every segment: the whole play is kept again. */
  clear(): EditResult {
    if (this.segments.length === 0) return UNCHANGED('No segments to clear');
    this.commit({ ...this.history.current, segments: [] }, 'Clear segments');
    this.selectedIndex = null;
    return { changed: true, message: 'All segments cleared · Ctrl+Z to undo' };
  }

  /** Moves an edge while it is dragged; `commitDrag` keeps it, `cancelDrag` puts it back. */
  dragEdge(index: number, edge: 'start' | 'end', time: number): void {
    this.dragged = moveEdge(this.history.current.segments, index, edge, time, this.span);
    this.select(index);
  }

  commitDrag(): void {
    const segments = this.dragged;
    this.dragged = null;
    if (segments) this.commit({ ...this.history.current, segments }, 'Adjust segment');
  }

  /** Returns whether an edge was being dragged. */
  cancelDrag(): boolean {
    const was = this.dragged !== null;
    this.dragged = null;
    return was;
  }

  /** Sets the transition after segment `index` (or after every segment). */
  setTransition(index: number | 'all', transition: Transition, label: string): EditResult {
    const segments = setTransition(this.segments, index, transition);
    return this.commit({ ...this.history.current, segments }, label)
      ? { changed: true, message: '' }
      : UNCHANGED('');
  }

  setHudContinuity(hudContinuity: HudContinuity): EditResult {
    const changed = this.commit({ ...this.history.current, hudContinuity }, 'HUD across cuts');
    return {
      changed,
      message:
        hudContinuity === 'continue'
          ? 'HUD: continue values with a count animation'
          : 'HUD: hidden during transitions',
    };
  }

  /** Ctrl+Z: returns what to tell the user, or null when there is nothing to undo. */
  undo(): string | null {
    this.dragged = null;
    const label = this.history.undo();
    this.afterHistory();
    return label === null ? null : `Undo: ${label}`;
  }

  redo(): string | null {
    this.dragged = null;
    const label = this.history.redo();
    this.afterHistory();
    return label === null ? null : `Redo: ${label}`;
  }

  private afterHistory(): void {
    if (this.selectedIndex !== null && !this.segments[this.selectedIndex]) {
      this.selectedIndex = null;
    }
  }

  private clamp(time: number): number {
    return Math.min(this.span.end, Math.max(this.span.start, time));
  }

  /** Records `state` unless it is what there is already; returns whether it was recorded. */
  private commit(state: SegmentState, label: string): boolean {
    const current = this.history.current;
    if (
      state.hudContinuity === current.hudContinuity &&
      sameSegments(state.segments, current.segments)
    ) {
      return false;
    }
    this.history.push(state, label);
    return true;
  }
}
