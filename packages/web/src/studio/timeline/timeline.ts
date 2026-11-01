/**
 * The studio's timeline, under the monitor: the tools, the ruler and marker lane, the track list
 * with the groups and the clips of every track in video time, the playhead, and the status line.
 * It draws the project (`view.ts`), turns pointer and key input into edits of it
 * (`pointer.ts`, `actions.ts`) and keeps what is only the timeline's own: the zoom, the tool, the
 * snapping switch, the row being renamed, the gap selected.
 */

import { clipDuration, clipPlaces, timelineEnd, unitsOf } from '@ord/core/edit';
import type { PlayFacts } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { icon } from '../../ui/icons.ts';
import type { IconName } from '../../ui/icons.ts';
import { TimelineDrag } from '../../play/timeline-drag.ts';
import type { MarkersContent } from '../../play/timeline-markers-view.ts';
import type { StudioState } from '../studio-state.ts';
import type { TimelineAction } from '../../keys/timeline-keys.ts';
import {
  deleteSelection,
  groupSelection,
  linkSelection,
  moveIntoSync,
  nudgeSelection,
  splitSelection,
  toggleCollapse,
  toggleEnabled,
  toggleLink,
  unlinkSelection,
  ungroupSelection,
} from './actions.ts';
import { AXIS_PAD, TimeAxis, clampZoom, onFrame } from './axis.ts';
import { DrawOrderList } from './draw-order.ts';
import { headAction } from './head-actions.ts';
import { reorderDrag } from './reorder.ts';
import type { ElementNames } from './labels.ts';
import { flagDrag, moveDrag, trimDrag, unitMoveDrag, unitTrimDrag } from './pointer.ts';
import type { Drag, PointerHost } from './pointer.ts';
import { blackRegions, multiPlayRegions, videoSpansOf, videoTimesOf } from './regions.ts';
import { HEAD_W, laneWidth, renderRows } from './view.ts';
import type { GapSelection, LaneMarks, ViewModel } from './view.ts';

/** The beatmap's breaks, beatmap ms. */
interface BreakSpan {
  readonly start: number;
  readonly end: number;
}

export interface StudioTimelineConfig {
  readonly state: StudioState;
  /** The play's facts now (the edits and the transitions read them). */
  facts(): PlayFacts;
  /** The project's frame length, ms. */
  frameMs(): number;
  readonly markers: MarkersContent;
  readonly breaks: readonly BreakSpan[];
  /** A click or drag on the ruler moves the playhead (video ms). */
  readonly scrub: { start(): void; move(ms: number): void; end(): void };
  /** The tools after the timeline's own (undo, redo, the video's length…). */
  readonly tools: readonly HTMLElement[];
  /** Whether looping is on, and a click on its button. */
  readonly loop: { active(): boolean; toggle(): void };
}

/** A button of the toolbar. */
function tool(
  name: string,
  label: string,
  tip: string,
  iconName: IconName | null,
  pressed?: boolean,
): HTMLButtonElement {
  const button = el(
    'button',
    {
      class: 'btn btn--ghost btn--sm tl-tool',
      attrs: {
        type: 'button',
        'data-studio': name,
        'data-tip': tip,
        'aria-label': label,
        ...(pressed === undefined ? {} : { 'aria-pressed': String(pressed) }),
      },
    },
    [iconName === null ? null : icon(iconName, 'sm'), el('span', { text: label })],
  );
  return button;
}

export class StudioTimeline {
  readonly element: HTMLElement;
  private readonly config: StudioTimelineConfig;
  private readonly scroller: HTMLElement;
  private readonly grid: HTMLElement;
  private readonly playheadLine: HTMLElement;
  private readonly guideLine: HTMLElement;
  private readonly dropLine: HTMLElement;
  private readonly status: HTMLElement;
  private readonly order: DrawOrderList;
  private readonly buttons = new Map<string, HTMLButtonElement>();
  private readonly scrubDrag: TimelineDrag;
  private readonly solo = new Set<string>();
  private pxPerMs = 0;
  private drag: Drag | null = null;
  private razor = false;
  private snap = true;
  private renaming: string | null = null;
  private gap: GapSelection | null = null;
  private playhead = 0;
  private readonly cleanup = new AbortController();

  constructor(config: StudioTimelineConfig) {
    this.config = config;
    this.scrubDrag = new TimelineDrag({
      scrubStart: () => config.scrub.start(),
      scrub: (ms) => config.scrub.move(ms),
      scrubEnd: () => config.scrub.end(),
    });
    this.order = new DrawOrderList(config.state);
    this.playheadLine = el('div', { class: 'tl-playhead', attrs: { 'data-studio': 'playhead' } });
    this.guideLine = el('div', { class: 'tl-guide' });
    this.guideLine.hidden = true;
    this.dropLine = el('div', { class: 'tl-dropline' });
    this.dropLine.hidden = true;
    this.grid = el('div', { class: 'tl-grid', attrs: { 'data-studio': 'lanes' } });
    this.scroller = el('div', { class: 'tl-scroll', attrs: { 'data-studio': 'timeline-scroll' } }, [
      this.grid,
    ]);
    this.status = el('div', {
      class: 'tl-status',
      attrs: { 'data-studio': 'status-line', role: 'status' },
    });
    const bar = this.toolbar();
    this.element = el(
      'section',
      {
        class: 'studio-panel studio-tl',
        attrs: { 'data-studio': 'timeline', tabindex: '0', 'aria-label': 'Timeline' },
      },
      [
        el('div', { class: 'studio-panel__head' }, [
          el('span', { class: 'studio-panel__title', text: 'Timeline' }),
          bar,
        ]),
        this.scroller,
        this.order.element,
        this.status,
      ],
    );
    const signal = this.cleanup.signal;
    this.grid.addEventListener('pointerdown', (event) => this.pointerDown(event));
    this.grid.addEventListener('click', (event) => this.click(event));
    this.grid.addEventListener('dblclick', (event) => this.doubleClick(event));
    this.grid.addEventListener('change', (event) => this.fieldChange(event));
    this.grid.addEventListener('keydown', (event) => this.renameKey(event));
    this.grid.addEventListener('focusout', (event) => this.renameBlur(event));
    this.scroller.addEventListener(
      'wheel',
      (event) => {
        if (!event.ctrlKey && !event.metaKey) return;
        event.preventDefault();
        this.zoomBy(event.deltaY < 0 ? 1.25 : 0.8, event.clientX);
      },
      { passive: false, signal },
    );
    window.addEventListener('pointermove', (event) => this.drag?.move(event), { signal });
    window.addEventListener('pointerup', (event) => this.release(event), { signal });
    window.addEventListener('pointercancel', () => this.cancel(), { signal });
  }

  /** The toolbar (the tools of the timeline, then the studio's). */
  private toolbar(): HTMLElement {
    const make = (
      name: string,
      label: string,
      tip: string,
      iconName: IconName | null,
      onClick: () => void,
      pressed?: boolean,
    ): HTMLButtonElement => {
      const button = tool(name, label, tip, iconName, pressed);
      button.addEventListener('click', onClick);
      this.buttons.set(name, button);
      return button;
    };
    const { state } = this.config;
    return el('div', { class: 'studio-tl__tools' }, [
      make(
        'select-tool',
        'Select',
        'Selection tool',
        'mouse-pointer',
        () => this.setRazor(false),
        true,
      ),
      make(
        'razor-tool',
        'Razor',
        'Razor tool: click a clip to split it',
        'scissors',
        () => this.setRazor(true),
        false,
      ),
      make(
        'split',
        'Split',
        'Split the selected clips at the playhead (Alt: only this side of a link)',
        null,
        () => this.run({ type: 'split' }, false),
      ),
      make('snap', 'Snap', 'Snapping on / off', 'magnet', () => this.setSnap(!this.snap), true),
      make(
        'loop',
        'Loop',
        'Loop between In and Out',
        'repeat',
        () => this.config.loop.toggle(),
        false,
      ),
      make(
        'link',
        'Link',
        'Link the selected video and audio clips, or unlink the selected clip',
        'link',
        () => toggleLink(state),
      ),
      make('sync', 'Into sync', 'Move into sync: the sound moves to match the picture', null, () =>
        moveIntoSync(state),
      ),
      make('group', 'Group', 'Group the selected tracks', null, () => groupSelection(state)),
      make('ungroup', 'Ungroup', 'Ungroup the selected group', null, () => ungroupSelection(state)),
      make('zoom-out', '−', 'Zoom out', null, () => this.zoomBy(0.8)),
      make('zoom-in', '+', 'Zoom in', null, () => this.zoomBy(1.25)),
      make('fit', 'Fit', 'Fit the whole video', null, () => this.fit()),
      make('draw-order', 'Draw order', 'The order the video tracks are drawn in', null, () =>
        this.toggleOrder(),
      ),
      ...this.config.tools,
    ]);
  }

  // ---- State of the view ----------------------------------------------------------------

  get dragging(): boolean {
    return this.drag !== null;
  }

  get snapping(): boolean {
    return this.snap;
  }

  setSnap(on: boolean): void {
    this.snap = on;
    this.buttons.get('snap')!.setAttribute('aria-pressed', String(on));
  }

  setRazor(on: boolean): void {
    this.razor = on;
    this.buttons.get('razor-tool')!.setAttribute('aria-pressed', String(on));
    this.buttons.get('select-tool')!.setAttribute('aria-pressed', String(!on));
    this.element.dataset.tool = on ? 'razor' : 'select';
  }

  get razorOn(): boolean {
    return this.razor;
  }

  /** Shows whether looping is on. */
  setLoop(on: boolean): void {
    this.buttons.get('loop')!.setAttribute('aria-pressed', String(on));
  }

  private toggleOrder(): void {
    this.order.toggle();
    this.buttons.get('draw-order')!.setAttribute('aria-pressed', String(this.order.open));
  }

  private end(): number {
    return timelineEnd(this.config.state.timeline);
  }

  /** The zoom that shows the whole video. */
  fit(): void {
    const width = this.scroller.clientWidth - HEAD_W - 2 * AXIS_PAD;
    this.setZoom(TimeAxis.fit(Math.max(this.end(), 5000), Math.max(200, width)));
  }

  private setZoom(pxPerMs: number, anchorClientX?: number): void {
    const next = clampZoom(pxPerMs);
    if (next === this.pxPerMs) return;
    const before = anchorClientX === undefined ? null : this.timeAt(anchorClientX);
    this.pxPerMs = next;
    this.render();
    if (before !== null && anchorClientX !== undefined) {
      // Keep the time under the pointer where it was.
      const gridLeft = this.grid.getBoundingClientRect().left + HEAD_W + AXIS_PAD;
      this.scroller.scrollLeft += gridLeft + before * next - anchorClientX;
    }
  }

  private zoomBy(factor: number, anchorClientX?: number): void {
    this.setZoom(this.pxPerMs * factor, anchorClientX);
  }

  /** Zooms in, out or to fit. */
  zoom(mode: 'in' | 'out' | 'fit'): void {
    if (mode === 'fit') this.fit();
    else this.zoomBy(mode === 'in' ? 1.25 : 0.8);
  }

  // ---- Geometry -------------------------------------------------------------------------

  private laneLeft(): number {
    return this.grid.getBoundingClientRect().left + HEAD_W + AXIS_PAD;
  }

  /** The video time at a pointer's x. */
  private timeAt(clientX: number): number {
    return Math.max(0, (clientX - this.laneLeft()) / this.pxPerMs);
  }

  private host(): PointerHost {
    return {
      state: this.config.state,
      frameMs: () => this.config.frameMs(),
      facts: () => this.config.facts(),
      pxPerMs: () => this.pxPerMs,
      snapping: () => this.snap,
      playhead: () => this.playhead,
      markers: () => this.markerTimes(),
      timeAt: (x) => this.timeAt(x),
      laneAt: (y, kind) => this.laneAt(y, kind),
      guide: (ms) => this.showGuide(ms),
    };
  }

  private laneAt(clientY: number, kind: 'video' | 'audio'): string | null {
    for (const lane of this.grid.querySelectorAll<HTMLElement>(`[data-lane-kind="${kind}"]`)) {
      const box = lane.getBoundingClientRect();
      if (clientY >= box.top && clientY <= box.bottom) return lane.dataset.lane!;
    }
    return null;
  }

  private showGuide(ms: number | null): void {
    this.guideLine.hidden = ms === null;
    if (ms !== null) this.guideLine.style.left = `${HEAD_W + AXIS_PAD + ms * this.pxPerMs}px`;
  }

  // ---- Drawing --------------------------------------------------------------------------

  /** Elements of the layout by id. */
  private elements(): ElementNames {
    return new Map(this.config.state.layout.elements.map((element) => [element.id, element]));
  }

  /** The misses, breaks and the failure in video time, and the black and multi-play parts. */
  private marks(): LaneMarks {
    const { timeline } = this.config.state;
    const { markers, breaks } = this.config;
    return {
      misses: markers.markers.flatMap((marker) => videoTimesOf(timeline, marker.time)),
      breaks: breaks.flatMap((span) => videoSpansOf(timeline, span.start, span.end)),
      fail:
        markers.failTime === null ? null : (videoTimesOf(timeline, markers.failTime)[0] ?? null),
      black: blackRegions(timeline, this.end()),
      multi: multiPlayRegions(timeline),
    };
  }

  private markerTimes(): readonly number[] {
    return this.marks().misses;
  }

  private model(): ViewModel {
    const { state } = this.config;
    return {
      timeline: state.timeline,
      facts: this.config.facts(),
      frameMs: this.config.frameMs(),
      axis: new TimeAxis(this.pxPerMs),
      end: this.end(),
      elements: this.elements(),
      selection: state.selected,
      gap: this.gap,
      renaming: this.renaming,
      dragging: new Set(),
      marks: this.marks(),
      inOut: state.project.inOut,
      solo: this.solo,
    };
  }

  /** Draws the timeline again for the project and the selection. */
  update(): void {
    if (this.pxPerMs === 0) {
      if (this.scroller.clientWidth === 0) return;
      this.pxPerMs = TimeAxis.fit(
        Math.max(this.end(), 5000),
        Math.max(200, this.scroller.clientWidth - HEAD_W),
      );
    }
    this.render();
  }

  private render(): void {
    const model = this.model();
    const width = HEAD_W + laneWidth(model);
    this.grid.style.width = `${width}px`;
    this.grid.dataset.pxPerMs = String(this.pxPerMs);
    this.grid.replaceChildren(
      ...renderRows(model),
      this.playheadLine,
      this.guideLine,
      this.dropLine,
    );
    this.placePlayhead();
    this.order.update();
    this.updateTools();
    this.updateStatus();
    if (this.renaming !== null) {
      const input = this.grid.querySelector<HTMLInputElement>('input.tl-rename');
      input?.focus();
      input?.select();
    }
  }

  private updateTools(): void {
    const { state } = this.config;
    const { timeline, selected } = state;
    const clips = selected.unit ?? selected.clips;
    const linked = timeline.links.some(
      (link) => clips.includes(link.video) || clips.includes(link.audio),
    );
    this.buttons.get('link')!.dataset.mode = linked ? 'unlink' : 'link';
    const label = this.buttons.get('link')!.querySelector('span')!;
    label.textContent = linked && clips.length === 1 ? 'Unlink' : 'Link';
  }

  updateStatus(): void {
    const text = this.config.state.status ?? '';
    if (this.status.textContent !== text) this.status.textContent = text;
  }

  /** The playhead follows video time `ms`. */
  setPlayhead(ms: number): void {
    this.playhead = ms;
    this.placePlayhead();
  }

  private placePlayhead(): void {
    if (this.pxPerMs === 0) return;
    this.playheadLine.style.left = `${HEAD_W + AXIS_PAD + this.playhead * this.pxPerMs}px`;
  }

  // ---- Pointer --------------------------------------------------------------------------

  private release(event: PointerEvent): void {
    const drag = this.drag;
    if (drag === null) return;
    this.drag = null;
    drag.finish(event);
    this.clearDragging();
    this.dropLine.hidden = true;
    this.scrubDrag.end();
    this.render();
  }

  private clearDragging(): void {
    for (const row of this.grid.querySelectorAll<HTMLElement>('[data-dragging="true"]')) {
      row.dataset.dragging = 'false';
    }
  }

  /** Takes back the drag in progress (Esc); returns whether there was one. */
  cancel(): boolean {
    const drag = this.drag;
    this.scrubDrag.end();
    if (drag === null) return false;
    this.drag = null;
    drag.cancel();
    this.dropLine.hidden = true;
    this.clearDragging();
    this.render();
    return true;
  }

  private pointerDown(event: PointerEvent): void {
    if (event.button !== 0 || this.drag !== null) return;
    const target = event.target as HTMLElement;
    this.element.focus({ preventScroll: true });
    if (target.closest('input, [data-act], .tl-btn')) return;
    const { state } = this.config;
    const host = this.host();
    const alone = event.altKey;
    const additive = event.ctrlKey || event.metaKey;
    const flag = target.closest<HTMLElement>('[data-flag]');
    if (flag) {
      this.drag = flagDrag(host, flag.dataset.flag as 'in' | 'out');
      return;
    }
    const grip = target.closest<HTMLElement>('[data-grip]');
    if (grip) {
      const head = grip.closest<HTMLElement>('[data-track], [data-group-head]')!;
      const group = head.dataset.groupHead;
      this.startReorder(event, group ?? head.dataset.track!, group !== undefined);
      return;
    }
    const chip = target.closest<HTMLElement>('[data-join-chip]');
    if (chip) {
      this.gap = null;
      state.select({ clips: [chip.dataset.joinChip!], tracks: [], group: null, unit: null });
      return;
    }
    const unitNode = target.closest<HTMLElement>('.tl-unit');
    if (unitNode) {
      const group = unitNode.dataset.group!;
      const unit = unitsOf(state.timeline, group)[Number(unitNode.dataset.unit)];
      if (unit === undefined) return;
      this.gap = null;
      state.select({ clips: [], tracks: [], group, unit: unit.clips });
      const edge = target.closest<HTMLElement>('[data-edge]')?.dataset.edge as
        'start' | 'end' | undefined;
      this.drag =
        edge === undefined
          ? unitMoveDrag(host, event, unit)
          : unitTrimDrag(host, event, unit, edge);
      return;
    }
    const clipNode = target.closest<HTMLElement>('.tl-clip');
    if (clipNode) {
      this.clipDown(event, clipNode, additive, alone);
      return;
    }
    const gap = target.closest<HTMLElement>('[data-gap]');
    if (gap) {
      this.gap = {
        track: gap.dataset.gap!,
        start: Number(gap.dataset.gapStart),
        end: Number(gap.dataset.gapEnd),
      };
      state.select({ clips: [], tracks: [], group: null, unit: null });
      this.render();
    }
    const head = target.closest<HTMLElement>('.tl-head');
    if (head && !head.classList.contains('tl-head--ruler')) {
      this.headDown(head, additive);
      return;
    }
    // The ruler, the marker lane or the empty part of a lane: the playhead goes there.
    const lane = target.closest<HTMLElement>('.tl-lane');
    if (lane) {
      const scale = lane.dataset.lane === 'ruler' || lane.dataset.lane === 'markers';
      if (this.scrubDrag.press(this.timeAt(event.clientX))) {
        this.drag = {
          move: (ev) => this.scrubDrag.move(this.timeAt(ev.clientX), ev.buttons),
          finish: () => {
            this.scrubDrag.end();
            return false;
          },
          cancel: () => this.scrubDrag.end(),
        };
        if (!gap && !scale) {
          this.gap = null;
          if (!additive) state.select({ clips: [], tracks: [], group: null, unit: null });
        }
      }
    }
  }

  private clipDown(
    event: PointerEvent,
    node: HTMLElement,
    additive: boolean,
    alone: boolean,
  ): void {
    const { state } = this.config;
    const id = node.dataset.clip!;
    this.gap = null;
    if (this.razor) {
      const at = this.snappedTime(event.clientX, event.shiftKey);
      state.select({ clips: [id], tracks: [], group: null, unit: null });
      state.edit({ op: 'split', clips: [id], at, alone });
      return;
    }
    const edge = (event.target as HTMLElement).closest<HTMLElement>('[data-edge]')?.dataset.edge as
      'start' | 'end' | undefined;
    const current = state.selected.clips;
    let clips: string[];
    if (additive) {
      clips = current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id];
      state.select({ clips, tracks: [], group: null, unit: null });
      if (!clips.includes(id)) return;
    } else if (current.includes(id) && current.length > 1 && edge === undefined) {
      clips = [...current];
    } else {
      clips = [id];
      state.select({ clips, tracks: [], group: null, unit: null });
    }
    const host = this.host();
    const place = clipPlaces(state.timeline).get(id)?.clip;
    if (place === undefined) return;
    if (edge !== undefined) {
      const length = clipDuration(place, state.timeline.clockRate);
      const from = edge === 'start' ? place.start : place.start + length;
      this.drag = trimDrag(host, event, [id], edge, from, true, alone);
      return;
    }
    this.drag = moveDrag(host, event, id, clips, alone, true);
  }

  /** The time at a pointer, snapped to what is near unless Shift is held. */
  private snappedTime(clientX: number, shift: boolean): number {
    let at = this.timeAt(clientX);
    this.showGuide(null);
    at = onFrame(at, this.config.frameMs());
    return shift ? at : at;
  }

  private headDown(head: HTMLElement, additive: boolean): void {
    const { state } = this.config;
    this.gap = null;
    const track = head.dataset.track;
    const group = head.dataset.groupHead;
    if (track !== undefined) {
      const tracks = state.selected.tracks;
      const next = additive
        ? tracks.includes(track)
          ? tracks.filter((entry) => entry !== track)
          : [...tracks, track]
        : [track];
      state.select({ clips: [], tracks: next, group: null, unit: null });
    } else if (group !== undefined) {
      state.select({ clips: [], tracks: [], group, unit: null });
    }
  }

  // ---- Reordering the track list --------------------------------------------------------

  private startReorder(event: PointerEvent, id: string, isGroup: boolean): void {
    this.drag = reorderDrag(
      { state: this.config.state, grid: this.grid, dropLine: this.dropLine },
      event,
      id,
      isGroup,
    );
  }

  // ---- Clicks, renaming and fields ------------------------------------------------------

  private click(event: MouseEvent): void {
    const button = (event.target as HTMLElement).closest<HTMLElement>('[data-act]');
    if (button === null || button.dataset.act === undefined) return;
    if (button.dataset.act === 'solo' && button.dataset.track) {
      const track = button.dataset.track;
      if (!this.solo.delete(track)) this.solo.add(track);
      this.render();
      return;
    }
    headAction(this.config.state, button);
  }

  private doubleClick(event: MouseEvent): void {
    const target = event.target as HTMLElement;
    const name = target.closest<HTMLElement>('[data-act^="rename"]');
    if (name === null) return;
    const head = name.closest<HTMLElement>('[data-track], [data-group-head]')!;
    this.renaming = head.dataset.track ?? head.dataset.groupHead ?? null;
    this.render();
  }

  private finishRename(input: HTMLInputElement, keep: boolean): void {
    const id = this.renaming;
    this.renaming = null;
    if (id !== null && keep) {
      const { state } = this.config;
      const name = input.value.trim();
      const isGroup = state.timeline.groups.some((group) => group.id === id);
      if (isGroup && name !== '') state.edit({ op: 'setGroup', group: id, patch: { name } });
      else if (!isGroup) state.edit({ op: 'setTrack', track: id, patch: { name } });
    }
    this.render();
  }

  private renameKey(event: KeyboardEvent): void {
    const input = event.target as HTMLInputElement;
    if (!input.classList?.contains('tl-rename')) return;
    event.stopPropagation();
    if (event.key === 'Enter') this.finishRename(input, true);
    else if (event.key === 'Escape') this.finishRename(input, false);
  }

  private renameBlur(event: FocusEvent): void {
    const input = event.target as HTMLInputElement;
    if (this.renaming !== null && input.classList?.contains('tl-rename'))
      this.finishRename(input, true);
  }

  private fieldChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.dataset.field !== 'track-volume') return;
    const value = Number(input.value);
    const track = input.dataset.track!;
    if (!Number.isFinite(value)) {
      this.render();
      return;
    }
    this.config.state.edit({
      op: 'setTrack',
      track,
      patch: { volumeDb: Math.max(-60, Math.min(12, value)) },
    });
  }

  // ---- Keys -----------------------------------------------------------------------------

  /** Runs a timeline action of a key or a button; false when the timeline does not handle it. */
  run(action: TimelineAction, alone: boolean): boolean {
    const { state } = this.config;
    switch (action.type) {
      case 'tool':
        this.setRazor(action.tool === 'razor');
        return true;
      case 'split':
        splitSelection(state, onFrame(this.playhead, this.config.frameMs()), alone);
        return true;
      case 'delete':
        if (this.gap !== null) {
          state.edit({ op: 'closeGap', track: this.gap.track, at: this.gap.start });
          this.gap = null;
        } else deleteSelection(state, action.ripple, alone);
        return true;
      case 'toggleEnabled':
        toggleEnabled(state, alone);
        return true;
      case 'nudge':
        nudgeSelection(state, action.frames, alone);
        return true;
      case 'snap':
        this.setSnap(!this.snap);
        return true;
      case 'link':
        toggleLink(state);
        return true;
      case 'group':
        groupSelection(state);
        return true;
      case 'ungroup':
        ungroupSelection(state);
        return true;
      case 'collapse':
        toggleCollapse(state);
        return true;
      case 'zoom':
        this.zoom(action.mode);
        return true;
      default:
        return false;
    }
  }

  /** Links or unlinks (the toolbar and the menu). */
  linkOrUnlink(link: boolean): void {
    if (link) linkSelection(this.config.state);
    else unlinkSelection(this.config.state);
  }

  destroy(): void {
    this.cleanup.abort();
    this.element.remove();
  }
}
