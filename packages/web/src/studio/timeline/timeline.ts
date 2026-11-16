/**
 * The studio's timeline, under the monitor: the tools, the ruler and marker lane, the track list
 * with the groups and the clips of every track in video time, the playhead, and the status line.
 * It draws the project (`view.ts`), turns pointer and key input into edits of it (`routing.ts`,
 * `pointer.ts`, `actions.ts`, `menus.ts`) and keeps what is only the timeline's own: the zoom,
 * the tool, the snapping switch and the row being renamed.
 */

import { clipEnd, clipPlaces, timelineEnd } from '@ord/core/edit';
import type { PlayFacts } from '@ord/core/edit';
import { assetName, hasAsset, linkStatus, mediaLengths } from '../../assets/asset-catalogue.ts';
import type { TimelineAction } from '../../keys/timeline-keys.ts';
import type { TimelineDrag } from '../../ui/timeline-drag.ts';
import type { MarkersContent } from '../../playback/timeline-markers.ts';
import { openContextMenu } from '../../ui/dropdown.ts';
import type { StudioState } from '../../project/studio-state.ts';
import {
  cutAllTracks,
  deleteSelection,
  groupSelection,
  linkKeyUnlinks,
  nudgeSelection,
  splitSelection,
  toggleCollapse,
  toggleEnabled,
  toggleLink,
  ungroupSelection,
} from './actions.ts';
import { AXIS_PAD, TimeAxis, clampZoom, onFrame, zoomAnchorX, zoomRange } from './axis.ts';
import { CutLines } from './cut-lines.ts';
import type { Reveal } from './follow.ts';
import type { PanelTabs } from './panel-tabs.ts';
import type { PanelView } from './panel-tabs.ts';
import type { PlayheadView } from './playhead-view.ts';
import type { AudioController } from './audio-controller.ts';
import type { DrawOrderList } from './draw-order.ts';
import type { KeyController } from './key-controller.ts';
import { headAction } from './head-actions.ts';
import type { Renaming } from './renaming.ts';
import { elementNames } from './labels.ts';
import { menuFor } from './menus.ts';
import { followingClips, timelineRows } from './model.ts';
import type { MenuHost } from './menus.ts';
import { SnapCache, snapAt } from './pointer.ts';
import type { Drag, PointerHost } from './pointer.ts';
import { blackRegions, multiPlayRegions, videoSpansOf, videoTimesOf } from './regions.ts';
import type { Span } from './regions.ts';
import type { PointerRouter } from './routing.ts';
import { buildTimeline } from './build-timeline.ts';
import type { StudioTools, Toolbar } from './toolbar.ts';
import { drawnSpanOf, viewSpanOf } from './view-span.ts';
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
import {
  adjacentLaneMarker,
  laneCounts,
  laneMarkers,
  readShownKinds,
  shownMarkers,
  writeShownKinds,
} from './marker-lane.ts';
import type { LaneMarker } from './marker-lane.ts';
import { openMarkerMenu } from './marker-menu.ts';

/** The page's storage, or null where it cannot be had. */
function storageOrNull(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** The beatmap's breaks, beatmap ms. */
interface BreakSpan {
  readonly start: number;
  readonly end: number;
}

export interface StudioTimelineConfig {
  readonly state: StudioState;
  /** The play's facts now (the edits read them). */
  facts(): PlayFacts;
  /** The project's frame length, ms. */
  frameMs(): number;
  readonly markers: MarkersContent;
  readonly breaks: readonly BreakSpan[];
  /** A click or drag on the ruler moves the playhead (video ms). */
  readonly scrub: { start(): void; move(ms: number): void; end(): void };
  /** What the studio adds to the toolbar (undo, redo, preview, the video's length). */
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
  private readonly grid: HTMLElement;
  private readonly playheadView: PlayheadView;
  private readonly guideLine: HTMLElement;
  private readonly dropLine: HTMLElement;
  private readonly status: HTMLElement;
  private readonly order: DrawOrderList;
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
  /** The kinds of markers the lane shows (kept on this computer). */
  private readonly shownKinds = readShownKinds(storageOrNull());
  /** Every marker of the play in video time (worked out again when the timeline changes). */
  private allMarkers: { timeline: unknown; markers: LaneMarker[] } | null = null;
  private readonly cleanup: AbortController;

  constructor(config: StudioTimelineConfig) {
    this.config = config;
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
      toggleOrder: (open) => this.toggleOrder(open),
      hoverRazor: (event) => this.hoverRazor(event),
      click: (event) => this.click(event),
      contextMenu: (event) => this.contextMenu(event),
      release: (event) => this.release(event),
      cancel: () => this.cancel(),
    });
    this.scrubDrag = parts.scrubDrag;
    this.order = parts.order;
    this.guideLine = parts.guideLine;
    this.dropLine = parts.dropLine;
    this.grid = parts.grid;
    this.scroller = parts.scroller;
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
    const on = groupsMarked(entries, state.selected.clips, this.movingClips(), group);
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

  private toggleOrder(open = !this.order.open): void {
    this.order.toggle(open);
    this.buttons.get('draw-order')!.setAttribute('aria-pressed', String(this.order.open));
  }

  private end(): number {
    return timelineEnd(this.config.state.timeline);
  }

  /**
   * The width of the lanes the whole video is fitted in, px (`TimeAxis.fit` leaves the padding
   * at both ends). The first zoom, Fit and the lowest zoom all use it.
   */
  private fitWidth(): number {
    return Math.max(200, this.scroller.clientWidth - HEAD_W);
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
      this.setZoom(this.pxPerMs * factor, this.playheadAnchor());
      this.playheadView.resumeFollowing();
    } else {
      this.setZoom(this.pxPerMs * factor, anchorClientX);
    }
  }

  /** The pointer x (client px) a zoom around the playhead keeps still (see `zoomAnchorX`). */
  private playheadAnchor(): number {
    const x = HEAD_W + AXIS_PAD + this.playheadView.time * this.pxPerMs;
    const view = {
      scrollLeft: this.scroller.scrollLeft,
      width: this.scroller.clientWidth,
      headW: HEAD_W,
    };
    return this.scroller.getBoundingClientRect().left + zoomAnchorX(x, view) - view.scrollLeft;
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

  private everyMarker(): LaneMarker[] {
    const { timeline } = this.config.state;
    if (this.allMarkers?.timeline !== timeline) {
      this.allMarkers = {
        timeline,
        markers: laneMarkers(this.config.markers.markers, timeline),
      };
    }
    return this.allMarkers.markers;
  }

  /**
   * Moves the playhead to the next (`direction` 1) or previous (-1) marker of the kinds shown;
   * false when there is none that way.
   */
  jumpToMarker(direction: 1 | -1): boolean {
    const target = adjacentLaneMarker(
      this.everyMarker(),
      this.shownKinds,
      this.playhead,
      direction,
    );
    if (target === null) return false;
    this.config.seek(target.at);
    return true;
  }

  /** The misses, breaks and the failure in video time, and the black and multi-play parts. */
  private laneMarks(): LaneMarks {
    const { timeline } = this.config.state;
    const { markers, breaks } = this.config;
    return {
      markers: shownMarkers(this.everyMarker(), this.shownKinds),
      counts: laneCounts(this.everyMarker()),
      shown: this.shownKinds,
      breaks: breaks.flatMap((span) => videoSpansOf(timeline, span.start, span.end)),
      fail:
        markers.failTime === null ? null : (videoTimesOf(timeline, markers.failTime)[0] ?? null),
      black: blackRegions(timeline, this.end()),
      multi: multiPlayRegions(timeline),
    };
  }

  /**
   * The clips a drag in progress has moved or trimmed from where the committed project has them
   * (its partners included): the rows of their groups show as moving.
   */
  private movingClips(): ReadonlySet<string> {
    const { state } = this.config;
    if (!state.dragging) return new Set();
    const rate = state.timeline.clockRate;
    const before = clipPlaces(state.committed.timeline);
    const moving = new Set<string>();
    for (const [id, place] of clipPlaces(state.timeline)) {
      const was = before.get(id)?.clip;
      if (
        was === undefined ||
        Math.abs(was.start - place.clip.start) > 1e-6 ||
        Math.abs(clipEnd(was, rate) - clipEnd(place.clip, rate)) > 1e-6
      ) {
        moving.add(id);
      }
    }
    return moving;
  }

  private followingClips(): ReadonlySet<string> {
    const { state } = this.config;
    return followingClips(state.timeline, state.selected.clips, this.drag);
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
      media: {
        has: hasAsset,
        changed: (sha256) => linkStatus(sha256)?.state === 'changed',
        name: assetName,
        lengths: mediaLengths(),
      },
      selection: state.selected,
      follow: this.followingClips(),
      moving: this.movingClips(),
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
      if (this.scroller.clientWidth === 0) return;
      this.pxPerMs = TimeAxis.fit(Math.max(this.end(), 5000), this.fitWidth());
    } else {
      // A video that got shorter raises the lowest zoom: the lanes are not left below it, and
      // the view stays on the playhead as a zoom from the toolbar keeps it.
      const limited = clampZoom(this.pxPerMs, this.zoomLimits());
      if (limited !== this.pxPerMs) {
        this.setZoom(limited, this.playheadAnchor());
        return;
      }
    }
    this.render();
  }

  /** Draws the ruler again when it was scrolled out of the part drawn (it keeps its ticks fine). */
  private refreshRuler(): void {
    if (this.pxPerMs === 0) return;
    const view = viewSpanOf(this.scroller, this.pxPerMs);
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
    this.waves.draw(this.grid, this.config.state.timeline, this.pxPerMs, this.rulerSpan);
  }

  private render(): void {
    // The tracks' height as the user chose it (see the toolbar's menu).
    const compact = this.config.density.compact();
    setCompactRows(compact);
    this.element.dataset.density = compact ? 'compact' : 'regular';
    this.rulerSpan = drawnSpanOf(viewSpanOf(this.scroller, this.pxPerMs));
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
    this.playheadView.place();
    this.order.update();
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
    const items = key ? this.keys.menu(key) : menuFor(this.menus, target);
    if (items === null) return;
    event.preventDefault();
    openContextMenu(items, event.clientX, event.clientY, this.element);
  }

  // ---- Clicks ---------------------------------------------------------------------------

  private click(event: MouseEvent): void {
    const button = (event.target as HTMLElement).closest<HTMLElement>('[data-act]');
    if (button === null || button.dataset.act === undefined) return;
    if (this.keys.click(button)) return;
    switch (button.dataset.act) {
      case 'marker-filter':
        openMarkerMenu(button, laneCounts(this.everyMarker()), this.shownKinds, () => {
          writeShownKinds(storageOrNull(), this.shownKinds);
          this.render();
        });
        return;
      case 'marker-prev':
      case 'marker-next':
        this.config.state.say(
          this.jumpToMarker(button.dataset.act === 'marker-next' ? 1 : -1)
            ? null
            : 'No marker that way',
        );
        return;
    }
    if (button.dataset.act === 'solo' && button.dataset.track) {
      this.toggleSolo(button.dataset.track);
      return;
    }
    headAction(this.config.state, button);
  }

  // ---- Keys -----------------------------------------------------------------------------

  /** Runs a timeline action of a key or a button; false when the timeline does not handle it. */
  run(action: TimelineAction, alone: boolean): boolean {
    const { state } = this.config;
    // The Mixer tab hides the clips: their keys (Delete, split, nudge…) must not act on them unseen.
    if (this.view === 'mixer') {
      state.say('The timeline’s keys work on the Timeline tab');
      return true;
    }
    switch (action.type) {
      case 'tool':
        this.setRazor(action.tool === 'razor');
        return true;
      case 'split':
        splitSelection(state, onFrame(this.playhead, this.config.frameMs()), alone);
        return true;
      case 'splitAll':
        cutAllTracks(state, onFrame(this.playhead, this.config.frameMs()));
        return true;
      case 'delete': {
        const transition = state.selected.transition;
        if (transition !== null) {
          if (state.edit({ op: 'removeTransition', transition }).ok) state.select({});
          return true;
        }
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
      case 'group': {
        // The new group's name is typed at once.
        const id = groupSelection(state);
        if (id !== null) this.renaming.start(id);
        return true;
      }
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
