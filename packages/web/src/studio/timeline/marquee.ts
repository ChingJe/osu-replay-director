/**
 * The box drawn by a drag from empty space on the lanes: every clip it touches is selected (the
 * way video editors do it; the box does not have to hold a clip whole). Shift adds what the box
 * touches to the selection, Ctrl toggles it; without either the selection is what the box
 * touches. A linked clip brings its whole link (Alt: only the clips the box touches). Over the
 * row of a collapsed group it touches the clips of the group's tracks that the box covers in time. The box follows the pointer while the lanes scroll under it when the
 * pointer is held at their edge.
 */

import { clipEnd, clipPlaces, withLinkMembers } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { el } from '../../dom.ts';
import type { StudioState, TimelineSelection } from '../../project/studio-state.ts';
import { groupClips } from './actions.ts';
import { AXIS_PAD } from './axis.ts';
import { DRAG_PX, isClick } from './pointer.ts';
import type { Drag } from './pointer.ts';
import { HEAD_W } from './view.ts';

/** How the box changes the selection. */
export type MarqueeMode = 'replace' | 'add' | 'toggle';

/** What the box needs of the timeline. */
export interface MarqueeHost {
  readonly state: StudioState;
  /** The scrolling element the lanes are in; the box is drawn in it. */
  readonly scroller: HTMLElement;
}

/** The distance from the lanes' edge, px, within which the pointer scrolls them. */
const EDGE_PX = 32;
/** The fastest scroll, px per tick. */
const MAX_SCROLL_PX = 26;
/** Milliseconds between scroll ticks. */
const TICK_MS = 16;

/** The mode the modifier keys of `event` ask for. */
export function marqueeMode(event: Pick<PointerEvent, 'shiftKey' | 'ctrlKey'>): MarqueeMode {
  if (event.ctrlKey) return 'toggle';
  return event.shiftKey ? 'add' : 'replace';
}

/**
 * The clips on the tracks of the group `group` (not the locked ones) that overlap the video times
 * `from` to `to`: what a box over the group's row selects while the group is collapsed and its
 * tracks are not on screen. The same clips the box would touch over the expanded tracks.
 */
export function collapsedGroupTouched(
  timeline: Readonly<EditTimeline>,
  group: string,
  from: number,
  to: number,
): string[] {
  const places = clipPlaces(timeline);
  return groupClips(timeline, group).filter((id) => {
    const clip = places.get(id)?.clip;
    return clip !== undefined && clip.start <= to && clipEnd(clip, timeline.clockRate) >= from;
  });
}

/** The selection a box that touches `touched` gives, from `base` and the mode. */
export function selectionAfterBox(
  base: Readonly<TimelineSelection>,
  touched: readonly string[],
  mode: MarqueeMode,
): Partial<TimelineSelection> | null {
  if (mode === 'replace') return touched.length === 0 ? null : { clips: [...touched] };
  // A box that touches nothing changes nothing (the tracks stay selected).
  if (touched.length === 0) return { clips: base.clips, tracks: base.tracks };
  const hit = new Set(touched);
  const clips =
    mode === 'add'
      ? [...base.clips, ...touched.filter((id) => !base.clips.includes(id))]
      : [
          ...base.clips.filter((id) => !hit.has(id)),
          ...touched.filter((id) => !base.clips.includes(id)),
        ];
  // Clips and rows are not selected together (Delete and the panel act on one kind): a box that
  // adds to or toggles the clips drops any tracks that were selected.
  return { clips };
}

/** A box of the scroller's content, px. */
interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * The drag of a box from the press `press` on empty space. A press that does not go on to a drag
 * is a click: `onClick` runs on release.
 */
export function marqueeDrag(
  host: MarqueeHost,
  press: PointerEvent,
  mode: MarqueeMode,
  onClick: () => void,
): Drag {
  const { state, scroller } = host;
  const base = state.selected;
  const box = el('div', { class: 'tl-marquee', attrs: { 'data-marquee': 'true' } });
  let began = false;
  let pointer = { x: press.clientX, y: press.clientY };
  let timer: ReturnType<typeof setInterval> | null = null;

  /** A point of the page in the scroller's content. */
  const toContent = (x: number, y: number): { x: number; y: number } => {
    const rect = scroller.getBoundingClientRect();
    return {
      x: x - rect.left + scroller.scrollLeft,
      y: y - rect.top + scroller.scrollTop,
    };
  };
  const anchor = toContent(press.clientX, press.clientY);

  /** How far down from the scroller's top the lanes show: the rows that stay at the top (the ruler) cover the rest, px. */
  const stickyHeight = (): number => {
    const rect = scroller.getBoundingClientRect();
    let bottom = 0;
    for (const row of scroller.querySelectorAll<HTMLElement>('.tl-row--sticky')) {
      bottom = Math.max(bottom, row.getBoundingClientRect().bottom - rect.top);
    }
    return bottom;
  };

  /**
   * The box from the anchor to the pointer. The pointer's end stays inside the lanes as they show
   * (not under the heads or the ruler); the anchor may have scrolled out of view, and the box
   * reaches back to it.
   */
  const current = (): Box => {
    const at = toContent(pointer.x, pointer.y);
    const minX = scroller.scrollLeft + HEAD_W;
    const minY = scroller.scrollTop + stickyHeight();
    const endX = Math.min(Math.max(scroller.scrollWidth, minX), Math.max(minX, at.x));
    const endY = Math.min(Math.max(scroller.scrollHeight, minY), Math.max(minY, at.y));
    const startX = Math.max(HEAD_W, anchor.x);
    return {
      left: Math.min(startX, endX),
      top: Math.min(anchor.y, endY),
      right: Math.max(startX, endX),
      bottom: Math.max(anchor.y, endY),
    };
  };

  /** The ids of the clips whose bars the box touches, in the order of the rows. */
  const touched = (area: Box): string[] => {
    const rect = scroller.getBoundingClientRect();
    const left = rect.left + area.left - scroller.scrollLeft;
    const top = rect.top + area.top - scroller.scrollTop;
    const right = rect.left + area.right - scroller.scrollLeft;
    const bottom = rect.top + area.bottom - scroller.scrollTop;
    const ids: string[] = [];
    const add = (id: string): void => {
      if (!ids.includes(id)) ids.push(id);
    };
    for (const node of scroller.querySelectorAll<HTMLElement>('.tl-clip')) {
      const r = node.getBoundingClientRect();
      if (r.right < left || r.left > right || r.bottom < top || r.top > bottom) continue;
      add(node.dataset.clip!);
    }
    // A collapsed group's tracks are not on screen: a box over its row takes the clips of its
    // tracks that the box covers in time, as it would over the expanded tracks.
    const grid = scroller.querySelector<HTMLElement>('.tl-grid');
    const pxPerMs = Number(grid?.dataset.pxPerMs);
    if (grid !== null && pxPerMs > 0) {
      const origin = grid.getBoundingClientRect().left + HEAD_W + AXIS_PAD;
      for (const node of scroller.querySelectorAll<HTMLElement>('.tl-gspan')) {
        const group = node.dataset.groupSpan!;
        if (state.timeline.groups.find((entry) => entry.id === group)?.collapsed !== true) continue;
        const r = node.getBoundingClientRect();
        const row = node.closest('.tl-row')!.getBoundingClientRect();
        if (row.bottom < top || row.top > bottom || r.right < left || r.left > right) continue;
        const from = (Math.max(left, r.left) - origin) / pxPerMs;
        const to = (Math.min(right, r.right) - origin) / pxPerMs;
        for (const id of collapsedGroupTouched(state.timeline, group, from, to)) add(id);
      }
    }
    return ids;
  };

  const update = (): void => {
    const area = current();
    box.style.left = `${area.left}px`;
    box.style.top = `${area.top}px`;
    box.style.width = `${area.right - area.left}px`;
    box.style.height = `${area.bottom - area.top}px`;
    // A link is selected whole, as by a click; Alt selects only what the box touches.
    const hit = touched(area);
    const next = selectionAfterBox(
      base,
      press.altKey ? hit : withLinkMembers(state.timeline, hit),
      mode,
    );
    if (next === null) state.deselectAll();
    else state.select(next);
  };

  /** Scrolls the lanes while the pointer is at (or past) their edge, then redraws the box. */
  const tick = (): void => {
    if (!box.isConnected) {
      stop();
      return;
    }
    const rect = scroller.getBoundingClientRect();
    const push = (distance: number): number => {
      if (distance >= EDGE_PX) return 0;
      return Math.ceil(Math.min(1, (EDGE_PX - distance) / EDGE_PX + 0.15) * MAX_SCROLL_PX);
    };
    // Past the right and bottom edges the scrollbars are (they are not the lanes').
    const dx =
      push(rect.left + scroller.clientWidth - pointer.x) - push(pointer.x - (rect.left + HEAD_W));
    const dy =
      push(rect.top + scroller.clientHeight - pointer.y) -
      push(pointer.y - (rect.top + stickyHeight()));
    if (dx === 0 && dy === 0) return;
    scroller.scrollLeft += dx;
    scroller.scrollTop += dy;
    update();
  };
  const stop = (): void => {
    if (timer !== null) clearInterval(timer);
    timer = null;
    box.remove();
  };

  return {
    move(event) {
      pointer = { x: event.clientX, y: event.clientY };
      if (!began) {
        if (Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY) < DRAG_PX)
          return;
        began = true;
        scroller.append(box);
        timer = setInterval(tick, TICK_MS);
      }
      update();
    },
    finish(event) {
      stop();
      if (!began && isClick(press, event)) onClick();
      return false;
    },
    cancel() {
      stop();
      if (began) state.select(base);
    },
    drop: stop,
  };
}
