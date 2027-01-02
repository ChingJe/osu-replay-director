/**
 * What the timeline shows that is not in the project: the zoom, the scroll, the tab, the keyframe
 * rows opened, the keyframe and volume point selected, the solo. It is taken before the playback
 * loads again (another skin, Skip intro or an Auto mod) and put back once the new timeline is on
 * the screen, so that the editing carries on where it was.
 */

import type { KeySelection } from './key-model.ts';
import type { PanelView } from './panel-tabs.ts';
import type { PointSelection } from './audio-view.ts';
import { clipPlaces } from '@ord/core/edit';
import type { StudioState } from '../../project/studio-state.ts';
import { revealScroll } from './follow.ts';
import { AXIS_PAD, clampZoom } from './axis.ts';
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
  /** The razor was the tool. */
  readonly razor: boolean;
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
function focusShown(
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

/** What taking and putting back the view needs of the timeline. */
export interface TimelineViewHost {
  readonly state: StudioState;
  readonly scroller: HTMLElement;
  readonly grid: HTMLElement;
  /** The zoom, px per video ms; 0 until the lanes have a width. */
  zoom(): number;
  setZoom(pxPerMs: number): void;
  readonly playhead: { readonly line: HTMLElement; readonly time: number; place(): void };
  readonly keys: { readonly open: Set<string>; selection: KeySelection | null };
  readonly audio: { selection: PointSelection | null };
  readonly solo: Set<string>;
  readonly tool: { readonly razorOn: boolean; setRazor(on: boolean): void };
  readonly panel: { readonly view: PanelView; set(view: PanelView): void };
  /** The scroller's width, px. */
  width(): number;
  zoomLimits(): { min: number; max: number };
  /** Draws the timeline again (it makes the first zoom when the lanes have a width). */
  update(): void;
  render(): void;
  refreshRuler(): void;
  soloChanged(): void;
}

/** What the view shows now, to be put back by {@link restoreTimelineView} on a timeline made again. */
export function captureTimelineView(host: TimelineViewHost): TimelineViewState {
  const id = host.state.selected.clips.at(-1);
  return {
    zoom: host.zoom(),
    scrollLeft: host.scroller.scrollLeft,
    scrollTop: host.scroller.scrollTop,
    panel: host.panel.view,
    openKeys: [...host.keys.open],
    keys: host.keys.selection,
    point: host.audio.selection,
    solo: [...host.solo],
    razor: host.tool.razorOn,
    // What was in view stays in view when the time line is laid out again.
    keep:
      host.zoom() === 0 || !focusShown(host.grid, host.scroller, host.playhead.line, id)
        ? null
        : id === undefined
          ? { playhead: true }
          : { clip: id },
  };
}

/**
 * Puts `view` back: the zoom (kept within what the video allows), the scroll, the open keyframe
 * rows of tracks that still exist, the selected keyframe and point (the next drawing drops what
 * the project no longer has), the solo of audio tracks that still exist, and the tab. Skip intro
 * or an Auto mod can lay the time line out again, so that the same scroll shows other things:
 * what the old scroll showed of the clip selected last (else the playhead) is then brought back
 * into view; when that clip is gone the scroll is left as restored. False when the lanes have
 * no width yet (nothing was changed; the caller tries again).
 */
export function restoreTimelineView(host: TimelineViewHost, view: TimelineViewState): boolean {
  if (host.zoom() === 0) host.update();
  if (host.zoom() === 0) return false;
  const { timeline } = host.state;
  const videoTracks = new Set(timeline.video.map((track) => track.id));
  host.keys.open.clear();
  for (const id of view.openKeys) if (videoTracks.has(id)) host.keys.open.add(id);
  host.keys.selection = view.keys;
  host.audio.selection = view.point;
  const audioTracks = new Set(timeline.audio.map((track) => track.id));
  host.solo.clear();
  for (const id of view.solo) if (audioTracks.has(id)) host.solo.add(id);
  if (host.solo.size > 0) host.soloChanged();
  host.setZoom(clampZoom(view.zoom, host.zoomLimits()));
  host.render();
  host.scroller.scrollLeft = view.scrollLeft;
  host.scroller.scrollTop = view.scrollTop;
  if (view.keep !== null) {
    let start: number | undefined = host.playhead.time;
    if ('clip' in view.keep) start = clipPlaces(timeline).get(view.keep.clip)?.clip.start;
    if (start !== undefined) {
      const left = scrollToKeep(start, host.zoom(), {
        scrollLeft: host.scroller.scrollLeft,
        width: host.width(),
      });
      if (left !== null) host.scroller.scrollLeft = left;
    }
  }
  host.playhead.place();
  host.refreshRuler();
  host.panel.set(view.panel);
  host.tool.setRazor(view.razor);
  return true;
}
