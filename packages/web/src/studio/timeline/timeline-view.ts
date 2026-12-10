/**
 * What the timeline shows that is not in the project: the zoom, the scroll, the tab, the keyframe
 * rows opened, the keyframe and volume point selected, the solo. It is taken before the playback
 * loads again (another skin, Skip intro or an Auto mod) and put back once the new timeline is on
 * the screen, so that the editing carries on where it was.
 */

import type { KeySelection } from './key-model.ts';
import type { PanelView } from './panel-tabs.ts';
import type { PointSelection } from './audio-view.ts';
import { revealScroll } from './follow.ts';
import { AXIS_PAD } from './axis.ts';
import { HEAD_W } from './view.ts';

export interface TimelineViewState {
  /** The zoom, px per video ms. */
  readonly zoom: number;
  readonly scrollLeft: number;
  /** How far the track list is scrolled. */
  readonly scrollTop: number;
  readonly panel: PanelView;
  /** The tracks whose keyframe rows were open. */
  readonly openKeys: readonly string[];
  readonly keys: KeySelection | null;
  readonly point: PointSelection | null;
  /** The audio tracks soloed. */
  readonly solo: readonly string[];
  /**
   * What was in view and stays in view when the time line is laid out again: the clip selected
   * last or, with none selected, the playhead; null when it was out of view.
   */
  readonly keep: { readonly clip: string } | { readonly playhead: true } | null;
}

/**
 * The scrollLeft that brings the thing at video time `startMs` into view, or null when the lanes
 * as they are scrolled (`view`) show it already.
 */
export function scrollToKeep(
  startMs: number,
  pxPerMs: number,
  view: { scrollLeft: number; width: number },
): number | null {
  const x = HEAD_W + AXIS_PAD + startMs * pxPerMs;
  return revealScroll(x, { ...view, headW: HEAD_W }, 'jump');
}

/**
 * Whether the thing the user works on (the clip `id` selected last, else the playhead's `line`) is
 * in the part of the lanes shown now. It reads what is drawn: a change of the project that loads
 * the playback again is not drawn yet (the studio draws on its next frame), so the page is what
 * the user saw.
 */
export function focusShown(
  grid: HTMLElement,
  scroller: HTMLElement,
  line: HTMLElement,
  id: string | undefined,
): boolean {
  if (id === undefined) return !line.hidden;
  const node = grid.querySelector(`[data-clip="${CSS.escape(id)}"]`);
  if (node === null) return false;
  const lanes = scroller.getBoundingClientRect();
  const { left } = node.getBoundingClientRect();
  return left >= lanes.left + HEAD_W - 1 && left < lanes.right;
}
