/**
 * The drags of the timeline: moving a clip or a group row's unit, trimming an edge, moving the In
 * and Out flags. A drag shows live through the studio state (`previewEdit`: a refused step keeps
 * the last accepted one and says why in the status line), becomes one step of the history when the
 * pointer is released, and is taken back by Esc. Each drag is a small object the timeline keeps
 * while it lasts: `move` for the pointer, `finish` on release, `cancel` for Esc.
 */

import { clipDuration, clipPlaces, unitEdgeMembers } from '@ord/core/edit';
import type { EditTimeline, PlayFacts, TimelineEdit, Unit } from '@ord/core/edit';
import type { InOut } from '../project.ts';
import type { StudioState } from '../studio-state.ts';
import { SNAP_PX, nearestTarget, snapSpanShift, snapTargets } from './snap.ts';
import type { SnapTarget } from './snap.ts';
import { onFrame } from './axis.ts';

/** What the drags need of the timeline. */
export interface PointerHost {
  readonly state: StudioState;
  frameMs(): number;
  facts(): PlayFacts;
  pxPerMs(): number;
  snapping(): boolean;
  /** The playhead, video ms. */
  playhead(): number;
  /** Misses and the like in video time, snap targets. */
  markers(): readonly number[];
  /** The video time at a pointer's x. */
  timeAt(clientX: number): number;
  /** The id of the track of `kind` whose lane is under `clientY`; null for none. */
  laneAt(clientY: number, kind: 'video' | 'audio'): string | null;
  /** Shows the snap guide at `ms` (null: none). */
  guide(ms: number | null): void;
}

/** A drag in progress. */
export interface Drag {
  move(event: PointerEvent): void;
  /** The pointer was released; true when the drag changed anything. */
  finish(event: PointerEvent): boolean;
  cancel(): void;
}

/** How far the pointer goes (CSS pixels) before a press becomes a drag. */
export const DRAG_PX = 3;

function snapSources(host: PointerHost, exclude: ReadonlySet<string>) {
  return {
    timeline: host.state.committed.timeline as EditTimeline,
    facts: host.facts(),
    frameMs: host.frameMs(),
    playhead: host.playhead(),
    markers: host.markers(),
    inOut: host.state.committed.inOut,
    exclude,
  };
}

/** The ids of the clips linked to `clips`, with `clips`. */
function withPartners(timeline: Readonly<EditTimeline>, clips: readonly string[]): Set<string> {
  const ids = new Set(clips);
  for (const link of timeline.links) {
    if (ids.has(link.video)) ids.add(link.audio);
    if (ids.has(link.audio)) ids.add(link.video);
  }
  return ids;
}

/** Wraps a drag that begins after the pointer has gone `DRAG_PX` from where it went down. */
function afterThreshold(
  event: PointerEvent,
  begin: (event: PointerEvent) => (event: PointerEvent) => void,
  finish: () => boolean,
  cancel: () => void,
): Drag {
  const x0 = event.clientX;
  const y0 = event.clientY;
  let step: ((event: PointerEvent) => void) | null = null;
  return {
    move(ev) {
      if (step === null) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < DRAG_PX) return;
        step = begin(event);
      }
      step(ev);
    },
    finish: () => step !== null && finish(),
    cancel,
  };
}

/** Drags the clip `clip` (and the selection it is in, with the partners) along the time. */
export function moveDrag(
  host: PointerHost,
  event: PointerEvent,
  clip: string,
  clips: readonly string[],
  alone: boolean,
  changeTrack: boolean,
): Drag {
  const { state } = host;
  const base = state.committed.timeline;
  const exclude = alone ? new Set(clips) : withPartners(base, clips);
  const place = clipPlaces(base).get(clip)!;
  const entry = place.clip;
  const x0 = event.clientX;
  return afterThreshold(
    event,
    () => (ev) => {
      let delta = (ev.clientX - x0) / host.pxPerMs();
      // The span of what moves: the clip itself decides what snaps.
      const length = clipDuration(entry, base.clockRate);
      const span = { start: entry.start + delta, end: entry.start + delta + length };
      host.guide(null);
      if (host.snapping() && !ev.shiftKey) {
        const snap = snapSpanShift(
          span.start,
          span.end,
          snapTargets(snapSources(host, exclude)),
          SNAP_PX / host.pxPerMs(),
        );
        if (snap !== null) {
          delta += snap.shift;
          host.guide(snap.target.at);
        }
      }
      delta = onFrame(entry.start + delta, host.frameMs()) - entry.start;
      const toTrack =
        changeTrack && clips.length === 1 ? host.laneAt(ev.clientY, place.kind) : null;
      const edit: TimelineEdit = {
        op: 'move',
        clips: [...clips],
        delta,
        ...(toTrack === null ? {} : { toTrack }),
        alone,
      };
      state.previewEdit(edit);
    },
    () => {
      host.guide(null);
      const moved = state.dragging;
      state.finish('Move clips');
      return moved;
    },
    () => {
      host.guide(null);
      state.cancel();
    },
  );
}

/** Drags the edge of a clip (or of the members of a unit) to a time. */
export function trimDrag(
  host: PointerHost,
  event: PointerEvent,
  clips: readonly string[],
  edge: 'start' | 'end',
  from: number,
  push: boolean,
  alone: boolean,
): Drag {
  const { state } = host;
  const x0 = event.clientX;
  const exclude = new Set(clips);
  return afterThreshold(
    event,
    () => (ev) => {
      let to = from + (ev.clientX - x0) / host.pxPerMs();
      host.guide(null);
      if (host.snapping() && !ev.shiftKey) {
        const target: SnapTarget | null = nearestTarget(
          to,
          snapTargets(snapSources(host, exclude)),
          SNAP_PX / host.pxPerMs(),
        );
        if (target !== null) {
          to = target.at;
          host.guide(target.at);
        }
      }
      to = onFrame(to, host.frameMs());
      state.previewEdit({ op: 'trim', clips: [...clips], edge, to, push, alone });
    },
    () => {
      host.guide(null);
      const moved = state.dragging;
      state.finish('Trim clips');
      return moved;
    },
    () => {
      host.guide(null);
      state.cancel();
    },
  );
}

/** Drags the unit of a group row: its clips and their partners together, never to another track. */
export function unitMoveDrag(host: PointerHost, event: PointerEvent, unit: Unit): Drag {
  return moveDrag(host, event, unit.clips[0]!, unit.clips, false, false);
}

/** Drags an edge of a unit: the members level with it (and their partners) are trimmed, nothing pushed. */
export function unitTrimDrag(
  host: PointerHost,
  event: PointerEvent,
  unit: Unit,
  edge: 'start' | 'end',
): Drag {
  const members = unitEdgeMembers(host.state.committed.timeline, unit, edge, host.frameMs());
  return trimDrag(
    host,
    event,
    members,
    edge,
    edge === 'start' ? unit.start : unit.end,
    false,
    false,
  );
}

/** Drags the In or Out flag (no step of the history). */
export function flagDrag(host: PointerHost, which: 'in' | 'out'): Drag {
  const { state } = host;
  const before = state.project.inOut;
  const set = (ev: PointerEvent): void => {
    let at = host.timeAt(ev.clientX);
    host.guide(null);
    if (host.snapping() && !ev.shiftKey) {
      const target = nearestTarget(
        at,
        snapTargets(snapSources(host, new Set())),
        SNAP_PX / host.pxPerMs(),
      );
      if (target !== null) {
        at = target.at;
        host.guide(at);
      }
    }
    at = Math.max(0, onFrame(at, host.frameMs()));
    const marks: InOut = { ...state.project.inOut, [which]: at };
    // The marks keep their order: In before Out.
    if (marks.in !== null && marks.out !== null && marks.in >= marks.out) return;
    state.setInOut(marks);
  };
  return {
    move: set,
    finish() {
      host.guide(null);
      return true;
    },
    cancel() {
      host.guide(null);
      state.setInOut(before);
    },
  };
}
