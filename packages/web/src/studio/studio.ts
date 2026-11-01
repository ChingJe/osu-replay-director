/**
 * The studio: the player's second state (E, or the "Studio" button), one screen with the
 * player. Around the player's picture, which becomes the monitor (the renderer itself, so that
 * the preview is the video), it puts the library (presets, elements, layers) at the left, the
 * inspector at the right and the timeline below; the player's controls stay under the monitor.
 * It edits the project (`StudioState`): the layout, live on the monitor and in the panels, and
 * the time line (the gameplay clips the segments mode once kept, the intro and outro, the
 * transitions, the elements' spans). Every edit can be undone (Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y)
 * and is kept with the project.
 */

import { BUILTIN_STYLES } from '@ord/core';
import type { ComponentTheme, LayoutRect, PlacedElement } from '@ord/core';
import { timelineEnd } from '@ord/core/edit';
import type { PlayFacts } from '@ord/core/edit';
import { el } from '../dom.ts';
import { STUDIO_SHORTCUTS, matchShortcut, matchTimelineKey } from '../keys/shortcuts.ts';
import type { KeyPress, StudioAction } from '../keys/shortcuts.ts';
import type { TimelineAction } from '../keys/timeline-keys.ts';
import { controlUsesKey } from '../keys/control-keys.ts';
import { icon } from '../ui/icons.ts';
import { Select } from '../ui/select.ts';
import type { ToastKind } from '../ui/toast.ts';
import type { Prefs } from '../prefs.ts';
import type { ProfileLibrary } from '../profiles-ui/profile-library.ts';
import type { ControlledSession, FrameOverride } from '../play/playback-controller.ts';
import { PlanPreview } from './plan-preview.ts';
import type { MarkersContent } from '../play/timeline-markers-view.ts';
import type { TimelineRange } from '../playback/timeline-range.ts';
import { windowAssetMedia } from '../render/media/asset-media.ts';
import type { ElementClock } from '../render/types.ts';
import { refreshAssets } from '../assets/asset-catalogue.ts';
import { keepWhileOpen } from '../assets/asset-keep.ts';
import { libraryFileChooser } from './asset-chooser.ts';
import { Inspector } from './inspector.ts';
import { StudioPlayhead } from './studio-playhead.ts';
import { runStudioAction } from './studio-actions.ts';
import { PlanSource } from './plan-source.ts';
import { toolButton } from './tool-button.ts';
import {
  canDelete,
  canHide,
  deleteElement,
  elementName,
  moveRect,
  roundRect,
  updateElement,
} from './layout-edit.ts';
import { LibraryPanel } from './library-panel.ts';
import { Monitor } from './monitor.ts';
import type { SceneMonitor } from './scene-monitor.ts';
import { StudioScenes } from './studio-scenes.ts';
import type { StudioState } from './studio-state.ts';
import { StudioWorkspaces } from './studio-workspaces.ts';
import { Nudge } from './nudge.ts';
import { sameVideo } from '../playback/video-look.ts';
import type { ProjectVideo } from '../playback/video-look.ts';
import type { ThumbnailHost } from './studio-workspaces.ts';
import { StudioTimeline } from './timeline/timeline.ts';
import { sceneName, formatTenths } from './timeline/labels.ts';
import { videoTimeOfBeatmap } from './timeline/playhead.ts';

/** The beatmap's breaks, beatmap ms. */
export interface PlaySpan {
  readonly start: number;
  readonly end: number;
}

/** What the studio uses of the playback controller. */
export interface StudioController {
  readonly current: {
    readonly session: ControlledSession;
    readonly renderer: { setHudShown(shown: boolean, scenes?: boolean): void };
  } | null;
  readonly hudHidden: boolean;
  readonly speed: number;
  scrubStart(): void;
  scrub(time: number): void;
  scrubEnd(): void;
  /** Pauses and moves the playback to beatmap time `time`. */
  seekTo(time: number): void;
  playPause(): void;
  readonly playing: boolean;
  setOverride(override: FrameOverride<ControlledSession> | null): void;
  endOverride(): void;
  wake(): void;
  pause(): void;
}

export interface StudioConfig {
  /** The playback screen, marked `data-studio` while the studio is open; the panels go in it. */
  readonly screen: HTMLElement;
  /** What the picture is in (the monitor's layer goes over it). */
  readonly view: HTMLElement;
  /** The element the renderer's canvas is in. */
  readonly stage: HTMLElement;
  readonly state: StudioState;
  readonly controller: StudioController;
  /** Draws the video's scenes on the monitor; the studio destroys it with itself. */
  readonly scenes: SceneMonitor;
  /** The project's component theme as the video has it. */
  theme(): Readonly<ComponentTheme>;
  /** Draws the project as it is now (the renderer takes its layout). */
  redraw(): void;
  /** The boxes of the elements as drawn now, reference pixels; empty before the picture loads. */
  boxes(): ReadonlyMap<string, LayoutRect>;
  readonly range: TimelineRange;
  /** The play's facts: its extent, rate and the song. */
  readonly facts: Readonly<PlayFacts>;
  /** The project's frame length, ms. */
  frameMs(): number;
  readonly markers: MarkersContent;
  readonly breaks: readonly PlaySpan[];
  setMuted(muted: boolean): void;
  ensureAudio(): void;
  toast(message: string, kind?: ToastKind): void;
  /** Whether the window is full screen (Esc then leaves it first). */
  isFullScreen(): boolean;
  /** The studio opened or closed (the picture's area changed). */
  onToggle(open: boolean): void;
  /** The user's style profiles. */
  readonly profiles: ProfileLibrary;
  /** The player's settings now. */
  prefs(): Prefs;
  /** Applies settings a style profile gives (the skin, the gameplay look, Auto, the export). */
  applyPrefs(next: Prefs): void;
  /** Where the thumbnail's data comes from. */
  readonly thumbnail: ThumbnailHost;
}

/** The studio's action of a key press: its table's keys, and Ctrl+Z, Ctrl+Shift+Z, Ctrl+Y. */
export function studioKey(press: KeyPress): StudioAction | null {
  if (press.ctrlKey !== press.metaKey && !press.altKey) {
    if (press.code === 'KeyZ') return { type: press.shiftKey ? 'redo' : 'undo' };
    if (press.code === 'KeyY' && !press.shiftKey) return { type: 'redo' };
    return null;
  }
  return matchShortcut(STUDIO_SHORTCUTS, press)?.action ?? null;
}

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
  private readonly monitorHead: HTMLElement;
  private readonly sceneReadout: HTMLElement;
  private readonly safeButton: HTMLButtonElement;
  private readonly undoButton: HTMLButtonElement;
  private readonly redoButton: HTMLButtonElement;
  private readonly lengthText: HTMLElement;
  private readonly hudSelect: Select<'continue' | 'hide'>;
  private readonly preview: PlanPreview;
  private readonly scenes: StudioScenes;
  private readonly plans: PlanSource;
  private readonly playhead: StudioPlayhead;
  private readonly lifetime = new AbortController();
  private readonly unsubscribe: () => void;
  private readonly resizeObserver: ResizeObserver;
  /** Arrow keys held down: their moves show live and become one step when they stop. */
  private readonly nudging: Nudge<LayoutRect>;
  private open = false;
  private looping = false;
  /** The element clock of the preview (`VideoLook.clock`): see {@link elementTime}. */
  readonly clock: ElementClock = (time) => this.elementTime(time);
  /** The project the video was last drawn from. */
  private drawn: ProjectVideo | null = null;
  private frame = 0;

  constructor(config: StudioConfig) {
    this.config = config;
    const { state } = config;
    this.nudging = new Nudge<LayoutRect>({
      show: (id, box, dx, dy) =>
        state.preview({
          layout: updateElement(state.committed.layout, id, {
            rect: roundRect(moveRect(box, dx, dy)),
          }),
        }),
      finish: (id) => {
        const element = state.committed.layout.elements.find((entry) => entry.id === id);
        state.finish(`Nudge ${element === undefined ? 'element' : elementName(element)}`);
      },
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
      boxes: () => config.boxes(),
      styleName,
    });
    this.inspector = new Inspector({
      state,
      boxes: () => config.boxes(),
      facts: () => config.facts,
      frameMs: () => config.frameMs(),
      files: libraryFileChooser((message, kind) => config.toast(message, kind)),
    });
    // The names of the pictures, once the library's files are read; a picture loaded or an
    // animation's frame decoded shows on the next frame, even while paused.
    void refreshAssets().then(() => this.inspector.redraw());
    const stop = windowAssetMedia().subscribe(() => config.controller.wake());
    this.lifetime.signal.addEventListener('abort', stop);
    this.library = new LibraryPanel({
      state,
      styleName,
      scene: () => this.scenes.shown ?? 'gameplay',
      profiles: config.profiles,
      prefs: () => config.prefs(),
      applyPrefs: (next) => config.applyPrefs(next),
      toast: (message, kind) => config.toast(message, kind),
    });

    this.undoButton = toolButton(
      'Undo',
      'Undo',
      'undo',
      () => this.act({ type: 'undo' }),
      'Ctrl+Z',
    );
    this.redoButton = toolButton(
      'Redo',
      'Redo',
      'redo',
      () => this.act({ type: 'redo' }),
      'Ctrl+Shift+Z',
    );
    this.lengthText = el('span', { class: 'studio-length', attrs: { 'data-studio': 'length' } });
    this.hudSelect = new Select<'continue' | 'hide'>({
      label: 'HUD across cuts',
      prefix: 'HUD at cuts',
      name: 'studio-hud',
      small: true,
      options: [
        { value: 'continue', label: 'Continues' },
        { value: 'hide', label: 'Hides' },
      ],
      value: state.timeline.hudContinuity,
      onChange: (value) =>
        state.commit(
          { timeline: { ...state.timeline, hudContinuity: value } },
          'HUD at cuts',
          false,
        ),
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
      tools: [
        toolButton(
          'Preview',
          'Preview the whole video',
          'preview',
          () => this.act({ type: 'preview' }),
          'player.preview',
        ),
        this.hudSelect.element,
        this.undoButton,
        this.redoButton,
        this.lengthText,
      ],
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
    this.monitorHead = el('div', { class: 'studio-panel__head studio-monhead' }, [
      el('span', { class: 'studio-panel__title', text: 'Program' }),
      el('span', { class: 'studio-readout' }, [el('span', { text: 'Scene ' }), this.sceneReadout]),
      el('span', { class: 'studio-readout', text: 'Fit 1920×1080' }),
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
      this.workspaces.show('video');
      this.endNudge();
      this.monitor.cancel();
      this.timeline.cancel();
      controller.endOverride();
      this.scenes.showStill(null);
    } else {
      this.library.update();
      this.inspector.update();
      this.timeline.update();
      this.updateStatus();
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
  }

  private changed(change: 'project' | 'selection' | 'status'): void {
    const { state } = this.config;
    if (change === 'status') {
      this.timeline.updateStatus();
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
    if (!this.open) return;
    // The panels and the status are drawn once per frame, however many changes a drag makes.
    if (this.frame !== 0) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.updateStatus();
      if (this.workspaces.thumbnail) {
        this.workspaces.update();
        return;
      }
      this.inspector.update();
      this.library.update();
      this.timeline.update();
      this.hudSelect.setValue(state.timeline.hudContinuity);
    });
  }

  private updateStatus(): void {
    const { state } = this.config;
    const { name: preset, edited } = this.library.presets.status();
    this.status.replaceChildren(
      el('span', { text: 'Preset ' }),
      el('b', { text: preset ?? 'Default' }),
    );
    if (edited) {
      this.status.append(el('span', { class: 'studio-edited', text: 'edited' }));
    }
    this.undoButton.disabled = state.undoLabel === null;
    this.redoButton.disabled = state.redoLabel === null;
    this.undoButton.dataset.tip =
      state.undoLabel === null ? 'Nothing to undo' : `Undo: ${state.undoLabel}`;
    this.redoButton.dataset.tip =
      state.redoLabel === null ? 'Nothing to redo' : `Redo: ${state.redoLabel}`;
    const end = timelineEnd(state.timeline);
    this.lengthText.textContent = end <= 0 ? 'No video' : `Video ${formatTenths(end)}`;
    this.lengthText.dataset.problem = String(end <= 0);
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
    const shown = this.scenes.shown;
    const scene = shown === null ? this.playhead.picture() : sceneName(shown);
    if (this.sceneReadout.textContent !== scene) this.sceneReadout.textContent = scene;
  }

  private toggleLoop(): void {
    this.looping = !this.looping;
    this.timeline.setLoop(this.looping);
    this.state.say(this.looping ? 'Loop on' : 'Loop off');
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
    });
    if (!done) this.timeline.run(action, alone);
  }

  /**
   * Moves the selected element by `dx`, `dy`: the moves of keys held down (or pressed in quick
   * succession) show live and become one step of the history once they stop.
   */
  private nudge(dx: number, dy: number): void {
    const { state } = this.config;
    const id = state.element;
    if (id === null) return;
    // The box the moves start from: the one drawn before the first of them.
    this.nudging.move(id, dx, dy, () => {
      const element = state.layout.elements.find((entry) => entry.id === id);
      return element === undefined || element.locked ? undefined : this.config.boxes().get(id);
    });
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
    const { controller, state } = this.config;
    controller.endOverride();
    const returnTo = this.time();
    const preview = this.preview;
    const durationMs = timelineEnd(state.timeline);
    controller.setOverride({
      frame: (session) => preview.frame(session),
      end: () => {
        preview.end();
        this.playhead.showPicture();
      },
    });
    preview.start({
      plan: (ms) => this.plans.at(ms)!,
      clockRate: state.timeline.clockRate,
      durationMs,
      speed: 1,
      from: 0,
      label: 'Previewing the whole video',
      returnTo,
      progress: (ms) => {
        if (ms !== null) this.timeline.setPlayhead(ms);
      },
      finished: () => this.config.toast('Preview finished'),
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
      // hidden (Space on a button would start it, an arrow on a checkbox seek it).
      if (this.open && this.workspaces.thumbnail) event.stopPropagation();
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
    // The arrows move an element only when one is selected; else they are the player's jumps.
    if (action.type === 'nudge' && this.config.state.element === null) return;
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
    if (state.element !== null || state.clip !== null || state.selected.tracks.length > 0) {
      state.selectElement(null);
      state.select({ clips: [], tracks: [], group: null, unit: null });
      return true;
    }
    return !this.config.isFullScreen();
  }

  destroy(): void {
    this.nudging.dispose();
    // The state outlives the studio (a playback reloaded with another skin makes a new one).
    this.unsubscribe();
    this.resizeObserver.disconnect();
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
