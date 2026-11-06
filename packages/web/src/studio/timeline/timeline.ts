/**
 * The studio's timeline, under the monitor: the tools, the ruler and marker lane, the track list
 * with the groups and the clips of every track in video time, the playhead, and the status line.
 * It draws the project (`view.ts`), turns pointer and key input into edits of it (`routing.ts`,
 * `pointer.ts`, `actions.ts`, `menus.ts`) and keeps what is only the timeline's own: the zoom,
 * the tool, the snapping switch and the row being renamed.
 */

import { jobElements } from '@ord/core';
import { timelineEnd } from '@ord/core/edit';
import type { PlayFacts } from '@ord/core/edit';
import {
  assetName,
  hasAsset,
  knownAssets,
  layoutAssets,
  mediaLengths,
} from '../../assets/asset-catalogue.ts';
import { el } from '../../dom.ts';
import type { TimelineAction } from '../../keys/timeline-keys.ts';
import { TimelineDrag } from '../../play/timeline-drag.ts';
import type { MarkersContent } from '../../play/timeline-markers-view.ts';
import { openContextMenu } from '../../ui/dropdown.ts';
import type { StudioState } from '../studio-state.ts';
import {
  deleteSelection,
  groupSelection,
  moveIntoSync,
  nudgeSelection,
  splitSelection,
  toggleCollapse,
  toggleEnabled,
  toggleLink,
  ungroupSelection,
} from './actions.ts';
import { AXIS_PAD, TimeAxis, clampZoom, onFrame } from './axis.ts';
import type { Reveal } from './follow.ts';
import { PlayheadView } from './playhead-view.ts';
import { AudioController } from './audio-controller.ts';
import { DrawOrderList } from './draw-order.ts';
import { attachLibraryDrop } from './library-drop.ts';
import type { LibraryDropHost } from './library-drop.ts';
import { KeyController } from './key-controller.ts';
import { headAction } from './head-actions.ts';
import { elementNames } from './labels.ts';
import { clipMenu, groupMenu, trackMenu } from './menus.ts';
import type { MenuHost } from './menus.ts';
import { SnapCache, snapAt } from './pointer.ts';
import type { Drag, PointerHost } from './pointer.ts';
import { blackRegions, multiPlayRegions, videoSpansOf, videoTimesOf } from './regions.ts';
import type { Span } from './regions.ts';
import { PointerRouter } from './routing.ts';
import { buildToolbar } from './toolbar.ts';
import type { StudioTools, Toolbar } from './toolbar.ts';
import { WaveLayer } from './wave/wave-layer.ts';
import { createWaveformStore } from './wave/wave-store.ts';
import {
  HEAD_W,
  keepRows,
  laneWidth,
  placeChildren,
  renderRows,
  rulerLane,
  setCompactRows,
} from './view.ts';
import type { LaneMarks, ViewModel } from './view-model.ts';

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
  /** What the studio adds to the toolbar (undo, redo, preview, the HUD at cuts, the video's length). */
  readonly tools: StudioTools;
  /** The tracks' height: whether they are compact, and switching it. */
  readonly density: { compact(): boolean; set(compact: boolean): void };
  /** Whether looping is on, and a click on its button. */
  readonly loop: { active(): boolean; toggle(): void };
  /** The tracks soloed changed (the preview mixes only those). */
  soloChanged(): void;
  /** The keyframe selected or the curve shown changed (the panel draws the curve editor). */
  keysChanged(): void;
  /** Moves the playhead to video time `ms` (a jump to a keyframe). */
  seek(ms: number): void;
  /** The address of the beatmap's song (its waveform); null when the set has none. */
  readonly songUrl: string | null;
  /** What the library's items dropped on a track do (see `attachLibraryDrop`). */
  readonly drop: LibraryDropHost['drop'];
}

export class StudioTimeline {
  readonly element: HTMLElement;
  private readonly config: StudioTimelineConfig;
  private readonly scroller: HTMLElement;
  private readonly grid: HTMLElement;
  private readonly playheadView: PlayheadView;
  private readonly guideLine: HTMLElement;
  private readonly dropLine: HTMLElement;
  private readonly status: HTMLElement;
  private readonly order: DrawOrderList;
  private readonly keys: KeyController;
  private readonly audio: AudioController;
  private readonly waveStore = createWaveformStore();
  private readonly waves: WaveLayer;
  private readonly buttons: ReadonlyMap<string, HTMLButtonElement>;
  private readonly toolbar: Toolbar;
  private readonly scrubDrag: TimelineDrag;
  private readonly router: PointerRouter;
  private readonly pointer: PointerHost;
  private readonly menus: MenuHost;
  private readonly solo = new Set<string>();
  private pxPerMs = 0;
  private drag: Drag | null = null;
  private razor = false;
  private snap = true;
  private renaming: string | null = null;
  private rendering = false;
  /** The last press (time, place), for telling a double press. */
  private lastPress = { time: 0, x: -100, y: -100 };
  /** The snap targets of the razor's hover line (the project or the playhead change them). */
  private readonly hoverTargets = new SnapCache();
  /** The video times the ruler was drawn for. */
  private rulerSpan: Span = { start: 0, end: 0 };
  /** The marks of the last drawing (the snap targets read them while a drag goes on). */
  private marks: LaneMarks | null = null;
  private readonly cleanup = new AbortController();

  constructor(config: StudioTimelineConfig) {
    this.config = config;
    const { state } = config;
    this.scrubDrag = new TimelineDrag({
      scrubStart: () => config.scrub.start(),
      scrub: (ms) => config.scrub.move(ms),
      scrubEnd: () => config.scrub.end(),
    });
    this.order = new DrawOrderList(state);
    this.guideLine = el('div', { class: 'tl-guide' });
    this.guideLine.hidden = true;
    this.dropLine = el('div', { class: 'tl-dropline' });
    this.dropLine.hidden = true;
    this.grid = el('div', { class: 'tl-grid', attrs: { 'data-studio': 'lanes' } });
    this.scroller = el('div', { class: 'tl-scroll', attrs: { 'data-studio': 'timeline-scroll' } }, [
      this.grid,
    ]);
    this.playheadView = new PlayheadView(
      el('div', { class: 'tl-playhead', attrs: { 'data-studio': 'playhead' } }),
      this.scroller,
      () => this.pxPerMs,
      () => this.refreshRuler(),
    );
    this.keys = new KeyController({
      state,
      grid: this.grid,
      frameMs: () => config.frameMs(),
      playhead: () => this.playhead,
      seek: (ms) => config.seek(ms),
      timeAt: (x) => this.timeAt(x),
      beginDrag: (drag) => {
        this.drag = drag;
      },
      render: () => this.render(),
      selected: () => config.keysChanged(),
    });
    this.audio = new AudioController({
      state,
      frameMs: () => config.frameMs(),
      timeAt: (x) => this.timeAt(x),
      render: () => this.render(),
    });
    this.waves = new WaveLayer(
      this.waveStore,
      {
        songUrl: config.songUrl,
        elements: () => jobElements(state.layout, layoutAssets(state.layout, knownAssets())),
      },
      () => this.drawWaves(),
    );
    this.status = el('div', {
      class: 'tl-status',
      attrs: { 'data-studio': 'status-line', role: 'status' },
    });
    const toolbar = buildToolbar(
      {
        select: () => this.setRazor(false),
        razor: () => this.setRazor(true),
        split: () => this.run({ type: 'split' }, false),
        snap: () => this.setSnap(!this.snap),
        loop: () => config.loop.toggle(),
        link: () => toggleLink(state),
        sync: () => moveIntoSync(state),
        group: () => this.group(),
        ungroup: () => ungroupSelection(state),
        zoomOut: () => this.zoomBy(0.8),
        zoomIn: () => this.zoomBy(1.25),
        fit: () => this.fit(),
        order: () => this.toggleOrder(),
        compact: () => config.density.compact(),
        setCompact: (compact) => config.density.set(compact),
      },
      config.tools,
    );
    this.toolbar = toolbar;
    this.buttons = toolbar.buttons;
    this.element = el(
      'section',
      {
        class: 'studio-panel studio-tl',
        attrs: { 'data-studio': 'timeline', tabindex: '0', 'aria-label': 'Timeline' },
      },
      [
        el('div', { class: 'studio-panel__head' }, [
          el('span', { class: 'studio-panel__title', text: 'Timeline' }),
          toolbar.element,
        ]),
        this.scroller,
        this.order.element,
        this.status,
      ],
    );
    this.pointer = {
      state,
      frameMs: () => config.frameMs(),
      facts: () => config.facts(),
      pxPerMs: () => this.pxPerMs,
      snapping: () => this.snap,
      playhead: () => this.playhead,
      markers: () => this.marks?.misses ?? [],
      timeAt: (x) => this.timeAt(x),
      laneAt: (y, kind) => this.laneAt(y, kind),
      guide: (ms) => this.showGuide(ms),
    };
    this.router = new PointerRouter({
      state,
      grid: this.grid,
      dropLine: this.dropLine,
      scrub: this.scrubDrag,
      pointer: this.pointer,
      razor: () => this.razor,
      focus: () => this.element.focus({ preventScroll: true }),
      keys: this.keys,
      audio: this.audio,
      setDrag: (drag) => {
        this.drag = drag;
      },
    });
    this.menus = {
      state,
      split: (alone) => splitSelection(state, onFrame(this.playhead, config.frameMs()), alone),
      rename: (id) => this.rename(id),
      drawOrder: () => this.toggleOrder(true),
    };
    const signal = this.cleanup.signal;
    const detach = attachLibraryDrop(this.grid, {
      timeAt: (x) => onFrame(this.timeAt(x), config.frameMs()),
      laneAt: (y, kind) => this.laneAt(y, kind),
      drop: (item, target) => config.drop(item, target),
    });
    signal.addEventListener('abort', detach);
    this.grid.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || this.drag !== null) return;
      // A double press adds a keyframe or a volume point. It is told from the presses (not the
      // browser's double-click): the first press may draw the rows again, and a click whose
      // press node is gone is not dispatched at all.
      if (
        this.doublePress(event) &&
        (this.keys.doubleClick(event) || this.audio.doubleClick(event))
      ) {
        return;
      }
      this.router.press(event);
    });
    // The browser's own drag of a selection or an image would end a drag of ours (pointercancel).
    this.grid.addEventListener('dragstart', (event) => event.preventDefault());
    this.grid.addEventListener('pointermove', (event) => this.hoverRazor(event));
    this.grid.addEventListener('pointerleave', () => {
      if (this.drag === null) this.showGuide(null);
    });
    this.grid.addEventListener('click', (event) => this.click(event));
    this.grid.addEventListener('dblclick', (event) => this.doubleClick(event));
    this.grid.addEventListener('contextmenu', (event) => this.contextMenu(event));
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
    this.scroller.addEventListener(
      'scroll',
      () => {
        this.playheadView.onScroll();
        this.refreshRuler();
      },
      { signal, passive: true },
    );
    window.addEventListener('pointermove', (event) => this.drag?.move(event), { signal });
    window.addEventListener('pointerup', (event) => this.release(event), { signal });
    window.addEventListener('pointercancel', () => this.cancel(), { signal });
  }

  // ---- State of the view ----------------------------------------------------------------

  /** The keyframe controls: the keyframe selected and the curve editor the panel shows. */
  get keyController(): KeyController {
    return this.keys;
  }

  /** Brings the row of the track or group `id` into view. */
  reveal(id: string): void {
    const row = this.grid.querySelector(`[data-track="${id}"], [data-group-head="${id}"]`);
    row?.scrollIntoView({ block: 'nearest' });
  }

  get dragging(): boolean {
    return this.drag !== null;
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
    if (!on) this.showGuide(null);
  }

  get razorOn(): boolean {
    return this.razor;
  }

  /** The audio tracks soloed: the preview mixes only those, when any. */
  get soloed(): ReadonlySet<string> {
    return this.solo;
  }

  /** Shows whether looping is on. */
  setLoop(on: boolean): void {
    this.buttons.get('loop')!.setAttribute('aria-pressed', String(on));
  }

  private toggleOrder(open = !this.order.open): void {
    this.order.toggle(open);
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
      this.refreshRuler();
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

  /** The video time at a pointer's x. */
  private timeAt(clientX: number): number {
    const left = this.grid.getBoundingClientRect().left + HEAD_W + AXIS_PAD;
    return Math.max(0, (clientX - left) / this.pxPerMs);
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

  /** With the razor, a dashed line shows where a click would cut (snapped as the cut is). */
  private hoverRazor(event: PointerEvent): void {
    if (!this.razor || this.drag !== null) return;
    if (!(event.target as HTMLElement).closest('.tl-clip, .tl-unit')) {
      this.showGuide(null);
      return;
    }
    this.showGuide(
      snapAt(this.pointer, event.clientX, event.shiftKey, undefined, this.hoverTargets),
    );
  }

  // ---- Drawing --------------------------------------------------------------------------

  /** The misses, breaks and the failure in video time, and the black and multi-play parts. */
  private laneMarks(): LaneMarks {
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

  private model(): ViewModel {
    const { state } = this.config;
    this.marks = this.laneMarks();
    return {
      timeline: state.timeline,
      facts: this.config.facts(),
      frameMs: this.config.frameMs(),
      axis: new TimeAxis(this.pxPerMs),
      end: this.end(),
      visible: this.rulerSpan,
      elements: elementNames(state.layout),
      media: { has: hasAsset, name: assetName, lengths: mediaLengths() },
      selection: state.selected,
      renaming: this.renaming,
      marks: this.marks,
      inOut: state.project.inOut,
      solo: this.solo,
      open: this.keys.open,
      pointSel: this.audio.selection,
      keySel: this.keys.selection,
      playhead: this.playhead,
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

  /** The video times on screen now. */
  private viewSpan(): Span {
    const left = this.scroller.scrollLeft - HEAD_W - AXIS_PAD;
    const width = this.scroller.clientWidth || 1600;
    return {
      start: Math.max(0, left / this.pxPerMs),
      end: (left + width) / this.pxPerMs,
    };
  }

  /** The times the ruler is drawn for: those on screen and a screen's width on each side. */
  private drawnSpan(): Span {
    const view = this.viewSpan();
    const around = view.end - view.start;
    return { start: Math.max(0, view.start - around), end: view.end + around };
  }

  /** Draws the ruler again when it was scrolled out of the part drawn (it keeps its ticks fine). */
  private refreshRuler(): void {
    if (this.pxPerMs === 0) return;
    const view = this.viewSpan();
    if (view.start >= this.rulerSpan.start && view.end <= this.rulerSpan.end) return;
    this.rulerSpan = this.drawnSpan();
    // Only the ticks are replaced: the lane itself stays (a press or a measurement of it must not
    // meet a detached one), and so do the In and Out flags and the band that are drawn in it.
    const lane = this.grid.querySelector('.tl-ruler');
    if (lane === null) return;
    for (const tick of lane.querySelectorAll(':scope > .tl-tick')) tick.remove();
    lane.prepend(...rulerLane(new TimeAxis(this.pxPerMs), this.rulerSpan).children);
    // The waveforms cover the same part: drawn again for the new one.
    this.drawWaves();
  }

  /** Draws the waveforms of the audio clips for the part of the timeline near the screen. */
  private drawWaves(): void {
    if (this.pxPerMs === 0) return;
    this.waves.draw(this.grid, this.config.state.timeline, this.pxPerMs, this.rulerSpan);
  }

  private render(): void {
    // The tracks' height as the user chose it (see the toolbar's menu).
    const compact = this.config.density.compact();
    setCompactRows(compact);
    this.element.dataset.density = compact ? 'compact' : 'regular';
    this.rulerSpan = this.drawnSpan();
    this.audio.refresh();
    const model = this.model();
    this.grid.style.width = `${HEAD_W + laneWidth(model)}px`;
    this.grid.dataset.pxPerMs = String(this.pxPerMs);
    // Replacing the rows blurs a name field being typed in; that is no end of the rename.
    this.rendering = true;
    this.hoverTargets.clear();
    const rows = renderRows(model);
    keepRows(rows, this.grid);
    placeChildren(this.grid, [...rows, this.playheadView.line, this.guideLine, this.dropLine]);
    this.rendering = false;
    this.playheadView.place();
    this.order.update();
    this.updateTools();
    this.updateStatus();
    this.keys.refresh();
    this.drawWaves();
    if (this.renaming !== null) {
      const input = this.grid.querySelector<HTMLInputElement>('input.tl-rename');
      if (input !== null && input !== document.activeElement) {
        input.focus();
        input.select();
      }
    }
  }

  private updateTools(): void {
    const { timeline, selected } = this.config.state;
    const clips = selected.unit ?? selected.clips;
    const linked = timeline.links.some(
      (link) => clips.includes(link.video) || clips.includes(link.audio),
    );
    const label = this.buttons.get('link')!.querySelector('span')!;
    label.textContent = linked && clips.length === 1 ? 'Unlink' : 'Link';
  }

  updateStatus(): void {
    const text = this.config.state.status ?? '';
    if (this.status.textContent !== text) this.status.textContent = text;
  }

  /** Fits the toolbar to its width (the window or a panel was resized). */
  fitToolbar(): void {
    this.toolbar.fit();
  }

  /** Draws the timeline again for another track height. */
  densityChanged(): void {
    this.render();
  }

  /**
   * The playhead moves to video time `ms`; `how` tells whether the lanes scroll to keep it in view
   * (a jump centres it, playback turns a page, a drag never scrolls).
   */
  setPlayhead(ms: number, how: Reveal = 'jump'): void {
    this.playheadView.move(ms, how);
    this.hoverTargets.clear();
    this.keys.refreshToggles();
  }

  private get playhead(): number {
    return this.playheadView.time;
  }

  // ---- Pointer --------------------------------------------------------------------------

  /** Whether `event` is the second press of a double press (quick, and in nearly the same place). */
  private doublePress(event: PointerEvent): boolean {
    const last = this.lastPress;
    const now = { time: event.timeStamp, x: event.clientX, y: event.clientY };
    this.lastPress = now;
    const near = Math.hypot(now.x - last.x, now.y - last.y) <= 5;
    if (!near || now.time - last.time > 450) return false;
    // A third press is the start of a new pair.
    this.lastPress = { time: 0, x: -100, y: -100 };
    return true;
  }

  private release(event: PointerEvent): void {
    const drag = this.drag;
    if (drag === null) return;
    this.drag = null;
    drag.finish(event);
    this.afterDrag();
    this.scrubDrag.end();
    this.render();
  }

  private afterDrag(): void {
    this.dropLine.hidden = true;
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
    this.afterDrag();
    this.render();
    return true;
  }

  private contextMenu(event: MouseEvent): void {
    const target = event.target as HTMLElement;
    const clip = target.closest<HTMLElement>('[data-clip]');
    const group = target.closest<HTMLElement>('[data-group-head]');
    const head = target.closest<HTMLElement>('.tl-head[data-track]');
    const key = target.closest<HTMLElement>('.tl-key');
    const items = key
      ? this.keys.menu(key)
      : clip
        ? clipMenu(this.menus, clip.dataset.clip!)
        : group
          ? groupMenu(this.menus, group.dataset.groupHead!)
          : head
            ? trackMenu(this.menus, head.dataset.track!)
            : null;
    if (items === null) return;
    event.preventDefault();
    openContextMenu(items, event.clientX, event.clientY, this.element);
  }

  // ---- Clicks, renaming and fields ------------------------------------------------------

  private click(event: MouseEvent): void {
    const button = (event.target as HTMLElement).closest<HTMLElement>('[data-act]');
    if (button === null || button.dataset.act === undefined) return;
    if (this.keys.click(button)) return;
    if (button.dataset.act === 'solo' && button.dataset.track) {
      const track = button.dataset.track;
      if (!this.solo.delete(track)) this.solo.add(track);
      this.config.soloChanged();
      this.render();
      return;
    }
    headAction(this.config.state, button);
  }

  private doubleClick(event: MouseEvent): void {
    const name = (event.target as HTMLElement).closest<HTMLElement>('[data-act^="rename"]');
    if (name === null) return;
    const head = name.closest<HTMLElement>('[data-track], [data-group-head]')!;
    this.rename(head.dataset.track ?? head.dataset.groupHead!);
  }

  /** Starts typing the name of the track or group `id`. */
  private rename(id: string): void {
    this.renaming = id;
    this.render();
  }

  private finishRename(input: HTMLInputElement, keep: boolean): void {
    const id = this.renaming;
    this.renaming = null;
    if (id !== null && keep) {
      const { state } = this.config;
      const name = input.value.trim();
      const group = state.timeline.groups.find((entry) => entry.id === id);
      const track = [...state.timeline.video, ...state.timeline.audio].find(
        (entry) => entry.id === id,
      );
      const current = (group ?? track)?.name;
      // An unchanged name is no edit (it would only say that there is nothing to change).
      if (current !== undefined && name !== current) {
        if (group !== undefined && name !== '') {
          state.edit({ op: 'setGroup', group: id, patch: { name } });
        } else if (group === undefined) {
          state.edit({ op: 'setTrack', track: id, patch: { name } });
        }
      }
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
    if (!this.rendering && this.renaming !== null && input.classList?.contains('tl-rename')) {
      this.finishRename(input, true);
    }
  }

  private fieldChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.dataset.field !== 'track-volume') return;
    const value = Number(input.value);
    if (!Number.isFinite(value)) {
      this.render();
      return;
    }
    this.config.state.edit({
      op: 'setTrack',
      track: input.dataset.track!,
      patch: { volumeDb: Math.max(-60, Math.min(12, value)) },
    });
  }

  // ---- Keys -----------------------------------------------------------------------------

  /** Groups the selected tracks; the new group's name is typed at once. */
  private group(): void {
    const id = groupSelection(this.config.state);
    if (id !== null) this.rename(id);
  }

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
      case 'delete': {
        if (this.keys.deleteSelected() || this.audio.deleteSelected()) return true;
        const gap = state.selected.gap;
        if (gap !== null) state.edit({ op: 'closeGap', track: gap.track, at: gap.start });
        else deleteSelection(state, action.ripple, alone);
        return true;
      }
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
        this.group();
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

  destroy(): void {
    this.waveStore.dispose();
    this.cleanup.abort();
    this.element.remove();
  }
}
