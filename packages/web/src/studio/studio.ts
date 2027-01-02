/**
 * The studio: the player's second state (E, or the "Edit video" button), one screen with the
 * player. Around the picture, which becomes the monitor (the video itself, drawn from its frame
 * plan and played with its mix by the preview: see `control/preview-control.ts`), it puts the library
 * (layouts, elements, layers) at the left, the inspector at the right and the timeline below; the
 * player's controls stay under the monitor and play the video in video time.
 * It edits the project (`StudioState`): the layout, live on the monitor and in the panels, and
 * the edit time line (its tracks, groups, clips, links, on the timeline panel).
 * Every edit can be undone (Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y) and is kept with the project.
 */

import type { AssetRef, CardPlaceJudge } from '@ord/core';
import { restoreViewWhenLaidOut, resumeWhenReady } from './control/resume.ts';
import { restoreUntouched, withTouched } from './control/studio-view.ts';
import { studioFacts } from './studio-facts.ts';
import type { StudioFacts } from './studio-facts.ts';
import type { StudioView } from './control/studio-view.ts';
import { playsOf, shapeOf, timelineEnd } from '@ord/core/edit';
import type { ProjectMediaParams } from '@ord/core/edit';
import { el } from '../dom.ts';
import { showToast } from '../ui/toast.ts';
import { closePlayerFill } from '../ui/player-fill-list.ts';
import type { StudioAction } from '../keys/shortcuts.ts';
import type { TimelineAction } from '../keys/timeline-keys.ts';
import type { StudioLayout } from './workspace/panel-layout.ts';
import type { StudioToolbarParts } from './transport/tools.ts';
import type { StudioPreview } from './control/preview-control.ts';
import { leaveHalfDone } from '../project/half-done.ts';
import { refreshAssets } from '../assets/asset-catalogue.ts';
import type { IoControls } from './transport/io-controls.ts';
import { setStudioOpen } from '../audio/volume-sync.ts';
import { type ListenControl, listenGain } from './transport/listen-control.ts';
import type { ShapeSwitch } from './versions/shape-switch.ts';
import type { SaveStatusChip } from './versions/save-status.ts';
import { askRename, askSaveAs } from './versions/version-actions.ts';
import type { VersionMenu } from './versions/version-menu.ts';
import type { Inspector } from './panel/inspector.ts';
import type { WebsiteStatus } from '../project/website-status.ts';
import type { StudioPlayhead } from './control/playhead.ts';
import { historyMessage, runStudioAction } from './control/actions.ts';
import type { PlanSource } from './preview/plan-source.ts';
import { addAndReport } from './library/library-add.ts';
import { projectMediaParams } from './media/project-media-params.ts';
import type { LibraryItem } from './library/library-add.ts';
import type { ItemContext } from './drop/item-drop.ts';
import type { DropWhere } from './drop/file-drops.ts';
import { handleDroppedFiles } from './drop/dropped-files.ts';
import { closeLibraryCard } from './drop/library-card.ts';
import type { PendingPlacements } from './drop/pending-placements.ts';
import type { LibraryPanel } from './library/library-panel.ts';
import { assetsVersion } from '../assets/asset-catalogue.ts';
import type { Monitor } from './monitor/monitor.ts';
import type { MonitorHeader } from './monitor/monitor-header.ts';
import { FrameSaver } from './monitor/save-frame.ts';
import type { MonitorZoom } from './monitor/monitor-zoom.ts';
import type { MonitorNudge } from './monitor/monitor-nudge.ts';
import type { StudioKeys } from './control/keys.ts';
import type { StudioChange, StudioState } from '../project/studio-state.ts';
import type { StudioWorkspaces, ThumbnailHost } from './workspace/workspaces.ts';
import { buildStudio } from './build-studio.ts';
import { faceStudioButton } from './control/studio-button.ts';
import { sameVideo } from '../playback/video-look.ts';
import type { PlayerTiming, ProjectVideo } from '../playback/video-look.ts';
import type { StudioConfig } from './control/config.ts';
import type { Mixer } from './mixer/mixer-panel.ts';
import type { StudioTimeline } from './timeline/timeline.ts';
import { placeAtPlayer } from './timeline/playhead.ts';
import { sceneName } from './timeline/labels.ts';

/** How often the inspector follows the playhead while it plays, ms. */
const PANEL_INTERVAL_MS = 120;

const shownIn = new WeakMap<StudioState, Studio>();

export class Studio {
  /** The top bar's button that opens and closes it. */
  readonly button: HTMLButtonElement;
  /** The top bar's project and layout preset status. */
  readonly status: HTMLElement;
  /** The header's project name and save state. */
  readonly saveStatus: HTMLElement;
  /** `Compare with…` of the header; null where the play cannot be compared (Auto's). */
  readonly compareButton: HTMLElement | null;
  /** The In and Out controls for the transport row under the monitor. */
  readonly inOutControls: HTMLElement;
  /** The listening volume for the transport row, right of the In and Out controls. */
  readonly listenControl: HTMLElement;
  /** The video's and the thumbnail's workspaces, and the top bar's switch between them. */
  readonly workspaces: StudioWorkspaces;
  private readonly config: StudioConfig;
  private readonly monitor: Monitor;
  private readonly inspector: Inspector;
  private readonly library: LibraryPanel;
  private readonly timeline: StudioTimeline;
  private readonly mixer: Mixer;
  private readonly toolbar: StudioToolbarParts;
  /** Stops following the layout preset library. */
  private readonly stopLayoutPresets: () => void;
  private readonly layout: StudioLayout;
  private readonly monitorHead: MonitorHeader;
  private readonly website: WebsiteStatus;
  private readonly zoom: MonitorZoom;
  private readonly preview: StudioPreview;
  private readonly io: IoControls;
  private readonly listen: ListenControl;
  private readonly saved: SaveStatusChip;
  private readonly shape: ShapeSwitch;
  private readonly versionMenu: VersionMenu;
  private readonly plans: PlanSource;
  private readonly playhead: StudioPlayhead;
  private readonly lifetime: AbortController;
  private readonly unsubscribe: () => void;
  private readonly resizeObserver: ResizeObserver;
  /** Arrow keys held down: their moves show live and become one step when they stop. */
  private readonly nudging: MonitorNudge;
  private readonly keys: StudioKeys;
  private readonly frames: FrameSaver;
  /** The places held for files being imported. */
  private readonly pending: PendingPlacements;
  /** Files let go are being looked at, or the import panel for them is open. */
  private dropping = false;
  private open = false;
  /** The playhead and the view are still to be put back after another load. */
  private placing = false;
  private viewing = false;
  /** What the load before handed over, while it is not put back. */
  private pendingVideo: { time: number; playing: boolean } | null = null;
  private pendingView: StudioView | null = null;
  /** The parts of the studio the user has used since it was made (they keep what they did). */
  private readonly touched = {
    timeline: false,
    library: false,
    inspector: false,
    workspaces: false,
  };
  private looping = false;
  /** What the player's renderer reads of the time line (see `playerTiming`). */
  readonly timing: PlayerTiming;
  /** The project the video was last drawn from. */
  private drawn: ProjectVideo | null = null;
  private frame = 0;
  /** The frame that draws the fields again after a refused edit (see `changed`). */
  private settledFrame = 0;
  /** When the inspector was last drawn for the playhead moving (`performance.now`). */
  private panelDrawn = 0;
  /** Whether the monitor header last said how far an exact frame is. */
  private exactShown = false;

  private readonly playerClock: PlayerTiming['clock'];

  constructor(playerClock: PlayerTiming['clock'], config: StudioConfig) {
    this.config = config;
    this.playerClock = playerClock;
    const parts = buildStudio(config, {
      isOpen: () => this.open,
      isLooping: () => this.looping,
      toggle: () => this.toggle(),
      toggleLoop: () => this.toggleLoop(),
      act: (action) => this.act(action),
      runTimeline: (action, alone) => this.runTimeline(action, alone),
      saveAs: () => this.saveAs(),
      renameProject: () => this.renameProject(),
      saveFrame: () => void this.frames.save(),
      refreshFiles: () => this.refreshFiles(),
      filesChanged: () => this.filesChanged(),
      seekVideo: (ms) => this.seekVideo(ms),
      updateMarks: () => this.updateMarks(),
      updateStatus: () => this.updateStatus(),
      dropItem: (item, where) => this.dropItem(item, where),
      itemContext: () => this.itemContext(),
      dropFiles: (files, where) => this.dropFiles(files, where),
      place: () => this.place(),
      changed: (change) => this.changed(change),
      listenGain: () => this.listenGain(),
    });
    this.layout = parts.layout;
    this.nudging = parts.nudging;
    this.button = parts.button;
    this.status = parts.status;
    this.io = parts.io;
    this.listen = parts.listen;
    this.shape = parts.shape;
    this.versionMenu = parts.versionMenu;
    this.saved = parts.saved;
    this.plans = parts.plans;
    this.timing = parts.timing;
    this.playhead = parts.playhead;
    this.monitor = parts.monitor;
    this.inspector = parts.inspector;
    this.library = parts.library;
    this.toolbar = parts.toolbar;
    this.mixer = parts.mixer;
    this.timeline = parts.timeline;
    this.zoom = parts.zoom;
    this.monitorHead = parts.monitorHead;
    this.website = parts.website;
    this.workspaces = parts.workspaces;
    this.preview = parts.preview;
    this.keys = parts.keys;
    this.pending = parts.pending;
    this.resizeObserver = parts.resizeObserver;
    this.lifetime = parts.lifetime;
    this.stopLayoutPresets = parts.stopLayoutPresets;
    this.unsubscribe = parts.unsubscribe;
    this.inOutControls = parts.io.element;
    this.listenControl = parts.listen.element;
    this.saveStatus = parts.saved.element;
    this.compareButton = parts.compare?.element ?? null;
    this.frames = new FrameSaver({
      state: config.state,
      shown: () => this.open && !this.workspaces.thumbnail,
      title: () => config.parts().data.parsed.metadata.title,
      draw: () => this.preview.framePicture(),
      busy: (on) => this.monitorHead.setSavingFrame(on),
      arrived: (sha256) => this.library.markArrived(sha256),
      use: (picture) => shownIn.get(config.state)?.useInThumbnail(picture),
      toast: showToast,
    });
    this.watchTouches();
    shownIn.set(config.state, this);
    this.changed('project');
  }

  /** Notes which parts the user uses, so that a view put back later leaves them alone. */
  private watchTouches(): void {
    const parts = [
      [this.timeline.element, 'timeline'],
      [this.library.element, 'library'],
      [this.inspector.element, 'inspector'],
      [this.workspaces.element, 'workspaces'],
    ] as const;
    for (const [element, part] of parts) {
      for (const type of ['wheel', 'pointerdown', 'keydown']) {
        element.addEventListener(
          type,
          () => {
            this.touched[part] = true;
          },
          { capture: true, passive: true, signal: this.lifetime.signal },
        );
      }
    }
  }

  get active(): boolean {
    return this.open;
  }

  /** The gain the preview plays at: the listening volume, 0 while it is muted. */
  listenGain(): number {
    return listenGain(this.config.prefs().volume.listen);
  }

  /** `goingOn`: {@link resumeAt} puts the playhead back, unless it is moved before that. */
  toggle({ goingOn = false } = {}): void {
    if (this.open && this.comparesPlays) return;
    this.open = !this.open;
    const { screen } = this.config;
    screen.toggleAttribute('data-studio', this.open);
    setStudioOpen(this.open);
    this.updateButton();
    if (!this.open) {
      closePlayerFill();
      this.layout.restore();
      this.workspaces.show('video');
      this.nudging.end();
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
      const time = this.time();
      placeAtPlayer(this.playhead, time, goingOn ? null : this.playerClock(time));
      this.preview.open();
    }
    this.mixer.setVisible(this.open && this.timeline.view === 'mixer');
    this.config.onToggle(this.open);
  }

  /** Whether the project has a second play, which only the studio can show. */
  private get comparesPlays(): boolean {
    return playsOf(this.config.state.timeline).length > 1;
  }

  private updateButton(): void {
    const inside = this.comparesPlays ? 'held' : 'player';
    faceStudioButton(this.button, this.open ? inside : 'edit');
  }

  toggleMixer(): void {
    this.timeline.setView(this.timeline.view === 'mixer' ? 'timeline' : 'mixer');
  }

  /** Opens the studio if it is closed and shows the Mixer tab (the export dialog's link to the master). */
  showMixer(): void {
    if (!this.open) this.toggle();
    this.timeline.setView('mixer');
  }

  private useInThumbnail(picture: AssetRef): void {
    if (this.lifetime.signal.aborted) return;
    if (!this.open) this.toggle();
    this.workspaces.addPicture(picture);
  }

  /** Where the playback is, beatmap ms. */
  private time(): number {
    return this.config.controller.current?.session.time ?? this.config.range.start;
  }

  /** Fits the monitor's layer to the picture. */
  place(): void {
    // The picture is the preview's canvas once it is made, else the player's own.
    this.preview.fit();
    this.monitorHead.setFrameReady(this.preview.ready);
    this.zoom.refresh();
    this.monitor.place(
      this.preview.ready ? this.preview.canvas : this.config.stage.querySelector('canvas'),
    );
  }

  // ---- The picture at the playhead -----------------------------------------------------

  private get state(): StudioState {
    return this.config.state;
  }

  /** Where the playhead is (video ms) and whether the preview plays. */
  position(): { time: number; playing: boolean } {
    return { time: this.playhead.time, playing: this.preview.playing };
  }

  /** The picture is there, and what it was to open with is put back. */
  get settled(): boolean {
    return this.preview.ready && !this.placing && !this.viewing;
  }

  facts(): StudioFacts {
    const { state, frameMs } = this.config;
    return studioFacts(state, {
      platforms: this.layout.platformAreas,
      playhead: this.playhead.time,
      razor: this.timeline.razorOn,
      frameMs: frameMs(),
    });
  }

  /** What the studio shows that is not in the project, to be put back by {@link restoreView}. */
  captureView(): StudioView {
    return {
      timeline: this.timeline.captureView(),
      inspector: this.inspector.captureView(),
      library: this.library.captureView(),
      workspace: this.workspaces.current,
    };
  }

  /** Open and not taken down: what a restore that waits for frames checks before it acts. */
  private get alive(): boolean {
    return this.open && !this.lifetime.signal.aborted;
  }

  /**
   * Where the playhead is for the next load: what this studio was handed over while that is not
   * put back yet and the user has not moved the playhead, else where it is.
   */
  carryPosition(): { time: number; playing: boolean } {
    return this.placing && !this.playhead.wasMoved && this.pendingVideo !== null
      ? this.pendingVideo
      : this.position();
  }

  /**
   * What the studio shows for the next load: while the view handed over is not put back yet, that
   * view, but for the parts the user has used since (those are as they are now).
   */
  carryView(): StudioView {
    const now = this.captureView();
    const pending = this.viewing ? this.pendingView : null;
    return pending === null ? now : withTouched(pending, now, this.touched);
  }

  /**
   * Puts back what {@link captureView} gave, a part at a time: a part the user has used since the
   * studio came back (a wheel, a press or a key in it) keeps what they did. False while the lanes
   * have no width yet, with nothing changed.
   */
  private restoreView(view: StudioView): boolean {
    if (!this.open) return true;
    return restoreUntouched(view, this.touched, {
      timeline: (part) => this.timeline.restoreView(part),
      library: (part) => this.library.restoreView(part),
      inspector: (part) => this.inspector.restoreView(part),
      workspace: (part) => this.workspaces.show(part),
    });
  }

  /**
   * Puts the playhead back at video `time` and plays on when `playing`, once the preview is made
   * (a studio made again after the playback loaded with another look), and the view (when
   * there is one) as soon as the timeline has a width. Until both are done, another load takes
   * what this was given over instead of what the studio shows (`playheadPending`, `viewPending`).
   */
  resumeAt(time: number, playing: boolean, view?: StudioView): void {
    this.placing = true;
    this.pendingVideo = { time, playing };
    if (view !== undefined) {
      this.viewing = true;
      this.pendingView = view;
      restoreViewWhenLaidOut({
        isOpen: () => this.alive,
        apply: () => this.restoreView(view),
        later: (callback) => void requestAnimationFrame(callback),
        finished: () => {
          this.viewing = false;
        },
      });
    }
    resumeWhenReady(
      {
        isOpen: () => this.alive,
        isReady: () => this.preview.ready,
        moved: () => this.playhead.wasMoved,
        // With the view back the lanes stay as they are: the playhead does not scroll them.
        seek: (ms) => this.seekVideo(ms, view === undefined ? 'jump' : 'drag'),
        play: () => this.preview.play(),
        finished: () => {
          this.placing = false;
        },
        later: (callback) => void requestAnimationFrame(callback),
      },
      time,
      playing,
    );
  }

  /** Moves the playhead to video time `ms` (the timeline's ruler, the frame keys). */
  seekVideo(ms: number, how: 'jump' | 'drag' = 'jump'): void {
    this.playhead.seek(ms, how);
    this.monitor.draw();
    this.inspector.update();
  }

  private changed(change: StudioChange): void {
    const { state } = this.config;
    // The project file keeps it; nothing on the screen changes.
    if (change === 'stored') return;
    if (change === 'message') {
      this.timeline.updateStatus();
      return;
    }
    if (change === 'status') {
      this.timeline.updateStatus();
      // A refused edit or a drag that ended without a change, or a folder's state that changed: the
      // fields show what the project has, from the next frame as for an edit made. A field is
      // left with its edit refused at the mouse press of a finger's tap, which with its release
      // and click comes in a task of its own, at times after the panel's press hold has ended: a
      // panel drawn at once would replace the button tapped before its release, and no frame
      // falls inside the tap.
      if (this.open && this.settledFrame === 0) {
        this.settledFrame = requestAnimationFrame(() => {
          this.settledFrame = 0;
          if (!this.open) return;
          if (this.workspaces.thumbnail) this.workspaces.update();
          else this.inspector.update();
        });
      }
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
    if (!this.open) return;
    // The panels and the status are drawn once per frame, however many changes a drag makes.
    if (this.frame !== 0) return;
    this.inspector.setStale(true);
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.updateButton();
      this.updateStatus();
      this.updateMarks();
      if (this.workspaces.thumbnail) {
        this.workspaces.update();
        this.inspector.setStale(false);
        return;
      }
      this.inspector.update();
      this.inspector.setStale(false);
      this.library.update();
      this.timeline.update();
      this.mixer.update();
    });
  }

  private updateStatus(): void {
    const { name: preset, modified } = this.library.layouts.status();
    this.status.replaceChildren(
      el('span', { class: 'studio-status__word', text: 'Layout ' }),
      el('b', { text: preset ?? 'Default' }),
    );
    this.status.dataset.tip = `Layout ${preset ?? 'Default'}${modified ? ' (modified)' : ''}`;
    if (modified) {
      this.status.append(el('span', { class: 'studio-modified-badge', text: 'Modified' }));
    }
    this.toolbar.update();
  }

  /**
   * Whether a card draws the play's place, as the play's data tells (false only when known;
   * undefined when nothing is known yet): the boards a video of the project asks of the website
   * are those of the cards that do.
   */
  cardPlaces(): CardPlaceJudge | undefined {
    return this.preview.cardPlaces();
  }

  get thumbnailHost(): ThumbnailHost {
    return this.config.thumbnail;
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
    // The readout of an exact frame going on or done is not held back by the interval: a stale
    // "Exact frame… 96 %" would stay up for a moment after the frame is there.
    const exactShown = this.preview.exactProgress !== null;
    const exactChanged = exactShown !== this.exactShown;
    this.exactShown = exactShown;
    if (exactChanged || now - this.panelDrawn > PANEL_INTERVAL_MS) {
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
    this.website.follow();
    this.io.update(this.state.project.inOut, timelineEnd(this.state.timeline));
    this.monitorHead.update({
      looping: this.looping,
      inOut: this.state.project.inOut,
      end: timelineEnd(this.state.timeline),
      plan: this.plans.at(this.playhead.time),
      dropped: this.preview.dropped,
      exactProgress: this.preview.exactProgress,
      loudnessWait: this.preview.loudnessWait,
      solo: this.timeline.soloed.size > 0,
      shape: shapeOf(this.state.timeline),
      website: this.website.badge(this.state.timeline),
    });
  }

  /** Reads the library's files again and draws what depends on them. */
  private async refreshFiles(): Promise<void> {
    const before = assetsVersion();
    await refreshAssets();
    if (assetsVersion() === before) return;
    this.filesChanged();
  }

  /** Draws what depends on the library's files again (they changed, or a deleted one is as good as gone). */
  private filesChanged(): void {
    this.inspector.redraw();
    this.library.update();
    this.timeline.update();
    // What the files changed shows in the picture.
    this.preview.projectChanged();
  }

  /** What a clip of the project's own media starts with now. */
  private projectParams(): ProjectMediaParams {
    const { state, layoutPresets } = this.config;
    return projectMediaParams(state, this.config.prefs(), layoutPresets);
  }

  /** What putting an item of the panels takes besides where it goes. */
  private itemContext(): ItemContext {
    return {
      playhead: this.playhead.time,
      params: this.projectParams(),
      pictureMs: this.config.prefs().media.pictureSeconds * 1000,
      fit: () => this.fitLater(),
    };
  }

  private fitLater(): void {
    shownIn.get(this.config.state)?.timeline.zoom('fit');
  }

  /** An item of the panels let go on the timeline (at its time and track) or the monitor (at the pointer, from the playhead). */
  private dropItem(
    item: LibraryItem,
    where: Extract<DropWhere, { kind: 'timeline' | 'monitor' }>,
  ): void {
    void addAndReport(
      this.config.state,
      item,
      {
        ...this.itemContext(),
        drop: where.kind === 'timeline' ? { track: where.track, at: where.at } : null,
        ...(where.kind === 'monitor' ? { point: where.point } : {}),
      },
      (problem) => this.config.toast(problem, 'error'),
    );
  }

  /** Files from the desktop let go on the studio. */
  private dropFiles(files: readonly File[], where: DropWhere): void {
    const { config } = this;
    // One drop at a time: the first may still be looked at, or be waiting in the import panel.
    if (this.dropping) {
      config.toast('Finish the open import first', 'info');
      return;
    }
    this.dropping = true;
    // `handleDroppedFiles` tells the user of its own failures and never rejects.
    void handleDroppedFiles(
      {
        state: config.state,
        pending: this.pending,
        prefs: () => config.prefs().media,
        params: () => this.projectParams(),
        playhead: () => this.playhead.time,
        toast: (message, kind) => config.toast(message, kind),
        openSettings: () => config.openSettings('video'),
        fit: () => this.fitLater(),
        openLibrary: (tokens) => config.showInLibrary(tokens),
      },
      files,
      where,
    ).finally(() => {
      this.dropping = false;
    });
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
        toast(historyMessage(action.type, action.type === 'undo' ? state.undo() : state.redo()));
        return;
      }
      case 'nudge':
        this.nudging.move(action.dx, action.dy);
        return;
      case 'delete':
        // Delete is the timeline's (`StudioKeys` hands it over).
        return;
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
      toggleMixer: () => this.toggleMixer(),
      fitMonitor: () => this.zoom.fit(),
      save: () => void this.config.file.save().then(() => this.saved.flash()),
      saveAs: () => this.saveAs(),
      renameProject: () => this.renameProject(),
      saveFrame: () => void this.frames.save(),
    });
    if (!done) this.timeline.run(action, alone);
  }

  /** Goes to the play's vertical version, which is made when it has none. */
  goVertical(): void {
    this.shape.choose('vertical');
  }

  /** Asks for a name and saves the project as a new version (Ctrl+Shift+S, the header's menu). */
  private saveAs(): void {
    void askSaveAs(this.config.file, (message, kind) => this.config.toast(message, kind));
  }

  /** Asks for a new name for the version (F2, the header's menu). */
  private renameProject(): void {
    void askRename(this.config.file, (message, kind) => this.config.toast(message, kind));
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

  destroy(): void {
    // The state outlives the studio (a playback reloaded with another skin makes a new one).
    this.unsubscribe();
    leaveHalfDone();
    this.stopLayoutPresets();
    this.library.destroy();
    this.resizeObserver.disconnect();
    this.layout.dispose();
    this.saved.dispose();
    this.shape.dispose();
    this.versionMenu.dispose();
    this.lifetime.abort();
    // The card that points files to the library is not for the screen that follows.
    closeLibraryCard();
    setStudioOpen(false);
    cancelAnimationFrame(this.frame);
    cancelAnimationFrame(this.settledFrame);
    this.preview.dispose();
    this.playhead.dispose();
    this.workspaces.destroy();
    this.config.scenes.destroy();
    this.monitor.dispose();
    this.zoom.dispose();
    this.mixer.dispose();
    this.timeline.destroy();
    for (const part of [this.library.element, this.monitorHead.element, this.inspector.element]) {
      part.remove();
    }
  }
}
