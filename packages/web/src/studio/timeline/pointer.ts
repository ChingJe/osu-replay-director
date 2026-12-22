/**
 * The drags of the timeline: moving clips, trimming an edge, moving the In and Out flags. A drag
 * shows live through the studio state (`previewEdit`: a refused step keeps the last accepted one
 * and says why in the status line; a step back to where it began shows the project as it was),
 * becomes one step of the history when the pointer is released, and is taken back by Esc. Each
 * drag is a small object the timeline keeps while it lasts: `move` for the pointer, `finish` on
 * release, `cancel` for Esc.
 */

import { clipDuration, clipPlaces, linkedPartners } from '@ord/core/edit';
import type { EditTimeline, PlayFacts, TimelineEdit } from '@ord/core/edit';
import type { InOut } from '../../project/project.ts';
import type { StudioState } from '../../project/studio-state.ts';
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
  /**
   * Lets go when another project was put in (see `HeldDrag`): what the drag would take back is not
   * in it. Absent when `cancel` changes nothing of a project without an edit in progress.
   */
  drop?(): void;
  /**
   * Whether the drag leaves the linked partners where they are (Alt); absent for the other
   * drags.
   */
  readonly alone?: boolean;
  /**
   * The clips whose edge a trim drag moves (only the partners level with them follow); absent
   * for the other drags.
   */
  readonly trims?: readonly string[];
}

/** How far the pointer goes (CSS pixels) before a press becomes a drag. */
export const DRAG_PX = 3;

/** Whether the pointer at `event` is still where `from` pressed, to within a click. */
export function isClick(from: PointerEvent, event: PointerEvent): boolean {
  return Math.hypot(event.clientX - from.clientX, event.clientY - from.clientY) < DRAG_PX;
}

/**
 * A press that only counts when it is a click: `onClick` runs on release if the pointer stayed
 * where it went down; a press that went on to drag does nothing here (a drag has its own meaning
 * on the places this is used for).
 */
export function clickDrag(press: PointerEvent, onClick: () => void): Drag {
  return {
    move() {},
    finish(event) {
      if (isClick(press, event)) onClick();
      return false;
    },
    cancel() {},
  };
}

/** The snap targets while `exclude` moves (their own edges are no targets). */
export function targetsFor(
  host: PointerHost,
  exclude: ReadonlySet<string>,
  skipKeys?: ReadonlySet<string>,
  inOut: InOut = host.state.committed.inOut,
): SnapTarget[] {
  return snapTargets({
    ...(skipKeys === undefined ? {} : { skipKeys }),
    timeline: host.state.committed.timeline as EditTimeline,
    frameMs: host.frameMs(),
    playhead: host.playhead(),
    markers: host.markers(),
    inOut,
    exclude,
  });
}

/** Snap targets kept between pointer moves; cleared when the project or the playhead change. */
export class SnapCache {
  private targets: SnapTarget[] | null;

  constructor(targets: SnapTarget[] | null = null) {
    this.targets = targets;
  }

  get(
    host: PointerHost,
    exclude: ReadonlySet<string>,
    skipKeys?: ReadonlySet<string>,
  ): SnapTarget[] {
    this.targets ??= targetsFor(host, exclude, skipKeys);
    return this.targets;
  }

  clear(): void {
    this.targets = null;
  }
}

/**
 * The time at a pointer's x, snapped to the nearest target unless snapping is off or Shift is
 * held, and on the frame grid; the guide shows what it snapped to.
 */
export function snapAt(
  host: PointerHost,
  clientX: number,
  shift: boolean,
  exclude: ReadonlySet<string> = new Set(),
  cache?: SnapCache,
  skipKeys?: ReadonlySet<string>,
): number {
  let at = host.timeAt(clientX);
  host.guide(null);
  if (host.snapping() && !shift) {
    const targets = cache?.get(host, exclude, skipKeys) ?? targetsFor(host, exclude, skipKeys);
    const target = nearestTarget(at, targets, SNAP_PX / host.pxPerMs());
    if (target !== null) {
      at = target.at;
      host.guide(at);
    }
  }
  return Math.max(0, onFrame(at, host.frameMs()));
}

/** Wraps a drag that begins after the pointer has gone `DRAG_PX` from where it went down. */
export function afterThreshold(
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

/**
 * Drags the clips `clips` (the selection `clip` is in) along the time, and with one clip across
 * tracks when `changeTrack`. `span` is what moves as the pointer sees it (a group row's range;
 * the clip's own by default): its edges snap.
 */
export function moveDrag(
  host: PointerHost,
  event: PointerEvent,
  clip: string,
  clips: readonly string[],
  alone: boolean,
  changeTrack: boolean,
  span?: { start: number; end: number },
): Drag {
  const { state } = host;
  const base = state.committed.timeline;
  const exclude = new Set(clips);
  if (!alone) for (const id of linkedPartners(base, clips)) exclude.add(id);
  const place = clipPlaces(base).get(clip)!;
  const own = span ?? {
    start: place.clip.start,
    end: place.clip.start + clipDuration(place.clip, base.clockRate),
  };
  const x0 = event.clientX;
  let targets: SnapTarget[] | null = null;
  const drag = afterThreshold(
    event,
    () => (ev) => {
      let delta = (ev.clientX - x0) / host.pxPerMs();
      host.guide(null);
      if (host.snapping() && !ev.shiftKey) {
        targets ??= targetsFor(host, exclude);
        const snap = snapSpanShift(
          own.start + delta,
          own.end + delta,
          targets,
          SNAP_PX / host.pxPerMs(),
        );
        if (snap !== null) {
          delta += snap.shift;
          host.guide(snap.target.at);
        }
      }
      delta = onFrame(own.start + delta, host.frameMs()) - own.start;
      const toTrack =
        changeTrack && clips.length === 1 ? host.laneAt(ev.clientY, place.kind) : null;
      const across = toTrack !== null && toTrack !== place.track.id;
      if (delta === 0 && !across) {
        // Back where it began: the project as it was (the edit would be refused as no change).
        state.cancel();
        state.say(null);
        return;
      }
      const edit: TimelineEdit = {
        op: 'move',
        clips: [...clips],
        delta,
        ...(across ? { toTrack } : {}),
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
  return { ...drag, alone };
}

/** Drags the edge of the clips to a time. */
export function trimDrag(
  host: PointerHost,
  event: PointerEvent,
  clips: readonly string[],
  edge: 'start' | 'end',
  from: number,
  alone: boolean,
): Drag {
  const { state } = host;
  const x0 = event.clientX;
  // What trims with the clips (their partners at the same edge) is no target either.
  const exclude = new Set(clips);
  if (!alone) {
    for (const id of linkedPartners(state.committed.timeline, clips)) exclude.add(id);
  }
  let targets: SnapTarget[] | null = null;
  const drag = afterThreshold(
    event,
    () => (ev) => {
      let to = from + (ev.clientX - x0) / host.pxPerMs();
      host.guide(null);
      if (host.snapping() && !ev.shiftKey) {
        targets ??= targetsFor(host, exclude);
        const target = nearestTarget(to, targets, SNAP_PX / host.pxPerMs());
        if (target !== null) {
          to = target.at;
          host.guide(target.at);
        }
      }
      to = onFrame(to, host.frameMs());
      if (Math.abs(to - from) < 1e-6) {
        state.cancel();
        state.say(null);
        return;
      }
      state.previewEdit({ op: 'trim', clips: [...clips], edge, to, alone });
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
  return { ...drag, alone, trims: clips };
}

/** Drags the In or Out flag (no step of the history; saved when the drag ends). */
export function flagDrag(host: PointerHost, event: PointerEvent, which: 'in' | 'out'): Drag {
  const { state } = host;
  const before = state.project.inOut;
  const drag = afterThreshold(
    event,
    () => {
      // The flag does not snap to where it is itself.
      const others = { ...before, [which]: null };
      const cache = new SnapCache(targetsFor(host, new Set(), undefined, others));
      return (ev) => {
        const at = snapAt(host, ev.clientX, ev.shiftKey, undefined, cache);
        const marks = { ...state.project.inOut, [which]: at };
        // The marks keep their order: In before Out.
        if (marks.in !== null && marks.out !== null && marks.in >= marks.out) return;
        state.setInOut(marks, true);
      };
    },
    () => {
      host.guide(null);
      const now = state.project.inOut;
      if (now.in === before.in && now.out === before.out) return false;
      state.commitInOut();
      return true;
    },
    () => {
      host.guide(null);
      // As a move shows it: the marks are the saved ones again.
      state.setInOut(before, true);
    },
  );
  return { ...drag, drop: () => host.guide(null) };
}
