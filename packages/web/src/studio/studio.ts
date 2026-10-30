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
import type {
  ComponentTheme,
  LayoutRect,
  PlacedElement,
  PlayExtent,
  TimelineClip,
} from '@ord/core';
import { el } from '../dom.ts';
import { STUDIO_SHORTCUTS, matchShortcut } from '../keys/shortcuts.ts';
import type { KeyPress, StudioAction } from '../keys/shortcuts.ts';
import { controlUsesKey } from '../keys/control-keys.ts';
import { icon } from '../ui/icons.ts';
import { createSwitch } from '../ui/switch.ts';
import { Select } from '../ui/select.ts';
import type { ToastKind } from '../ui/toast.ts';
import type { Prefs } from '../prefs.ts';
import type { ProfileLibrary } from '../profiles-ui/profile-library.ts';
import type { ControlledSession, FrameOverride } from '../play/playback-controller.ts';
import { ProgramPreview } from './program-preview.ts';
import type { MarkersContent } from '../play/timeline-markers-view.ts';
import type { TimelineRange } from '../playback/timeline-range.ts';
import { windowAssetMedia } from '../render/media/asset-media.ts';
import type { ElementClock } from '../render/types.ts';
import { refreshAssets } from '../assets/asset-catalogue.ts';
import { keepWhileOpen } from '../assets/asset-keep.ts';
import { libraryFileChooser } from './asset-chooser.ts';
import { formatTenths } from './clip-names.ts';
import { Inspector } from './inspector.ts';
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
import { sceneName } from './scene-inspector.ts';
import { StudioProgram } from './studio-program.ts';
import { StudioScenes } from './studio-scenes.ts';
import type { StudioState } from './studio-state.ts';
import { StudioWorkspaces } from './studio-workspaces.ts';
import { Nudge } from './nudge.ts';
import { sameVideo } from '../playback/video-look.ts';
import type { ProjectVideo } from '../playback/video-look.ts';
import type { ThumbnailHost } from './studio-workspaces.ts';
import { StudioTimeline } from './studio-timeline.ts';
import {
  clipBounds,
  deleteClip,
  fitToPlay,
  gameplayClips,
  setHudContinuity,
  splitAt,
  trimClip,
} from './timeline-edit.ts';
import type { PlaySpan } from './timeline-edit.ts';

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
  readonly play: PlayExtent;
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
  private readonly preview: ProgramPreview;
  private readonly scenes: StudioScenes;
  private readonly lifetime = new AbortController();
  private readonly unsubscribe: () => void;
  private readonly resizeObserver: ResizeObserver;
  private readonly play: PlaySpan;
  /** Arrow keys held down: their moves show live and become one step when they stop. */
  private readonly nudging: Nudge<LayoutRect>;
  private open = false;
  private snap = true;
  /** The program the time line makes. */
  private readonly program: StudioProgram;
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
    // What the time line can keep: the play as it starts (with the intro skipped or not) and
    // ends (where it fails), within the timeline's range.
    this.play = { start: config.play.start, end: Math.min(config.range.end, config.play.end) };
    this.program = new StudioProgram(() => state.timeline, config.play);
    // A project kept from a longer play, or before the intro was skipped, may have clips outside
    // this one, of which no video can be made: it is fitted to it, and the user told.
    const fitted = fitToPlay(state.committed.timeline, this.play);
    if (fitted.changed) {
      state.reset({ ...state.committed, timeline: fitted.timeline });
      config.toast('The timeline had parts outside this play; they were cut to fit it.', 'warning');
    }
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

    this.monitor = new Monitor({
      view: config.view,
      state,
      boxes: () => config.boxes(),
      styleName,
    });
    const play = this.play;
    this.inspector = new Inspector({
      state,
      boxes: () => config.boxes(),
      play,
      clockRate: config.play.clockRate,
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

    const tool = (
      label: string,
      tip: string,
      name: string,
      action: () => void,
      kbd?: string,
    ): HTMLButtonElement => {
      const button = el('button', {
        class: 'btn btn--ghost btn--sm',
        text: label,
        attrs: {
          type: 'button',
          'data-tip': tip,
          'data-studio': name,
          ...(kbd === undefined
            ? {}
            : kbd.startsWith('player.')
              ? { 'data-tip-shortcut': kbd }
              : { 'data-kbd': kbd }),
        },
      });
      button.addEventListener('click', action);
      return button;
    };
    this.undoButton = tool('Undo', 'Undo', 'undo', () => this.act({ type: 'undo' }), 'Ctrl+Z');
    this.redoButton = tool(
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
        state.commit({ timeline: setHudContinuity(state.timeline, value) }, 'HUD at cuts', false),
    });
    this.timeline = new StudioTimeline({
      state,
      range: config.range,
      play,
      clockRate: config.play.clockRate,
      markers: config.markers,
      breaks: config.breaks,
      playhead: () => this.time(),
      scrub: {
        scrubStart: () => config.controller.scrubStart(),
        scrub: (time) => config.controller.scrub(time),
        scrubEnd: () => config.controller.scrubEnd(),
      },
      snapping: () => this.snap,
      tools: [
        tool(
          'Split',
          'Split the gameplay clip at the playhead',
          'split',
          () => this.act({ type: 'split' }),
          'player.segmentSplit',
        ),
        tool(
          'Preview',
          'Preview the whole video',
          'preview',
          () => this.act({ type: 'preview' }),
          'player.segmentPreview',
        ),
        createSwitch({
          label: 'Snap',
          checked: true,
          name: 'studio-snap',
          onChange: (checked) => {
            this.snap = checked;
          },
        }),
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
    this.preview = new ProgramPreview(
      {
        stage: config.stage,
        // The scenes' elements follow the user's "hide UI" alone.
        setHudShown: (shown) => this.showHud(shown),
        setMuted: (muted) => config.setMuted(muted),
        ensureAudio: () => config.ensureAudio(),
        playbackSpeed: () => config.controller.speed,
        sceneName: (clip) => sceneName(clip.scene),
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
    } else {
      this.library.update();
      this.inspector.update();
      this.timeline.update();
      this.updateStatus();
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

  private changed(change: 'project' | 'selection'): void {
    const { state } = this.config;
    if (change === 'project' && (this.drawn === null || !sameVideo(this.drawn, state.project))) {
      this.drawn = state.project;
      this.config.redraw();
      this.config.controller.wake();
    }
    this.monitor.draw();
    this.scenes.sync(this.open, this.preview.running);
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
    const program = this.program.get();
    this.lengthText.textContent =
      program === null ? 'No video' : `Video ${formatTenths(program.durationMs)}`;
    this.lengthText.dataset.problem = String(program === null);
  }

  /** The element clock at beatmap time `time`: the preview's while it runs, else the export's. */
  elementTime(time: number): number | null {
    return this.preview.running ? this.preview.elementTime : this.program.elementTimeAt(time);
  }

  /** The preview's HUD: the gameplay's as its frame has it; the scenes' as the user's toggle. */
  private showHud(shown: boolean): void {
    const hidden = this.config.controller.hudHidden;
    this.config.controller.current?.renderer.setHudShown(shown && !hidden, !hidden);
  }

  /** Why the project cannot be exported now; null when it can. */
  exportProblem(): string | null {
    return this.program.get() === null
      ? 'The timeline keeps nothing of the play: fix it in the studio before exporting.'
      : null;
  }

  /** Follows the playhead (the player's panel calls it on every update). */
  setTime(time: number): void {
    if (!this.open) return;
    // The picture is refitted after its area changes; the layer follows it.
    this.place();
    this.timeline.setTime(time);
    const shown = this.scenes.shown;
    const scene = shown === null ? this.sceneAt(time) : sceneName(shown);
    if (this.sceneReadout.textContent !== scene) this.sceneReadout.textContent = scene;
  }

  /** What the monitor shows at beatmap time `time`: a gameplay clip, or a part not in the video. */
  private sceneAt(time: number): string {
    const clips = gameplayClips(this.config.state.timeline);
    const index = clips.findIndex((clip) => {
      const bounds = clipBounds(clip, this.play);
      return bounds.start <= time && time < bounds.end;
    });
    if (index < 0) return 'Skipped (not in the video)';
    return clips.length > 1 ? `Gameplay ${index + 1}` : 'Gameplay';
  }

  // ---- Actions -------------------------------------------------------------------------

  private act(action: StudioAction): void {
    const { state, toast } = this.config;
    const { play } = this;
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
      case 'split': {
        const next = splitAt(state.timeline, this.time(), play);
        if (next === null)
          toast(
            'Nothing to split here: the playhead must be inside a gameplay clip, away from its edges',
          );
        else state.commit({ timeline: next }, 'Split clip', false);
        return;
      }
      case 'in':
      case 'out': {
        const time = this.time();
        const clip = this.clipAround(time);
        const next =
          clip === null
            ? null
            : trimClip(state.timeline, clip.id, action.type === 'in' ? 'start' : 'end', time, play);
        if (next === null) toast('Nothing to trim here');
        else
          state.commit(
            { timeline: next },
            action.type === 'in' ? 'Trim clip start' : 'Trim clip end',
            false,
          );
        return;
      }
      case 'delete': {
        // What was selected last: a clip of the timeline, or an element of the monitor.
        const clip =
          state.lastSelected === 'clip'
            ? state.timeline.clips.find((entry) => entry.id === state.clip)
            : undefined;
        if (clip !== undefined) {
          if (clip.kind !== 'gameplay') return;
          const next = deleteClip(state.timeline, clip.id);
          if (next !== null) {
            state.commit({ timeline: next }, 'Delete clip', false);
            state.selectClip(null);
          }
          return;
        }
        if (state.lastSelected !== 'element') return;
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

  /** The gameplay clip `time` is in, or the nearest one's that starts after it or ends before it. */
  private clipAround(time: number): TimelineClip | null {
    const clips = gameplayClips(this.config.state.timeline);
    const { play } = this;
    return (
      clips.find((clip) => {
        const bounds = clipBounds(clip, play);
        return bounds.start <= time && time <= bounds.end;
      }) ??
      clips.find((clip) => clipBounds(clip, play).start > time) ??
      clips.at(-1) ??
      null
    );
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
    const program = this.program.get();
    if (program === null) {
      this.config.toast(this.exportProblem()!, 'error');
      return;
    }
    const { controller } = this.config;
    controller.endOverride();
    const returnTo = this.time();
    const preview = this.preview;
    controller.setOverride({
      frame: (session) => preview.frame(session),
      end: () => {
        preview.end();
        this.scenes.sync(this.open, false);
      },
    });
    preview.start({
      timeline: program,
      speed: 1,
      label: 'Previewing the whole video',
      returnTo,
      progress: () => {},
      finished: () => this.config.toast('Preview finished'),
    });
  }

  // ---- Keys ----------------------------------------------------------------------------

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
    if (state.element !== null || state.clip !== null) {
      state.selectElement(null);
      state.selectClip(null);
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
    for (const part of [
      this.library.element,
      this.monitorHead,
      this.inspector.element,
      this.timeline.element,
    ])
      part.remove();
  }
}
