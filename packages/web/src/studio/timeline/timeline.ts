/**
 * The studio's timeline, under the monitor: the tools, the ruler and marker lane, the track list
 * with the groups and the clips of every track in video time, the playhead, and the status line.
 * It draws the project (`view.ts`), turns pointer and key input into edits of it (`routing.ts`,
 * `pointer.ts`, `actions.ts`, `menus.ts`) and keeps what is only the timeline's own: the zoom,
 * the tool, the snapping switch and the row being renamed.
 */

import type { CardPlaceJudge } from '@ord/core';
import { clipPlaces, timelineEnd } from '@ord/core/edit';
import type { PlayFacts } from '@ord/core/edit';
import { assetName, hasAsset, linkStatus, mediaLengths } from '../../assets/asset-catalogue.ts';
import { drawnSceneTiming } from '../../scenes/drawn-timing.ts';
import type { TimelineAction } from '../../keys/timeline-keys.ts';
import type { TimelineDrag } from '../../ui/timeline-drag.ts';
import type { MarkersContent } from '../../playback/timeline-markers.ts';
import { openContextMenu } from '../../ui/dropdown.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { linkKeyUnlinks } from './actions.ts';
import { runAction } from './run-action.ts';
import { AXIS_PAD, TimeAxis, clampZoom, zoomRange } from './axis.ts';
import { CutLines } from './cut-lines.ts';
import type { Reveal } from './follow.ts';
import type { PanelTabs, PanelView } from './panel-tabs.ts';
import type { PlayheadView } from './playhead-view.ts';
import type { AudioController } from './audio-controller.ts';
import type { KeyController } from './key-controller.ts';
import { headAction } from './head-actions.ts';
import type { Renaming } from './renaming.ts';
import { menuFor } from './menus.ts';
import { followingClips, movingClips, timelineRows } from './model.ts';
import type { MenuHost } from './menus.ts';
import { SnapCache, snapAt } from './pointer.ts';
import type { Drag, PointerHost } from './pointer.ts';
import { blackRegions, multiPlayRegions, videoSpansOf, videoTimesOf } from './regions.ts';
import type { Span } from './regions.ts';
import type { PointerRouter } from './routing.ts';
import { buildTimeline } from './build-timeline.ts';
import type { StudioTools, Toolbar } from './toolbar.ts';
import { drawnSpanOf, viewSpanOf } from './view-span.ts';
import type { ScrollerWidth } from './scroller-width.ts';
import type { WaveLayer } from './wave/wave-layer.ts';
import type { createWaveformStore } from './wave/wave-store.ts';
import {
  HEAD_W,
  groupsMarked,
  keepRows,
  laneWidth,
  placeChildren,
  renderRows,
  rulerLane,
  setCompactRows,
} from './view.ts';
import type { LaneMarks, ViewModel } from './view-model.ts';
import { dropSiteAt } from './drop-site.ts';
import type { DropSite } from './drop-site.ts';
import type { PendingBlockView } from './pending-view.ts';
import { type MarkerKindsPref, MarkerLaneControl } from './marker-lane-control.ts';
import { focusShown, scrollToKeep } from './timeline-view.ts';
import type { TimelineViewState } from './timeline-view.ts';

export interface StudioTimelineConfig {
  readonly state: StudioState;
  /** The play's facts now (the edits read them). */
  facts(): PlayFacts;
  /** Whether a card draws the play's place, from the play's data as the preview has it now (its board mark follows). */
  cardPlaces(): CardPlaceJudge | undefined;
  /** The project's frame length, ms. */
  frameMs(): number;
  readonly markers: MarkersContent;
  /** The beatmap's breaks, beatmap ms. */
  readonly breaks: readonly { readonly start: number; readonly end: number }[];
  /** A click or drag on the ruler moves the playhead (video ms). */
  readonly scrub: { start(): void; move(ms: number): void; end(): void };
  /** What the studio adds to the toolbar (undo, redo, preview, the video's length). */
  readonly tools: StudioTools;
  readonly markerKinds: MarkerKindsPref;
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
  /** Shows the file `sha256` selected in the project's Media list (a clip's "Reveal in Media"). */
  revealMedia(sha256: string): void;
  /** The address of the beatmap's song (its waveform); null when the set has none. */
  readonly songUrl: string | null;
  /** The places held for files that are being imported, to be drawn on the tracks. */
  pending(): readonly PendingBlockView[];
  /** The mixer that takes the panel's area in its Mixer tab, the tab the panel starts on, and a switch of tab. */
  readonly mixer: {
    readonly element: HTMLElement;
    readonly initial: PanelView;
    changed(view: PanelView): void;
  };
}

export class StudioTimeline {
  readonly element: HTMLElement;
  private readonly config: StudioTimelineConfig;
  private readonly scroller: HTMLElement;
  private readonly scrollerWidth: ScrollerWidth;
  private readonly grid: HTMLElement;
  private readonly playheadView: PlayheadView;
  private readonly guideLine: HTMLElement;
  private readonly dropLine: HTMLElement;
  private readonly status: HTMLElement;
  private readonly keys: KeyController;
  private readonly audio: AudioController;
  private readonly waveStore: ReturnType<typeof createWaveformStore>;
  private readonly waves: WaveLayer;
  private readonly buttons: ReadonlyMap<string, HTMLButtonElement>;
  private readonly toolbar: Toolbar;
  private readonly tabs: PanelTabs;
  private readonly scrubDrag: TimelineDrag;
  private readonly router: PointerRouter;
  private readonly pointer: PointerHost;
  private readonly menus: MenuHost;
  private readonly solo = new Set<string>();
  private pxPerMs = 0;
  private drag: Drag | null = null;
  private razor = false;
  private snap = true;
  private readonly renaming: Renaming;
  private rendering = false;
  /** Whether a transition is being dragged over the lanes (the drop zones are drawn). */
  private zones = false;
  /** The snap targets of the razor's hover line (the project or the playhead change them). */
  private readonly hoverTargets = new SnapCache();
  /** The line across the unlocked tracks the razor shows with Shift. */
  private readonly cutLines = new CutLines();
  /** Where the pointer last was over the grid (Shift going down or up redraws the razor's line). */
  private lastHover: { x: number; target: HTMLElement } | null = null;
  /** The video times the ruler was drawn for. */
  private rulerSpan: Span = { start: 0, end: 0 };
  /** The group whose row the pointer is over: its headers and lanes are marked. */
  private hotGroup: string | null = null;
  /** The marks of the last drawing (the snap targets read them while a drag goes on). */
  private marks: LaneMarks | null = null;
  private readonly markerLane: MarkerLaneControl;
  private readonly cleanup: AbortController;

  constructor(config: StudioTimelineConfig) {
    this.config = config;
    this.markerLane = new MarkerLaneControl({
      markerKinds: config.markerKinds,
      markers: () => config.markers.markers,
      timeline: () => config.state.timeline,
      seek: (ms) => config.seek(ms),
      changed: () => this.render(),
      say: (message) => config.state.say(message),
    });
    const parts = buildTimeline(config, {
      pxPerMs: () => this.pxPerMs,
      snapping: () => this.snap,
      razor: () => this.razor,
      playhead: () => this.playhead,
      rendering: () => this.rendering,
      marks: () => this.marks,
      drag: () => this.drag,
      setDrag: (drag) => {
        this.drag = drag;
      },
      render: () => this.render(),
      showZones: (on) => {
        this.zones = on;
        this.render();
      },
      refreshRuler: () => this.refreshRuler(),
      drawWaves: () => this.drawWaves(),
      viewChanged: (view) => this.viewChanged(view),
      timeAt: (x) => this.timeAt(x),
      laneAt: (y, kind) => this.laneAt(y, kind),
      showGuide: (ms) => this.showGuide(ms),
      setRazor: (on) => this.setRazor(on),
      setSnap: (on) => this.setSnap(on),
      run: (action, alone) => this.run(action, alone),
      zoomBy: (factor, anchorClientX) => this.zoomBy(factor, anchorClientX),
      fit: () => this.fit(),
      hoverRazor: (event) => this.hoverRazor(event),
      click: (event) => this.click(event),
      contextMenu: (event) => this.contextMenu(event),
      release: (event) => this.release(event),
      cancel: () => this.cancel(),
    });
    this.scrubDrag = parts.scrubDrag;
    this.guideLine = parts.guideLine;
    this.dropLine = parts.dropLine;
    this.grid = parts.grid;
    this.scroller = parts.scroller;
    this.scrollerWidth = parts.width;
    this.playheadView = parts.playheadView;
    this.keys = parts.keys;
    this.audio = parts.audio;
    this.waves = parts.waves;
    this.status = parts.status;
    this.toolbar = parts.toolbar;
    this.buttons = parts.buttons;
    this.tabs = parts.tabs;
    this.element = parts.element;
    this.renaming = parts.renaming;
    this.pointer = parts.pointer;
    this.router = parts.router;
    this.menus = parts.menus;
    this.waveStore = parts.waveStore;
    this.cleanup = parts.cleanup;
    // Shift going down or up changes what the razor's line crosses, with the pointer still.
    const shiftChanged = (event: KeyboardEvent): void => {
      if (event.key === 'Shift') this.drawRazorLine(event.type === 'keydown');
    };
    window.addEventListener('keydown', shiftChanged, { signal: this.cleanup.signal });
    window.addEventListener('keyup', shiftChanged, { signal: this.cleanup.signal });
    this.grid.addEventListener(
      'pointerleave',
      () => {
        this.lastHover = null;
        this.setHotGroup(null);
      },
      { signal: this.cleanup.signal },
    );
    this.grid.addEventListener(
      'pointerover',
      (event) => {
        const target = event.target as HTMLElement;
        const row = target.closest<HTMLElement>('.tl-row');
        // The group is marked where a press selects it: its header and its summary bar. The
        // empty part of its row is empty space, where a press moves the playhead.
        const selects = target.closest('.tl-gspan, [data-group-head]') !== null;
        this.setHotGroup(row?.dataset.row === 'group' && selects ? (row.dataset.id ?? null) : null);
      },
      { signal: this.cleanup.signal },
    );
  }

  /**
   * Marks the group whose row is under the pointer (not while a drag goes on). The rows are only
   * given another attribute: drawing them again would take them out from under the pointer.
   */
  private setHotGroup(group: string | null): void {
    if (group === this.hotGroup || this.drag !== null) return;
    this.hotGroup = group;
    const { state } = this.config;
    const entries = timelineRows(state.timeline, this.keys.open);
    const on = groupsMarked(entries, state.selected.clips, movingClips(state), group);
    for (const node of this.grid.querySelectorAll<HTMLElement>('[data-group-on]')) {
      const id = node.dataset.row === 'group' ? node.dataset.id : node.dataset.groupOf;
      if (id) node.dataset.groupOn = String(on.has(id));
    }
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

  // ---- Remembering the view across a reload ---------------------------------------------

  /** Where the thing the user works on is: the clip selected last, else the playhead (video ms). */
  private focusStart(id: string | undefined): number {
    const place = id === undefined ? undefined : clipPlaces(this.config.state.timeline).get(id);
    return place?.clip.start ?? this.playhead;
  }

  /** What the view shows now, to be put back by {@link restoreView} on a timeline made again. */
  captureView(): TimelineViewState {
    const id = this.config.state.selected.clips.at(-1);
    return {
      zoom: this.pxPerMs,
      scrollLeft: this.scroller.scrollLeft,
      scrollTop: this.scroller.scrollTop,
      panel: this.view,
      openKeys: [...this.keys.open],
      keys: this.keys.selection,
      point: this.audio.selection,
      solo: [...this.solo],
      // What was in view stays in view when the time line is laid out again (see `restoreView`).
      keep:
        this.pxPerMs === 0 || !focusShown(this.grid, this.scroller, this.playheadView.line, id)
          ? null
          : id === undefined
            ? { playhead: true }
            : { clip: id },
    };
  }

  /**
   * Puts `view` back: the zoom (kept within what the video allows), the scroll, the open keyframe
   * rows, the selected keyframe and point (a selection the project no longer has is dropped by
   * the next drawing) and the tab. Skip intro or an Auto mod can lay the time line out again, so
   * that the same scroll shows other things: what the old scroll showed of the clip selected last
   * (else the playhead) is then brought back into view. False when the lanes have no width yet.
   */
  restoreView(view: TimelineViewState): boolean {
    if (this.pxPerMs === 0) this.update();
    if (this.pxPerMs === 0) return false;
    this.keys.open.clear();
    for (const id of view.openKeys) this.keys.open.add(id);
    this.keys.selection = view.keys;
    this.audio.selection = view.point;
    const audio = new Set(this.config.state.timeline.audio.map((entry) => entry.id));
    this.solo.clear();
    for (const id of view.solo) if (audio.has(id)) this.solo.add(id);
    if (this.solo.size > 0) this.config.soloChanged();
    this.pxPerMs = clampZoom(view.zoom, this.zoomLimits());
    this.render();
    this.scroller.scrollLeft = view.scrollLeft;
    this.scroller.scrollTop = view.scrollTop;
    if (view.keep !== null) {
      const id = 'clip' in view.keep ? view.keep.clip : undefined;
      const left = scrollToKeep(this.focusStart(id), this.pxPerMs, {
        scrollLeft: this.scroller.scrollLeft,
        width: this.width(),
      });
      if (left !== null) this.scroller.scrollLeft = left;
    }
    this.playheadView.place();
    this.refreshRuler();
    this.tabs.set(view.panel);
    return true;
  }

  /** The audio tracks soloed: the preview mixes only those, when any. */
  get soloed(): ReadonlySet<string> {
    return this.solo;
  }

  /** Solos the audio track `track`, or takes it out of the solo (a track header's S and the mixer's). */
  toggleSolo(track: string): void {
    if (!this.solo.delete(track)) this.solo.add(track);
    this.config.soloChanged();
    this.render();
  }

  /** The tab the panel shows. */
  get view(): PanelView {
    return this.tabs.view;
  }

  /** Shows the Timeline or the Mixer tab. */
  setView(view: PanelView): void {
    this.tabs.set(view);
  }

  private viewChanged(view: PanelView): void {
    this.element.dataset.view = view;
    if (view === 'timeline') {
      this.update();
      this.fitToolbar();
    }
    this.config.mixer.changed(view);
  }

  /** Shows whether looping is on. */
  setLoop(on: boolean): void {
    this.buttons.get('loop')!.setAttribute('aria-pressed', String(on));
  }

  private end(): number {
    return timelineEnd(this.config.state.timeline);
  }

  /** The scroller's width, px (`ScrollerWidth.read`: the observer's report is trusted only during a drag). */
  private readonly width = (): number => this.scrollerWidth.read(this.drag !== null);

  /**
   * The width of the lanes the whole video is fitted in, px (`TimeAxis.fit` leaves the padding
   * at both ends). The first zoom, Fit and the lowest zoom all use it.
   */
  private fitWidth(): number {
    return Math.max(200, this.width() - HEAD_W);
  }

  /** The zooms the video allows: any length of video can be fitted whole. */
  private zoomLimits(): { min: number; max: number } {
    return zoomRange(Math.max(this.end(), 5000), this.fitWidth());
  }

  /** The zoom that shows the whole video, scrolled to its start. */
  fit(): void {
    this.setZoom(TimeAxis.fit(Math.max(this.end(), 5000), this.fitWidth()));
    this.scroller.scrollLeft = 0;
    this.refreshRuler();
  }

  private setZoom(pxPerMs: number, anchorClientX?: number): void {
    const next = clampZoom(pxPerMs, this.zoomLimits());
    if (next === this.pxPerMs) return;
    const before = anchorClientX === undefined ? null : this.timeAt(anchorClientX);
    this.pxPerMs = next;
    this.render();
    if (before !== null && anchorClientX !== undefined) {
      // Keep the time under the anchor where it was.
      const gridLeft = this.grid.getBoundingClientRect().left + HEAD_W + AXIS_PAD;
      this.scroller.scrollLeft += gridLeft + before * next - anchorClientX;
      // Drawn at the new zoom before the lanes were scrolled, the line may have been hidden as out
      // of view: it is put right now, not when the scroll event comes a frame later.
      this.playheadView.place();
      this.refreshRuler();
    }
  }

  /**
   * Zooms by `factor` around `anchorClientX` (the pointer, for the wheel); without it, around the
   * playhead, or the middle of the lanes shown when the playhead is out of them (the toolbar and
   * the shortcuts). Zooming from the toolbar also resumes the following of the playhead that
   * scrolling by hand paused.
   */
  private zoomBy(factor: number, anchorClientX?: number): void {
    if (anchorClientX === undefined) {
      this.setZoom(this.pxPerMs * factor, this.playheadView.anchorX());
      this.playheadView.resumeFollowing();
    } else {
      this.setZoom(this.pxPerMs * factor, anchorClientX);
    }
  }

  /** Disables Zoom in and Zoom out at the highest and lowest zoom. */
  private updateZoomButtons(): void {
    const { min, max } = this.zoomLimits();
    const set = (name: string, disabled: boolean): void => {
      const button = this.buttons.get(name);
      if (button !== undefined && button.disabled !== disabled) button.disabled = disabled;
    };
    // Equal within a rounding: the zoom reached the limit by clamping.
    set('zoom-in', this.pxPerMs >= max - 1e-9);
    set('zoom-out', this.pxPerMs <= min + 1e-12);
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

  /** Where files dragged over the timeline at a pointer's place would go; null before the timeline is drawn. */
  dropSite(clientX: number, clientY: number): DropSite | null {
    if (this.pxPerMs === 0) return null;
    return dropSiteAt(this.grid, this.pxPerMs, this.config.frameMs(), clientX, clientY);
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
    if (ms === null) this.cutLines.hide();
  }

  /**
   * With the razor, a line shows where a click would cut (snapped as the cut is): across the clip
   * under the pointer, or, with Shift, across every unlocked track.
   */
  private hoverRazor(event: PointerEvent): void {
    this.lastHover = { x: event.clientX, target: event.target as HTMLElement };
    this.drawRazorLine(event.shiftKey);
  }

  /** Draws the razor's line for the last place the pointer was at; `all`: Shift is held. */
  private drawRazorLine(all: boolean): void {
    const hover = this.lastHover;
    if (!this.razor || this.drag !== null || hover === null) return;
    const lanes = hover.target.closest('.tl-lane[data-lane-kind]') !== null;
    if (all ? !lanes : hover.target.closest('.tl-clip, .tl-gspan') === null) {
      this.showGuide(null);
      return;
    }
    const ms = snapAt(this.pointer, hover.x, false, undefined, this.hoverTargets);
    if (!all) {
      this.cutLines.hide();
      this.showGuide(ms);
      return;
    }
    this.guideLine.hidden = true;
    this.cutLines.show(this.grid, HEAD_W + AXIS_PAD + ms * this.pxPerMs);
  }

  // ---- Drawing --------------------------------------------------------------------------

  /** Moves the playhead to the next (1) or previous (-1) marker shown; false when none. */
  jumpToMarker = (direction: 1 | -1): boolean => this.markerLane.jump(this.playhead, direction);

  /** The misses, breaks and the failure in video time, and the black and multi-play parts. */
  private laneMarks(): LaneMarks {
    const { timeline } = this.config.state;
    const { markers, breaks } = this.config;
    return {
      ...this.markerLane.marks(),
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
      sceneTiming: (clip) => drawnSceneTiming(clip),
      drawsPlace: this.config.cardPlaces(),
      media: {
        has: hasAsset,
        changed: (sha256) => linkStatus(sha256)?.state === 'changed',
        name: assetName,
        lengths: mediaLengths(),
      },
      selection: state.selected,
      follow: followingClips(state.timeline, state.selected.clips, this.drag),
      moving: movingClips(state),
      hotGroup: this.hotGroup,
      renaming: this.renaming.id,
      marks: this.marks,
      inOut: state.project.inOut,
      solo: this.solo,
      zones: this.zones,
      pending: this.config.pending(),
      open: this.keys.open,
      pointSel: this.audio.selection,
      keySel: this.keys.selection,
      playhead: this.playhead,
    };
  }

  /** Draws the timeline again for the project and the selection. */
  update(): void {
    if (this.pxPerMs === 0) {
      if (this.width() === 0) return;
      this.pxPerMs = TimeAxis.fit(Math.max(this.end(), 5000), this.fitWidth());
    } else {
      // A video that got shorter raises the lowest zoom: the lanes are not left below it, and
      // the view stays on the playhead as a zoom from the toolbar keeps it.
      const limited = clampZoom(this.pxPerMs, this.zoomLimits());
      if (limited !== this.pxPerMs) {
        this.setZoom(limited, this.playheadView.anchorX());
        return;
      }
    }
    this.render();
  }

  /** Draws the ruler again when it was scrolled out of the part drawn (it keeps its ticks fine). */
  private refreshRuler(): void {
    if (this.pxPerMs === 0) return;
    const view = viewSpanOf(this.scroller, this.width(), this.pxPerMs);
    if (view.start >= this.rulerSpan.start && view.end <= this.rulerSpan.end) return;
    this.rulerSpan = drawnSpanOf(view);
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
    // While a drag goes on, every move draws again: the canvases of clips it does not change stay.
    this.waves.draw(
      this.grid,
      this.config.state.timeline,
      this.pxPerMs,
      this.rulerSpan,
      this.drag !== null,
    );
  }

  private render(): void {
    // The tracks' height as the user chose it (see the toolbar's menu).
    const compact = this.config.density.compact();
    setCompactRows(compact);
    this.element.dataset.density = compact ? 'compact' : 'regular';
    const scrollLeft = this.scroller.scrollLeft;
    this.rulerSpan = drawnSpanOf(viewSpanOf({ scrollLeft }, this.width(), this.pxPerMs));
    this.audio.refresh();
    const model = this.model();
    this.grid.style.width = `${HEAD_W + laneWidth(model)}px`;
    this.grid.dataset.pxPerMs = String(this.pxPerMs);
    // Replacing the rows blurs a name field being typed in; that is no end of the rename.
    this.rendering = true;
    this.hoverTargets.clear();
    const rows = renderRows(model);
    keepRows(rows, this.grid);
    placeChildren(this.grid, [
      ...rows,
      this.playheadView.line,
      this.guideLine,
      this.cutLines.element,
      this.dropLine,
    ]);
    this.rendering = false;
    this.playheadView.place(scrollLeft);
    this.updateTools();
    this.updateZoomButtons();
    this.updateStatus();
    this.keys.refresh();
    this.drawWaves();
    if (this.renaming.id !== null) {
      const input = this.grid.querySelector<HTMLInputElement>('input.tl-rename');
      if (input !== null && input !== document.activeElement) {
        input.focus();
        input.select();
      }
    }
  }

  private updateTools(): void {
    const { selected } = this.config.state;
    const clips = selected.clips;
    // Ctrl+L unlinks only when every selected clip is linked, and links otherwise.
    const linked = linkKeyUnlinks(this.config.state, clips);
    const label = this.buttons.get('link')!.querySelector('span')!;
    label.textContent = linked ? 'Unlink' : 'Link';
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
    const key = target.closest<HTMLElement>('.tl-key');
    const clip = key ? null : target.closest<HTMLElement>('[data-clip]');
    // A video clip's menu needs its file's sound tracks, which may take a moment to read.
    const waiting = clip === null ? null : this.menus.prepare(clip.dataset.clip!);
    if (waiting !== null) {
      event.preventDefault();
      const { clientX, clientY, altKey } = event;
      void waiting.then(() => {
        const items = menuFor(this.menus, target, altKey);
        if (items !== null) openContextMenu(items, clientX, clientY, this.element);
      });
      return;
    }
    const items = key ? this.keys.menu(key) : menuFor(this.menus, target, event.altKey);
    if (items === null) return;
    event.preventDefault();
    openContextMenu(items, event.clientX, event.clientY, this.element);
  }

  // ---- Clicks ---------------------------------------------------------------------------

  private click(event: MouseEvent): void {
    const button = (event.target as HTMLElement).closest<HTMLElement>('[data-act]');
    if (button === null || button.dataset.act === undefined) return;
    if (this.keys.click(button)) return;
    if (this.markerLane.click(button, this.playhead)) return;
    if (button.dataset.act === 'solo' && button.dataset.track) {
      this.toggleSolo(button.dataset.track);
      return;
    }
    headAction(this.config.state, button);
  }

  // ---- Keys -----------------------------------------------------------------------------

  /** Runs a timeline action of a key or a button; false when the timeline does not handle it. */
  run(action: TimelineAction, alone: boolean): boolean {
    return runAction(
      {
        state: this.config.state,
        view: this.view,
        playhead: this.playhead,
        frameMs: () => this.config.frameMs(),
        setRazor: (on) => this.setRazor(on),
        toggleSnap: () => this.setSnap(!this.snap),
        zoom: (mode) => this.zoom(mode),
        deleteSelectedKeys: () => this.keys.deleteSelected() || this.audio.deleteSelected(),
        startRenaming: (id) => this.renaming.start(id),
      },
      action,
      alone,
    );
  }

  destroy(): void {
    this.waveStore.dispose();
    this.cleanup.abort();
    this.element.remove();
  }
}
