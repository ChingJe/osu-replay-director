/**
 * The studio: the player's second state (E, or the "Studio" button), one screen with the
 * player. Around the player's picture, which becomes the monitor (the renderer itself, so that
 * the preview is the video), it puts the library (presets, elements, layers) at the left, the
 * inspector at the right and the timeline below; the player's controls stay under the monitor.
 * It edits the project (`StudioState`): the layout, live on the monitor and in the panels, and
 * the edit time line (its tracks, groups, clips, links and transitions, on the timeline panel).
 * Every edit can be undone (Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y) and is kept with the project.
 */

import { BUILTIN_STYLES } from '@ord/core';
import type { PlacedElement } from '@ord/core';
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
import { PlanPreview } from './plan-preview.ts';
import { previewWholeVideo } from './whole-preview.ts';
import { windowAssetMedia } from '../render/media/asset-media.ts';
import type { ElementClock } from '../render/types.ts';
import { refreshAssets } from '../assets/asset-catalogue.ts';
import { keepWhileOpen } from '../assets/asset-keep.ts';
import { libraryFileChooser } from './asset-chooser.ts';
import { Inspector } from './inspector.ts';
import { StudioPlayhead } from './studio-playhead.ts';
import { runStudioAction, studioKey } from './studio-actions.ts';
import { PlanSource } from './plan-source.ts';
import { canDelete, canHide, deleteElement, elementName, updateElement } from './layout-edit.ts';
import { addAndReport } from './library-add.ts';
import type { DropTarget, LibraryItem } from './library-add.ts';
import { LibraryPanel } from './library-panel.ts';
import { assetsVersion } from '../assets/asset-catalogue.ts';
import { offlineCards } from './offline-cards.ts';
import { Monitor } from './monitor.ts';
import { monitorBadges } from './monitor-badges.ts';
import { nudgeClips } from './monitor-nudge.ts';
import { clipsOnPicture } from './monitor-pick.ts';
import { createPickSurface } from './pick-surface.ts';
import { StudioScenes } from './studio-scenes.ts';
import type { StudioChange, StudioState } from './studio-state.ts';
import { StudioWorkspaces } from './studio-workspaces.ts';
import { Nudge } from './nudge.ts';
import { sameVideo } from '../playback/video-look.ts';
import type { ProjectVideo } from '../playback/video-look.ts';
import type { StudioConfig } from './studio-config.ts';
import { StudioTimeline } from './timeline/timeline.ts';
import { formatTenths, sceneName } from './timeline/labels.ts';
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
  /** The video's and the thumbnail's workspaces, and the top bar's switch between them. */
  readonly workspaces: StudioWorkspaces;
  private readonly config: StudioConfig;
  private readonly monitor: Monitor;
  private readonly inspector: Inspector;
  private readonly library: LibraryPanel;
  private readonly timeline: StudioTimeline;
  private readonly toolbar: StudioToolbarParts;
  private readonly layout: StudioLayout;
  private readonly monitorHead: HTMLElement;
  private readonly sceneReadout: HTMLElement;
  private readonly loopReadout: HTMLElement;
  private readonly badges: HTMLElement;
  private readonly safeButton: HTMLButtonElement;
  private readonly preview: PlanPreview;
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
  /** The element clock of the preview (`VideoLook.clock`): see {@link elementTime}. */
  readonly clock: ElementClock = (time) => this.elementTime(time);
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

    this.plans = new PlanSource({
      state,
      facts: config.facts,
      frameMs: () => config.frameMs(),
      boxes: () => config.boxes(),
      cardFade: (card) => this.scenes.fade(card),
    });
    this.playhead = new StudioPlayhead({
      state,
      plans: this.plans,
      scenes: () => this.scenes,
      controller: config.controller,
      active: () => this.open && !this.preview.running,
      setPlayhead: (ms) => this.timeline.setPlayhead(ms),
    });
    this.monitor = new Monitor({
      view: config.view,
      state,
      targets: () => this.plans.targetsAt(this.playhead.time),
      surface: createPickSurface({
        media: windowAssetMedia(),
        element: (id) => state.layout.elements.find((entry) => entry.id === id),
        textLines: (id, onCard) =>
          config.controller.current?.renderer.textLines(id, onCard) ?? null,
      }),
      playhead: () => this.playhead.time,
      pivot: (id) => this.plans.pivotAt(id, this.playhead.time),
    });
    this.inspector = new Inspector({
      state,
      boxes: () => config.boxes(),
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
      scene: () => this.scenes.shown ?? 'gameplay',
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
        start: () => config.controller.scrubStart(),
        move: (ms) => this.playhead.seek(ms, true),
        end: () => config.controller.scrubEnd(),
      },
      loop: { active: () => this.looping, toggle: () => this.toggleLoop() },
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

    this.sceneReadout = el('b');
    this.safeButton = el('button', {
      class: 'btn btn--ghost btn--sm',
      text: 'Safe areas',
      attrs: {
        type: 'button',
        'aria-pressed': 'false',
        'data-studio': 'safe',
        'data-tip': 'Title and action safe areas',
      },
    });
    this.safeButton.addEventListener('click', () => {
      this.monitor.setSafeAreas(!this.monitor.safeAreas);
      this.safeButton.setAttribute('aria-pressed', String(this.monitor.safeAreas));
    });
    this.loopReadout = el('span', {
      class: 'studio-readout studio-readout--loop',
      attrs: { 'data-studio': 'loop-range' },
    });
    this.loopReadout.hidden = true;
    this.badges = el('span', { class: 'studio-badges', attrs: { 'data-studio': 'badges' } });
    this.monitorHead = el('div', { class: 'studio-panel__head studio-monhead' }, [
      el('span', { class: 'studio-panel__title', text: 'Program' }),
      el('span', { class: 'studio-readout' }, [el('span', { text: 'Scene ' }), this.sceneReadout]),
      el('span', { class: 'studio-readout', text: 'Fit 1920×1080' }),
      this.loopReadout,
      this.badges,
      this.safeButton,
    ]);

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
    this.scenes = new StudioScenes({
      state,
      scenes: config.scenes,
      theme: () => config.theme(),
      monitor: this.monitor,
      wake: () => config.controller.wake(),
    });
    this.preview = new PlanPreview(
      {
        stage: config.stage,
        // The scenes' elements follow the user's "hide UI" alone.
        setHudShown: (shown) => this.showHud(shown),
        setMuted: (muted) => config.setMuted(muted),
        ensureAudio: () => config.ensureAudio(),
        playbackSpeed: () => config.controller.speed,
        sceneName: (scene) => sceneName(scene),
        showScene: (kind, sceneTime, duration) => this.scenes.showAt(kind, sceneTime, duration),
        hideScene: () => config.scenes.hide(),
        now: () => performance.now(),
      },
      () => config.controller.endOverride(),
    );

    config.screen.append(
      this.library.element,
      this.monitorHead,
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
    const { screen, controller } = this.config;
    screen.toggleAttribute('data-studio', this.open);
    this.button.setAttribute('aria-pressed', String(this.open));
    this.button.querySelector('span')!.textContent = this.open ? 'Player view' : 'Studio';
    if (!this.open) {
      this.layout.restore();
      this.workspaces.show('video');
      this.endNudge();
      this.monitor.cancel();
      this.timeline.cancel();
      controller.endOverride();
      this.scenes.showStill(null);
    } else {
      this.layout.apply();
      this.library.update();
      this.inspector.update();
      this.timeline.update();
      this.timeline.fitToolbar();
      this.updateStatus();
      this.updateMarks();
      // The playhead starts where the playback is.
      this.playhead.follow(this.time(), false);
      this.playhead.showPicture();
    }
    this.config.onToggle(this.open);
  }

  /** Where the playback is, beatmap ms. */
  private time(): number {
    return this.config.controller.current?.session.time ?? this.config.range.start;
  }

  /** Fits the monitor's layer to the picture. */
  place(): void {
    this.monitor.place(this.config.stage.querySelector('canvas'));
  }

  // ---- The picture at the playhead -----------------------------------------------------

  private get state(): StudioState {
    return this.config.state;
  }

  /** Moves the playhead to video time `ms` (the timeline's ruler, the frame keys). */
  seekVideo(ms: number, dragging = false): void {
    this.playhead.seek(ms, dragging);
    this.updateOffline();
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
    this.monitor.draw();
    if (change === 'selection') this.playhead.showSelectedCard();
    else this.playhead.showPicture();
    this.updateOffline();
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

  /** The element clock at beatmap time `time`: the preview's while it runs, else the playhead's. */
  elementTime(time: number): number | null {
    if (this.preview.running) return this.preview.elementTime;
    return videoTimeOfBeatmap(this.state.timeline, time);
  }

  /** The preview's HUD: the gameplay's as its frame has it; the scenes' as the user's toggle. */
  private showHud(shown: boolean): void {
    const hidden = this.config.controller.hudHidden;
    this.config.controller.current?.renderer.setHudShown(shown && !hidden, !hidden);
  }

  /** Why the project cannot be exported now; null when it can. */
  exportProblem(): string | null {
    return timelineEnd(this.state.timeline) <= 0
      ? 'The timeline shows nothing: fix it in the studio before exporting.'
      : null;
  }

  /** Follows the playback (the player's panel calls it on every update). */
  setTime(time: number): void {
    if (!this.open) return;
    // The picture is refitted after its area changes; the layer follows it.
    this.place();
    if (!this.preview.running) this.playhead.follow(time, this.looping);
    // The picture moves while it plays: what a click would pick under the pointer moves with it.
    this.monitor.refreshHover();
    // The panel reads values at the playhead: drawn again as it moves, a few times a second.
    const now = performance.now();
    if (now - this.panelDrawn > PANEL_INTERVAL_MS) {
      this.panelDrawn = now;
      this.inspector.update();
      this.updateOffline();
      this.updateMarks();
      this.monitor.draw();
    }
    const shown = this.scenes.shown;
    const scene = shown === null ? this.playhead.picture() : sceneName(shown);
    if (this.sceneReadout.textContent !== scene) this.sceneReadout.textContent = scene;
  }

  private toggleLoop(): void {
    this.looping = !this.looping;
    this.timeline.setLoop(this.looping);
    this.state.say(this.looping ? 'Loop on' : 'Loop off');
    this.updateMarks();
  }

  /** The monitor header's marks: the range looped, and what the frame and the project make worth saying. */
  private updateMarks(): void {
    const { inOut } = this.state.project;
    const range = `Loop ${formatTenths(inOut.in ?? 0)} – ${formatTenths(inOut.out ?? timelineEnd(this.state.timeline))}`;
    this.loopReadout.hidden = !this.looping;
    if (this.loopReadout.textContent !== range) this.loopReadout.textContent = range;
    const badges = monitorBadges(this.state.timeline, this.plans.at(this.playhead.time));
    const shown = badges.map((badge) => `${badge.id}:${badge.text}`).join('|');
    if (this.badges.dataset.marks === shown) return;
    this.badges.dataset.marks = shown;
    this.badges.replaceChildren(
      ...badges.map((badge) =>
        el('span', {
          class: 'studio-badge',
          text: badge.text,
          attrs: { 'data-badge': badge.id, 'data-tip': badge.tip },
        }),
      ),
    );
  }

  /** Reads the library's files again and draws what depends on them. */
  private async refreshFiles(): Promise<void> {
    const before = assetsVersion();
    await refreshAssets();
    if (assetsVersion() === before) return;
    this.inspector.redraw();
    this.library.update();
    this.timeline.update();
    this.updateOffline();
  }

  /** Shows the "Media offline" card where a picture or video of the playhead's frame is missing. */
  private updateOffline(): void {
    this.monitor.showOffline(
      offlineCards(this.config.state, this.config.boxes(), this.playhead.time),
    );
  }

  /** A library item dropped on a track of the timeline. */
  private dropItem(item: LibraryItem, drop: DropTarget): void {
    void addAndReport(
      this.config.state,
      item,
      { scene: this.scenes.shown ?? 'gameplay', playhead: this.playhead.time, drop },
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

  private previewWhole(): void {
    const problem = this.exportProblem();
    if (problem !== null) {
      this.config.toast(problem, 'error');
      return;
    }
    const { controller, state, toast } = this.config;
    previewWholeVideo({
      controller,
      state,
      preview: this.preview,
      plans: this.plans,
      playhead: this.playhead,
      timeline: this.timeline,
      time: this.time(),
      toast,
    });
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
      if (this.config.state.dragging || this.timeline.dragging || this.preview.running) {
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
    if (this.config.state.dragging || this.timeline.dragging || this.preview.running) {
      if (action.type !== 'toggle' || !this.preview.running) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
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
   * Esc in the studio: cancels a drag, stops a preview, drops the selection. With nothing to
   * cancel it does nothing, so that a press too many loses no work: it neither closes the studio
   * (E does) nor goes back to the library as the player's Esc does; in fullscreen it still leaves
   * fullscreen. Returns whether the key is taken from the player.
   */
  private escape(): boolean {
    if (this.open && this.workspaces.thumbnail) {
      return this.workspaces.escape() || !this.config.isFullScreen();
    }
    if (this.nudging.cancel()) return true;
    if (this.monitor.cancel() || this.timeline.cancel()) return true;
    if (this.preview.running) {
      this.config.controller.endOverride();
      return true;
    }
    if (!this.open) return false;
    const { state } = this.config;
    if (this.timeline.razorOn) {
      this.timeline.setRazor(false);
      return true;
    }
    if (state.element !== null || state.hasSelection) {
      state.selectElement(null);
      state.select({});
      return true;
    }
    return !this.config.isFullScreen();
  }

  destroy(): void {
    this.nudging.dispose();
    // The state outlives the studio (a playback reloaded with another skin makes a new one).
    this.unsubscribe();
    this.resizeObserver.disconnect();
    this.layout.dispose();
    this.lifetime.abort();
    cancelAnimationFrame(this.frame);
    this.preview.destroy();
    this.workspaces.destroy();
    this.config.scenes.destroy();
    this.monitor.dispose();
    this.timeline.destroy();
    for (const part of [this.library.element, this.monitorHead, this.inspector.element]) {
      part.remove();
    }
  }
}
