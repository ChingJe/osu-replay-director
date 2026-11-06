/**
 * The studio: the player's second state (E, or the "Studio" button), one screen with the
 * player. Around the picture, which becomes the monitor (the video itself, drawn from its frame
 * plan and played with its mix by the preview: see `studio-preview.ts`), it puts the library
 * (presets, elements, layers) at the left, the inspector at the right and the timeline below; the
 * player's controls stay under the monitor and play the video in video time.
 * It edits the project (`StudioState`): the layout, live on the monitor and in the panels, and
 * the edit time line (its tracks, groups, clips, links and transitions, on the timeline panel).
 * Every edit can be undone (Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y) and is kept with the project.
 */

import { BUILTIN_STYLES } from '@ord/core';
import type { LayoutRect, PlacedElement } from '@ord/core';
import { timelineEnd } from '@ord/core/edit';
import { el } from '../dom.ts';
import { matchTimelineKey } from '../keys/shortcuts.ts';
import type { StudioAction } from '../keys/shortcuts.ts';
import type { TimelineAction } from '../keys/timeline-keys.ts';
import { controlUsesKey } from '../keys/control-keys.ts';
import { icon } from '../ui/icons.ts';
import { StudioLayout } from './studio-layout.ts';
import { createStudioTools } from './studio-tools.ts';
import type { StudioToolbarParts } from './studio-tools.ts';
import { StudioPreview } from './studio-preview.ts';
import { windowAssetMedia } from '../render/media/asset-media.ts';
import type { ElementShown } from '../render/types.ts';
import { elementOpacity } from '../geometry/layer-place.ts';
import { refreshAssets } from '../assets/asset-catalogue.ts';
import { keepWhileOpen } from '../assets/asset-keep.ts';
import { libraryFileChooser } from './asset-chooser.ts';
import { IoControls } from './io-controls.ts';
import { SaveStatusChip } from './save-status.ts';
import { Inspector } from './inspector.ts';
import { StudioPlayhead } from './studio-playhead.ts';
import { runStudioAction, studioKey } from './studio-actions.ts';
import { PlanSource } from './plan-source.ts';
import { canDelete, canHide, deleteElement, elementName, updateElement } from './layout-edit.ts';
import { addAndReport } from './library-add.ts';
import type { DropTarget, LibraryItem } from './library-add.ts';
import { LibraryPanel } from './library-panel.ts';
import { assetsVersion } from '../assets/asset-catalogue.ts';
import { Monitor } from './monitor.ts';
import { MonitorHeader } from './monitor-header.ts';
import { MonitorZoom } from './monitor-zoom.ts';
import { nudgeClips } from './monitor-nudge.ts';
import { clipsOnPicture } from './monitor-pick.ts';
import { createPickSurface } from './pick-surface.ts';
import { StudioScenes } from './studio-scenes.ts';
import type { StudioChange, StudioState } from './studio-state.ts';
import { StudioWorkspaces } from './studio-workspaces.ts';
import { Nudge } from './nudge.ts';
import { sameVideo } from '../playback/video-look.ts';
import type { ProjectVideo, VideoTiming } from '../playback/video-look.ts';
import type { StudioConfig } from './studio-config.ts';
import { StudioTimeline } from './timeline/timeline.ts';
import { sceneName } from './timeline/labels.ts';
import { videoTimeOfBeatmap } from './timeline/playhead.ts';

/** How often the inspector follows the playhead while it plays, ms. */
const PANEL_INTERVAL_MS = 120;

/** The name of the style an element is drawn in. */
function styleName(element: Readonly<PlacedElement>): string {
  return BUILTIN_STYLES.get(element.styleId)?.name ?? element.styleId;
}

export class Studio {
  /** The top bar's button that opens and closes it. */
  readonly button: HTMLButtonElement;
  /** The top bar's project and preset status. */
  readonly status: HTMLElement;
  /** The header's project name and save state. */
  readonly saveStatus: HTMLElement;
  /** The In and Out controls for the transport row under the monitor. */
  readonly inOutControls: HTMLElement;
  /** The video's and the thumbnail's workspaces, and the top bar's switch between them. */
  readonly workspaces: StudioWorkspaces;
  private readonly config: StudioConfig;
  private readonly monitor: Monitor;
  private readonly inspector: Inspector;
  private readonly library: LibraryPanel;
  private readonly timeline: StudioTimeline;
  private readonly toolbar: StudioToolbarParts;
  /** Stops following the profile library. */
  private readonly stopProfiles: () => void;
  private readonly layout: StudioLayout;
  private readonly monitorHead: MonitorHeader;
  private readonly zoom: MonitorZoom;
  private readonly preview: StudioPreview;
  private readonly io: IoControls;
  private readonly saved: SaveStatusChip;
  private readonly scenes: StudioScenes;
  private readonly plans: PlanSource;
  private readonly playhead: StudioPlayhead;
  private readonly lifetime = new AbortController();
  private readonly unsubscribe: () => void;
  private readonly resizeObserver: ResizeObserver;
  /** Arrow keys held down: their moves show live and become one step when they stop. */
  private readonly nudging: Nudge<{ at: number; clips: readonly string[] }>;
  private open = false;
  private looping = false;
  /** What the player's renderer reads of the time line: see {@link elementTime}, {@link elementsShown}. */
  readonly timing: VideoTiming = {
    clock: (time) => this.elementTime(time),
    shown: (time) => this.elementsShown(time),
    playfield: (time) => this.playfieldShown(time),
  };
  /** The project the video was last drawn from. */
  private drawn: ProjectVideo | null = null;
  private frame = 0;
  /** When the inspector was last drawn for the playhead moving (`performance.now`). */
  private panelDrawn = 0;

  constructor(config: StudioConfig) {
    this.config = config;
    const { state } = config;
    this.layout = new StudioLayout({
      screen: config.screen,
      initial: config.layout.prefs,
      save: (layout) => config.layout.save(layout),
    });
    this.nudging = new Nudge({
      show: (_run, start, dx, dy) => state.previewEdit(nudgeClips(start.clips, start.at, dx, dy)),
      finish: () => state.finish('Nudge on the picture'),
      cancel: () => state.cancel(),
    });
    this.button = el(
      'button',
      {
        class: 'btn btn--ghost studio-toggle',
        attrs: {
          type: 'button',
          'aria-pressed': 'false',
          'data-player': 'studio',
          'data-tip': 'Edit the video: its layout, elements and timeline',
          'data-tip-shortcut': 'player.studio',
        },
      },
      [icon('layout-grid', 'sm'), el('span', { text: 'Studio' })],
    );
    this.button.addEventListener('click', () => this.toggle());
    this.status = el('span', { class: 'studio-status', attrs: { 'data-studio': 'status' } });
    this.io = new IoControls({ run: (action) => this.runTimeline(action, false) });
    this.inOutControls = this.io.element;
    this.saved = new SaveStatusChip(config.file);
    this.saveStatus = this.saved.element;

    this.plans = new PlanSource({
      state,
      facts: config.facts,
      frameMs: () => config.frameMs(),
      boxes: () => this.preview.boxes(),
      cardFade: (card) => this.scenes.fade(card),
    });
    this.playhead = new StudioPlayhead({
      state,
      plans: this.plans,
      scenes: () => this.scenes,
      controller: config.controller,
      preview: () => (this.preview.ready ? this.preview : null),
      active: () => this.open,
      setPlayhead: (ms, how) => this.timeline.setPlayhead(ms, how),
    });
    this.monitor = new Monitor({
      view: config.view,
      state,
      targets: () => this.plans.targetsAt(this.playhead.time),
      surface: createPickSurface({
        media: windowAssetMedia(),
        element: (id) => state.layout.elements.find((entry) => entry.id === id),
        textLines: (id, onCard) =>
          this.preview.ready
            ? this.preview.textLines(id)
            : (config.controller.current?.renderer.textLines(id, onCard) ?? null),
      }),
      playhead: () => this.playhead.time,
      frameMs: () => config.frameMs(),
      pivot: (id, at) => this.plans.pivotAt(id, at),
    });
    this.inspector = new Inspector({
      state,
      boxes: () => this.preview.boxes(),
      facts: () => config.facts,
      frameMs: () => config.frameMs(),
      files: libraryFileChooser((message, kind) => config.toast(message, kind)),
      playhead: () => this.playhead.time,
      seek: (ms) => this.seekVideo(ms),
      keys: () => this.timeline.keyController,
      reveal: (id) => this.timeline.reveal(id),
      refreshFiles: () => void this.refreshFiles(),
    });
    // The names of the pictures, once the library's files are read; a picture loaded or an
    // animation's frame decoded shows on the next frame, even while paused.
    void this.refreshFiles();
    // Files can be taken out of the library while the studio is open (outside the application):
    // the library is read again when the window is back, and what lost its file shows so.
    window.addEventListener('focus', () => void this.refreshFiles(), {
      signal: this.lifetime.signal,
    });
    const stop = windowAssetMedia().subscribe(() => config.controller.wake());
    this.lifetime.signal.addEventListener('abort', stop);
    this.library = new LibraryPanel({
      state,
      styleName,
      scene: () => this.playhead.card() ?? 'gameplay',
      playhead: () => this.playhead.time,
      files: libraryFileChooser((message, kind) => config.toast(message, kind)),
      profiles: config.profiles,
      prefs: () => config.prefs(),
      applyPrefs: (next) => config.applyPrefs(next),
      toast: (message, kind) => config.toast(message, kind),
    });

    this.toolbar = createStudioTools(state, {
      undo: () => this.act({ type: 'undo' }),
      redo: () => this.act({ type: 'redo' }),
      preview: () => this.act({ type: 'preview' }),
    });
    this.timeline = new StudioTimeline({
      state,
      facts: () => config.facts,
      frameMs: () => config.frameMs(),
      markers: config.markers,
      breaks: config.breaks,
      scrub: {
        start: () => {
          this.playhead.scrubStart();
          config.controller.scrubStart();
        },
        move: (ms) => this.playhead.scrubMove(ms),
        end: () => config.controller.scrubEnd(),
      },
      loop: { active: () => this.looping, toggle: () => this.toggleLoop() },
      soloChanged: () => this.preview.projectChanged(),
      keysChanged: () => this.inspector.update(),
      drop: (item, target) => this.dropItem(item, target),
      seek: (ms) => this.seekVideo(ms),
      songUrl: config.songUrl,
      tools: this.toolbar.tools,
      density: {
        compact: () => this.layout.compact,
        set: (compact) => {
          this.layout.setCompact(compact);
          this.timeline.densityChanged();
        },
      },
    });

    this.zoom = new MonitorZoom({
      view: config.view,
      stage: config.stage,
      holder: () => this.preview.picture,
      videoSize: () => config.prefs().export.video,
      active: () => this.open,
      playPause: () => config.controller.playPause(),
      changed: () => this.place(),
    });
    this.monitorHead = new MonitorHeader(() => {
      this.monitor.setSafeAreas(!this.monitor.safeAreas);
      return this.monitor.safeAreas;
    }, this.zoom);

    this.workspaces = new StudioWorkspaces({
      screen: config.screen,
      state,
      thumbnail: config.thumbnail,
      profiles: config.profiles,
      theme: () => config.theme(),
      pause: () => config.controller.pause(),
      toast: (message, kind) => config.toast(message, kind),
      changed: () => this.changed('selection'),
    });
    // The preset's name in the status (and whether its profile is gone) follows the library.
    this.stopProfiles = config.profiles.subscribe(() => {
      if (this.open) this.updateStatus();
    });
    this.scenes = new StudioScenes({ state });
    this.preview = new StudioPreview({
      config,
      state,
      plans: this.plans,
      playhead: this.playhead,
      open: () => this.open,
      looping: () => this.looping,
      solo: () => this.timeline.soloed,
      seekVideo: (ms) => this.seekVideo(ms),
      place: () => this.place(),
    });

    config.screen.append(
      this.library.element,
      this.monitorHead.element,
      this.inspector.element,
      this.timeline.element,
      ...this.layout.borders,
    );
    this.unsubscribe = state.subscribe((change) => this.changed(change));
    // An undo can bring back a file the project as saved no longer names: it is not removed.
    this.lifetime.signal.addEventListener(
      'abort',
      keepWhileOpen(() => state.projects),
    );
    // On the document as the key bubbles up: after a popover or dialog has taken its keys, and
    // before the player's own shortcuts on the window.
    document.addEventListener('keydown', (event) => this.key(event), {
      signal: this.lifetime.signal,
    });
    // The arrows' moves end when the key is released, or anything is clicked.
    document.addEventListener(
      'keyup',
      (event) => {
        if (event.code.startsWith('Arrow')) this.endNudge();
      },
      { signal: this.lifetime.signal },
    );
    config.screen.addEventListener('pointerdown', () => this.endNudge(), {
      capture: true,
      signal: this.lifetime.signal,
    });
    this.resizeObserver = new ResizeObserver(() => this.place());
    this.resizeObserver.observe(config.view);
    this.changed('project');
  }

  get active(): boolean {
    return this.open;
  }

  toggle(): void {
    this.open = !this.open;
    const { screen } = this.config;
    screen.toggleAttribute('data-studio', this.open);
    this.button.setAttribute('aria-pressed', String(this.open));
    this.button.querySelector('span')!.textContent = this.open ? 'Player view' : 'Studio';
    if (!this.open) {
      this.layout.restore();
      this.workspaces.show('video');
      this.endNudge();
      this.monitor.cancel();
      this.timeline.cancel();
      // The player's playback goes where the playhead is, and the player has its commands back.
      this.preview.close();
    } else {
      this.layout.apply();
      this.library.update();
      this.inspector.update();
      this.timeline.update();
      this.timeline.fitToolbar();
      this.updateStatus();
      this.updateMarks();
      // The playhead starts where the playback is, and the preview is made (or shown).
      this.playhead.fromPlayer(this.time());
      this.preview.open();
    }
    this.config.onToggle(this.open);
  }

  /** Where the playback is, beatmap ms. */
  private time(): number {
    return this.config.controller.current?.session.time ?? this.config.range.start;
  }

  /** Fits the monitor's layer to the picture. */
  place(): void {
    // The picture is the preview's canvas once it is made, else the player's own.
    this.preview.fit();
    this.zoom.refresh();
    this.monitor.place(
      this.preview.ready ? this.preview.canvas : this.config.stage.querySelector('canvas'),
    );
  }

  // ---- The picture at the playhead -----------------------------------------------------

  private get state(): StudioState {
    return this.config.state;
  }

  /** Moves the playhead to video time `ms` (the timeline's ruler, the frame keys). */
  seekVideo(ms: number): void {
    this.playhead.seek(ms);
    this.monitor.draw();
    this.inspector.update();
  }

  private changed(change: StudioChange): void {
    const { state } = this.config;
    if (change === 'message') {
      this.timeline.updateStatus();
      return;
    }
    if (change === 'status') {
      this.timeline.updateStatus();
      // A refused edit or a drag that ended without a change: the fields show what the project has.
      if (this.open) this.inspector.update();
      return;
    }
    if (change === 'project' && (this.drawn === null || !sameVideo(this.drawn, state.project))) {
      this.drawn = state.project;
      this.config.redraw();
      this.config.controller.wake();
    }
    // The preview follows the project from its next frame.
    if (change === 'project') this.preview.projectChanged();
    this.monitor.draw();
    if (change === 'selection') this.playhead.showSelectedCard();
    if (!this.open) return;
    // The panels and the status are drawn once per frame, however many changes a drag makes.
    if (this.frame !== 0) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.updateStatus();
      this.updateMarks();
      if (this.workspaces.thumbnail) {
        this.workspaces.update();
        return;
      }
      this.inspector.update();
      this.library.update();
      this.timeline.update();
    });
  }

  private updateStatus(): void {
    const { name: preset, edited } = this.library.presets.status();
    this.status.replaceChildren(
      el('span', { text: 'Preset ' }),
      el('b', { text: preset ?? 'Default' }),
    );
    if (edited) {
      this.status.append(el('span', { class: 'studio-edited', text: 'edited' }));
    }
    this.toolbar.update();
  }

  /** The element clock at beatmap time `time` (the player's renderer's): the video time it is shown at. */
  elementTime(time: number): number | null {
    return videoTimeOfBeatmap(this.state.timeline, time);
  }

  /**
   * What the video shows of each element at the video time that beatmap time `time` is shown at
   * (the player's renderer draws the elements so, as the monitor does); null where the time
   * line has no play at `time` or cannot be planned.
   */
  elementsShown(time: number): ReadonlyMap<string, ElementShown> | null {
    const at = videoTimeOfBeatmap(this.state.timeline, time);
    const plan = at === null ? null : this.plans.at(at);
    if (plan === null) return null;
    const shown = new Map<string, ElementShown>();
    for (const layer of plan.layers) {
      if (layer.kind !== 'element') continue;
      // Of two layers of an element, the one in front is drawn.
      shown.set(layer.elementId, {
        placement: layer.placement,
        opacity: elementOpacity(layer, (card) => this.scenes.fade(card)),
      });
    }
    return shown;
  }

  /**
   * Where the video puts the playfield at the video time that beatmap time `time` is shown at (the
   * player's renderer draws it there); null where the layout's place stands.
   */
  playfieldShown(time: number): LayoutRect | null {
    const at = videoTimeOfBeatmap(this.state.timeline, time);
    return at === null ? null : this.plans.playfieldAt(at);
  }

  /** Why the project cannot be exported now; null when it can. */
  exportProblem(): string | null {
    return timelineEnd(this.state.timeline) <= 0
      ? 'The timeline shows nothing: fix it in the studio before exporting.'
      : null;
  }

  /** Follows the playback (the player's panel calls it on every update). */
  setTime(): void {
    if (!this.open) return;
    // The picture is refitted after its area changes; the layer follows it.
    this.place();
    // The panel reads values at the playhead: drawn again as it moves, a few times a second.
    const now = performance.now();
    if (now - this.panelDrawn > PANEL_INTERVAL_MS) {
      this.panelDrawn = now;
      this.inspector.update();
      this.updateMarks();
      // Drawing the monitor also works out again what a click would pick.
      this.monitor.draw();
    } else {
      // The picture moves while it plays: what a click would pick under the pointer moves with it.
      this.monitor.refreshHover();
    }
    this.monitorHead.setScene(this.playhead.picture());
    this.monitorHead.setPlaying(this.preview.playing);
    // The card on the monitor is named on its layer (for the styles and the tests).
    const card = this.playhead.card();
    this.monitor.setScene(card === null ? null : { kind: card, name: sceneName(card) });
  }

  private toggleLoop(): void {
    this.looping = !this.looping;
    this.timeline.setLoop(this.looping);
    this.state.say(this.looping ? 'Loop on' : 'Loop off');
    this.updateMarks();
  }

  /** The monitor header's marks: the range looped, and what the frame and the project make worth saying. */
  private updateMarks(): void {
    this.io.update(this.state.project.inOut, timelineEnd(this.state.timeline));
    this.monitorHead.update({
      looping: this.looping,
      inOut: this.state.project.inOut,
      end: timelineEnd(this.state.timeline),
      timeline: this.state.timeline,
      plan: this.plans.at(this.playhead.time),
      dropped: this.preview.dropped,
    });
  }

  /** Reads the library's files again and draws what depends on them. */
  private async refreshFiles(): Promise<void> {
    const before = assetsVersion();
    await refreshAssets();
    if (assetsVersion() === before) return;
    this.inspector.redraw();
    this.library.update();
    this.timeline.update();
    // What the files changed shows in the picture.
    this.preview.projectChanged();
  }

  /** A library item dropped on a track of the timeline. */
  private dropItem(item: LibraryItem, drop: DropTarget): void {
    void addAndReport(
      this.config.state,
      item,
      { scene: this.playhead.card() ?? 'gameplay', playhead: this.playhead.time, drop },
      (problem) => this.config.toast(problem, 'error'),
    );
  }

  // ---- Actions -------------------------------------------------------------------------

  private act(action: StudioAction): void {
    const { state, toast } = this.config;
    switch (action.type) {
      case 'toggle':
        this.toggle();
        return;
      case 'undo':
      case 'redo': {
        const label = action.type === 'undo' ? state.undo() : state.redo();
        toast(
          label === null
            ? `Nothing to ${action.type}`
            : `${action.type === 'undo' ? 'Undid' : 'Redid'}: ${label}`,
        );
        return;
      }
      case 'nudge':
        this.nudge(action.dx, action.dy);
        return;
      case 'delete': {
        const element = state.layout.elements.find((entry) => entry.id === state.element);
        // An element of the user's own is deleted; a built-in one is hidden.
        if (element !== undefined && canDelete(element)) {
          state.commit(
            { layout: deleteElement(state.layout, element.id) },
            `Delete ${elementName(element)}`,
          );
          return;
        }
        if (element !== undefined && canHide(element) && element.visible) {
          state.commit(
            { layout: updateElement(state.layout, element.id, { visible: false }) },
            `Hide ${elementName(element)}`,
          );
        }
        return;
      }
      case 'preview':
        this.previewWhole();
        return;
    }
  }

  /**
   * Runs the timeline action `action`: the studio's (frames, marks, looping, playing) or the
   * timeline's own.
   */
  private runTimeline(action: TimelineAction, alone: boolean): void {
    const { state, controller } = this.config;
    const done = runStudioAction(action, {
      state,
      controller,
      frameMs: this.config.frameMs(),
      videoTime: this.playhead.time,
      seek: (ms) => this.seekVideo(ms),
      toggleLoop: () => this.toggleLoop(),
      maximize: () => this.layout.toggleMaximize(),
      save: () => void this.config.file.save().then(() => this.saved.flash()),
    });
    if (!done) this.timeline.run(action, alone);
  }

  /**
   * Moves the selected clips on the picture by `dx`, `dy`: the moves of keys held down (or
   * pressed in quick succession) show live and become one step of the history once they stop.
   */
  private nudge(dx: number, dy: number): void {
    // Only the clips on the picture: the edit refuses the whole move for one that is not.
    const at = this.playhead.time;
    const clips = clipsOnPicture(this.plans.targetsAt(at), this.config.state.selected.clips);
    if (clips.length === 0) return;
    // The frame the moves start from: the playhead's, when the run began.
    this.nudging.move(clips.join(','), dx, dy, () => ({ at, clips }));
  }

  /** Makes the moves of the arrow keys one step of the history. */
  private endNudge(): void {
    this.nudging.end();
  }

  /** Plays the whole video from its start (P, and the toolbar's Preview). */
  private previewWhole(): void {
    const problem = this.exportProblem();
    if (problem !== null) {
      this.config.toast(problem, 'error');
      return;
    }
    this.seekVideo(0);
    this.preview.play();
  }

  // ---- Keys ----------------------------------------------------------------------------

  /** Whether the timeline has the keyboard focus (the arrows then step frames). */
  private timelineFocused(): boolean {
    return this.timeline.element.contains(document.activeElement);
  }

  private key(event: KeyboardEvent): void {
    const target = event.target as Element | null;
    if (target?.closest?.('dialog') || document.querySelector('dialog[open]')) return;
    if (target?.closest?.('select, .menu') || controlUsesKey(target, event.key)) {
      // The control acts on the key itself. Over the thumbnail, the player's own shortcuts on
      // the window must not act on it too: the playback under the workspace is paused and
      // hidden (Space on a button would start it, an arrow on a checkbox seek it). A field
      // typed into keeps every key from them (a digit would set the playback speed).
      // Shortcuts with Ctrl, Cmd or Alt (export…) are not the field's: they go on.
      const typing =
        target?.matches?.('input:not([type="range"]), textarea') === true &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey;
      if (this.open && (this.workspaces.thumbnail || typing)) event.stopPropagation();
      return;
    }
    if (event.code === 'Escape' && this.escape()) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (this.open && this.workspaces.key(event)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    // Space held over a zoomed monitor pans it; Shift+Z over the monitor goes back to Fit.
    if (this.open && this.zoom.key(event)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const action = studioKey(event);
    // The timeline's keys (the arrows step a frame only while it has the focus).
    const timelineKey =
      this.open &&
      !this.workspaces.thumbnail &&
      !(action?.type === 'nudge' && !this.timelineFocused())
        ? matchTimelineKey(event)
        : null;
    if (timelineKey !== null && (action === null || action.type === 'nudge')) {
      this.endNudge();
      if (this.config.state.dragging || this.timeline.dragging) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (
        event.repeat &&
        timelineKey.action.type !== 'frame' &&
        timelineKey.action.type !== 'nudge'
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      this.runTimeline(timelineKey.action, timelineKey.alone);
      return;
    }
    if (action === null) return;
    if (action.type !== 'toggle' && (!this.open || this.workspaces.thumbnail)) return;
    // The arrows move the clips selected only while the monitor has the keyboard (and some are
    // selected); else they are the player's jumps.
    if (
      action.type === 'nudge' &&
      !(this.monitor.focused && this.state.selected.clips.length > 0)
    ) {
      return;
    }
    if (action.type === 'nudge' && this.nudging.active) {
      event.preventDefault();
      event.stopPropagation();
      this.act(action);
      return;
    }
    // Any other key ends a run of moves first.
    this.endNudge();
    // While something is dragged, keys would change the project under the drag.
    if (this.config.state.dragging || this.timeline.dragging) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (event.repeat && action.type !== 'undo' && action.type !== 'redo' && action.type !== 'nudge')
      return;
    // Delete acts on the element when it was selected last; else on the timeline's clips.
    if (action.type === 'delete' && this.config.state.lastSelected !== 'element') {
      const timeline = matchTimelineKey(event);
      if (timeline !== null) {
        event.preventDefault();
        event.stopPropagation();
        this.runTimeline(timeline.action, timeline.alone);
      }
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    this.act(action);
  }

  /**
   * Esc in the studio: cancels a drag, pauses the preview, drops the selection. With nothing to
   * cancel it does nothing, so that a press too many loses no work: it neither closes the studio
   * (E does) nor goes back to the library as the player's Esc does, and it never leaves
   * fullscreen (F11 does). Returns whether the key is taken from the player.
   */
  private escape(): boolean {
    if (this.open && this.workspaces.thumbnail) {
      this.workspaces.escape();
      return true;
    }
    if (this.nudging.cancel()) return true;
    if (this.monitor.cancel() || this.timeline.cancel()) return true;
    if (this.preview.playing) {
      this.preview.pause();
      return true;
    }
    if (!this.open) return false;
    const { state } = this.config;
    if (this.timeline.razorOn) {
      this.timeline.setRazor(false);
      return true;
    }
    if (state.element !== null || state.hasSelection) {
      state.deselectAll();
      return true;
    }
    return true;
  }

  destroy(): void {
    this.nudging.dispose();
    // The state outlives the studio (a playback reloaded with another skin makes a new one).
    this.unsubscribe();
    this.stopProfiles();
    this.library.destroy();
    this.resizeObserver.disconnect();
    this.layout.dispose();
    this.saved.dispose();
    this.lifetime.abort();
    cancelAnimationFrame(this.frame);
    this.preview.dispose();
    this.playhead.dispose();
    this.workspaces.destroy();
    this.config.scenes.destroy();
    this.monitor.dispose();
    this.zoom.dispose();
    this.timeline.destroy();
    for (const part of [this.library.element, this.monitorHead.element, this.inspector.element]) {
      part.remove();
    }
  }
}
