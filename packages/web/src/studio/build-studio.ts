/**
 * Builds the parts of the studio and wires them together (`Studio` keeps the behaviour): the
 * layout, the monitor, the panels, the timeline, the mixer, the preview, the keys, and the
 * listeners they need. The parts reach each other, and the studio's own operations, through
 * `StudioHooks`.
 */

import { addedRowAtPlayEnd, outputSize, playEndPlace, replayGradeOf } from '@ord/core';
import type { CardPlaceJudge } from '@ord/core';
import { lookKey, shapeOf } from '@ord/core/edit';
import type { EditTimeline, ElementClip } from '@ord/core/edit';
import { el } from '../dom.ts';
import type { StudioAction } from '../keys/shortcuts.ts';
import type { TimelineAction } from '../keys/timeline-keys.ts';
import { icon } from '../ui/icons.ts';
import { StudioLayout } from './workspace/panel-layout.ts';
import { createStudioTools } from './transport/tools.ts';
import type { StudioToolbarParts } from './transport/tools.ts';
import { StudioPreview } from './control/preview-control.ts';
import { windowAssetMedia } from '../render/media/asset-media.ts';
import { keepWhileOpen } from '../project/asset-keep.ts';
import { linksOf } from '../project/style-links.ts';
import { setMonitorPicture } from './style/monitor-picture.ts';
import { libraryFileChooser } from '../ui/asset-chooser.ts';
import { thumbnailStyleRows } from './style/thumbnail-style-rows.ts';
import { IoControls } from './transport/io-controls.ts';
import { followVolume } from '../audio/volume-sync.ts';
import { ListenControl } from './transport/listen-control.ts';
import { SaveStatusChip } from './versions/save-status.ts';
import { ShapeSwitch } from './versions/shape-switch.ts';
import { VersionMenu } from './versions/version-menu.ts';
import { studioStarts } from './versions/vertical-start.ts';
import { Inspector } from './panel/inspector.ts';
import { WebsiteStatus } from '../project/website-status.ts';
import { openWebsiteDialog } from './monitor/website-dialog.ts';
import { WebsiteKeep } from './control/website-keep.ts';
import { StudioPlayhead } from './control/playhead.ts';
import { PlanSource } from './preview/plan-source.ts';
import type { LibraryItem } from './library/library-add.ts';
import type { ItemContext } from './drop/item-drop.ts';
import { FileDrops } from './drop/file-drops.ts';
import { PendingPlacements, pendingBlockViews, progressText } from './drop/pending-placements.ts';
import { onImportsChanged, runningImports } from '../assets/import-jobs.ts';
import type { DropWhere } from './drop/file-drops.ts';
import { projectMediaParams } from './media/project-media-params.ts';
import { LibraryPanel } from './library/library-panel.ts';
import { onAssetsChanged } from '../assets/asset-catalogue.ts';
import { Monitor } from './monitor/monitor.ts';
import { MonitorHeader } from './monitor/monitor-header.ts';
import { platformAreasHost } from './monitor/platform-areas-host.ts';
import { MonitorZoom } from './monitor/monitor-zoom.ts';
import { MonitorNudge } from './monitor/monitor-nudge.ts';
import { StudioKeys } from './control/keys.ts';
import { createPickSurface } from './monitor/pick-surface.ts';
import type { StudioChange } from '../project/studio-state.ts';
import { StudioWorkspaces } from './workspace/workspaces.ts';
import { playerTiming } from './player-timing.ts';
import type { PlayerTiming } from '../playback/video-look.ts';
import { PresetFitter } from '../layout-presets/fit-preset.ts';
import { SkinBoxes, skinPicturesOf } from '../layout-presets/skin-boxes.ts';
import type { StudioConfig } from './control/config.ts';
import { Mixer } from './mixer/mixer-panel.ts';
import { StudioTimeline } from './timeline/timeline.ts';
import { avatarOf, pictureUrl } from '../render/media/pictures.ts';
import { playerOfPlay } from '../render/pack/leaderboard-items.ts';
import { RowSelection } from './panel/row-selection.ts';
import { rowPickAt } from './monitor/monitor-rows.ts';
import { LeaderboardFollow } from './control/leaderboard-follow.ts';
import { onLibraryReplaysChanged, watchLibraryReplays } from '../playback/library-replays.ts';
import { projectBoards } from '../playback/project-boards.ts';
import { currentStyles } from '../render/pack/installed-packs.ts';
import { drawnMods } from '../render/pack/mod-items.ts';

/** The element clip `clipId` of `timeline`; undefined when there is none. */
function elementClipById(
  timeline: Readonly<EditTimeline>,
  clipId: string,
): ElementClip | undefined {
  for (const track of timeline.video) {
    for (const clip of track.clips) if (clip.id === clipId && clip.kind === 'element') return clip;
  }
  return undefined;
}

/** What the parts ask of the studio itself. */
export interface StudioHooks {
  isOpen(): boolean;
  isLooping(): boolean;
  toggle(): void;
  toggleLoop(): void;
  act(action: StudioAction): void;
  runTimeline(action: TimelineAction, alone: boolean): void;
  saveAs(): void;
  renameProject(): void;
  saveFrame(): void;
  refreshFiles(): Promise<void>;
  filesChanged(): void;
  seekVideo(ms: number): void;
  updateMarks(): void;
  updateStatus(): void;
  dropItem(item: LibraryItem, where: Extract<DropWhere, { kind: 'timeline' | 'monitor' }>): void;
  /** Files from the desktop were let go at `where`. */
  dropFiles(files: readonly File[], where: DropWhere): void;
  /** What putting an item of the panels takes besides where it goes. */
  itemContext(): ItemContext;
  place(): void;
  changed(change: StudioChange): void;
  listenGain(): number;
}

export interface StudioParts {
  readonly layout: StudioLayout;
  readonly nudging: MonitorNudge;
  readonly button: HTMLButtonElement;
  readonly status: HTMLElement;
  readonly io: IoControls;
  readonly listen: ListenControl;
  readonly versionMenu: VersionMenu;
  readonly saved: SaveStatusChip;
  readonly shape: ShapeSwitch;
  readonly plans: PlanSource;
  readonly timing: PlayerTiming;
  readonly playhead: StudioPlayhead;
  readonly monitor: Monitor;
  readonly inspector: Inspector;
  readonly library: LibraryPanel;
  readonly toolbar: StudioToolbarParts;
  readonly mixer: Mixer;
  readonly timeline: StudioTimeline;
  readonly zoom: MonitorZoom;
  readonly monitorHead: MonitorHeader;
  readonly website: WebsiteStatus;
  readonly workspaces: StudioWorkspaces;
  readonly stopLayoutPresets: () => void;
  readonly preview: StudioPreview;
  readonly keys: StudioKeys;
  /** The places held for files that are being imported. */
  readonly pending: PendingPlacements;
  readonly unsubscribe: () => void;
  readonly resizeObserver: ResizeObserver;
  readonly lifetime: AbortController;
}

export const EDIT_TIP = 'Edit the video: its layout, elements and timeline';

/** The button, in the player's bottom-right transport row, that opens and closes the studio. */
function studioButton(toggle: () => void): HTMLButtonElement {
  const button = el(
    'button',
    {
      class: 'btn btn--ghost studio-toggle',
      attrs: {
        type: 'button',
        'aria-pressed': 'false',
        'data-player': 'studio',
        'data-tip': EDIT_TIP,
        'data-tip-shortcut': 'player.studio',
      },
    },
    [icon('scissors', 'sm'), el('span', { text: 'Edit video' })],
  );
  button.addEventListener('click', toggle);
  return button;
}

/** The parts the studio's listeners and keys are made on. */
interface WiredParts {
  readonly layout: StudioLayout;
  readonly nudging: MonitorNudge;
  readonly listen: ListenControl;
  readonly library: LibraryPanel;
  readonly monitorHead: MonitorHeader;
  readonly inspector: Inspector;
  readonly timeline: StudioTimeline;
  readonly workspaces: StudioWorkspaces;
  readonly zoom: MonitorZoom;
  readonly monitor: Monitor;
  readonly preview: StudioPreview;
  readonly follow: LeaderboardFollow;
}

/** Puts the panels on the screen and listens to the project, the volume and the keys. */
function wireStudio(
  config: StudioConfig,
  hooks: StudioHooks,
  lifetime: AbortController,
  parts: WiredParts,
): Pick<StudioParts, 'keys' | 'unsubscribe' | 'resizeObserver'> {
  const { state } = config;
  const { layout, nudging, listen, library, monitorHead, inspector, timeline } = parts;
  const { workspaces, zoom, monitor, preview, follow } = parts;
  config.screen.append(
    library.element,
    monitorHead.element,
    inspector.element,
    timeline.element,
    ...layout.borders,
  );
  const unsubscribe = state.subscribe((change) => {
    hooks.changed(change);
    // A new order or mods filter of the leaderboard: the playback loads the leaderboard again.
    if (change === 'project') follow.changed();
  });
  lifetime.signal.addEventListener('abort', () => follow.dispose());
  // A folder watched for the project changed what it says (a version, an error): the panels draw it.
  const links = linksOf(state);
  if (links !== null) {
    lifetime.signal.addEventListener(
      'abort',
      links.onChange(() => hooks.changed('status')),
    );
  }
  // A board that lists the library's replays reads them again when the library's replays change.
  watchLibraryReplays(window.ord);
  lifetime.signal.addEventListener(
    'abort',
    onLibraryReplaysChanged(() => follow.changed()),
  );
  // The playback may have been opened with another layout than the project's.
  follow.changed();
  // The listening volume and its mute also change from outside (the volume display's keys).
  followVolume(() => {
    listen.update();
    preview.volumeChanged();
  }, lifetime.signal);
  // An undo can bring back a file the project as saved no longer names: it is not removed.
  lifetime.signal.addEventListener(
    'abort',
    keepWhileOpen(() => state.projects),
  );
  const keys = new StudioKeys({
    isOpen: () => hooks.isOpen(),
    state,
    nudging,
    workspaces,
    zoom,
    monitor,
    timeline,
    preview,
    act: (action) => hooks.act(action),
    runTimeline: (action, alone) => hooks.runTimeline(action, alone),
  });
  // On the document as the key bubbles up: after a popover or dialog has taken its keys, and
  // before the player's own shortcuts on the window.
  document.addEventListener('keydown', (event) => keys.key(event), {
    signal: lifetime.signal,
  });
  // The arrows' moves end when the key is released, or anything is clicked.
  document.addEventListener(
    'keyup',
    (event) => {
      if (event.code.startsWith('Arrow')) nudging.end();
    },
    { signal: lifetime.signal },
  );
  config.screen.addEventListener('pointerdown', () => nudging.end(), {
    capture: true,
    signal: lifetime.signal,
  });
  const resizeObserver = new ResizeObserver(() => hooks.place());
  resizeObserver.observe(config.view);
  return { keys, unsubscribe, resizeObserver };
}

/** Reads the library's files, and again whenever they may have changed outside the studio. */
function watchLibraryFiles(
  config: StudioConfig,
  hooks: StudioHooks,
  lifetime: AbortController,
): void {
  // The names of the pictures, once the library's files are read; a picture loaded or an
  // animation's frame decoded shows on the next frame, even while paused.
  void hooks.refreshFiles();
  // Files can be taken out of the library while the studio is open (outside the application):
  // the library is read again when the window is back, and what lost its file shows so.
  window.addEventListener('focus', () => void hooks.refreshFiles(), {
    signal: lifetime.signal,
  });
  const stop = windowAssetMedia().subscribe(() => config.controller.wake());
  lifetime.signal.addEventListener('abort', stop);
  // A file deleted from the library counts as missing at once, and again as there if it is taken back.
  lifetime.signal.addEventListener(
    'abort',
    onAssetsChanged(() => hooks.filesChanged()),
  );
}

/** The parts the file drops and the held places for imports act on. */
interface DropParts {
  readonly pending: PendingPlacements;
  readonly timeline: StudioTimeline;
  readonly monitor: Monitor;
  readonly library: LibraryPanel;
}

/** Takes files let go on the screen, and draws the places held for the files being imported. */
function wireFileDrops(
  config: StudioConfig,
  hooks: StudioHooks,
  lifetime: AbortController,
  { pending, timeline, monitor, library }: DropParts,
): void {
  const { state } = config;
  const fileDrops = new FileDrops({
    active: () => hooks.isOpen(),
    state,
    params: () => projectMediaParams(state, config.prefs(), config.layoutPresets),
    regions: {
      screen: config.screen,
      timeline: timeline.element,
      monitor: config.view,
      library: library.element,
    },
    site: (x, y) => timeline.dropSite(x, y),
    monitorPoint: (x, y) => monitor.referencePoint(x, y),
    showBox: (box) => monitor.showDropBox(box),
    mediaTab: () => library.mediaTabShown,
    layoutsTab: () => library.layoutsTabShown,
    drop: (files, where) => hooks.dropFiles(files, where),
    itemContext: () => hooks.itemContext(),
    dropItem: (item, where) => hooks.dropItem(item, where),
  });
  lifetime.signal.addEventListener('abort', () => fileDrops.dispose());
  // The places held for files being imported follow their jobs on the tracks and the monitor.
  let held = false;
  const drawPending = (withTimeline = true): void => {
    // Imports that place nothing (the Media tab's) leave the timeline alone.
    if (pending.all.length === 0 && !held) return;
    held = pending.all.length > 0;
    if (withTimeline) timeline.update();
    monitor.showPending(
      pending.all.flatMap((entry) =>
        entry.box === null
          ? []
          : [
              {
                jobId: entry.jobId,
                name: entry.name,
                text: progressText(runningImports().find((job) => job.jobId === entry.jobId)),
                box: entry.box,
              },
            ],
      ),
    );
  };
  lifetime.signal.addEventListener(
    'abort',
    pending.subscribe(() => drawPending()),
  );
  lifetime.signal.addEventListener(
    'abort',
    onImportsChanged(() => drawPending()),
  );
  // The files of a studio made again on the same project may still be on their way.
  lifetime.signal.addEventListener(
    'abort',
    config.state.subscribe((change) => {
      if (change === 'project') drawPending(false);
    }),
  );
  drawPending(false);
}

/**
 * Loads the boards a clip or the thumbnail asks for when the project changes them: a card whose
 * look draws no place on the play (`cardPlaces`) asks for none.
 */
function leaderboardFollow(
  config: StudioConfig,
  cardPlaces: () => CardPlaceJudge | undefined,
): LeaderboardFollow {
  const { state } = config;
  return new LeaderboardFollow({
    boards: (drawsPlace) =>
      projectBoards(
        state.timeline,
        state.project.thumbnail,
        currentStyles(),
        drawsPlace ?? cardPlaces(),
      ),
    feed: () => config.controller.current?.session.widgetFeed ?? null,
    failed: (error) => {
      console.error(error);
      const reason = error instanceof Error ? error.message : String(error);
      config.toast(`The leaderboard could not be loaded for its filter: ${reason}`, 'warning');
    },
  });
}

export function buildStudio(config: StudioConfig, hooks: StudioHooks): StudioParts {
  const lifetime = new AbortController();
  const { state } = config;
  const layout = new StudioLayout({
    screen: config.screen,
    initial: config.layout.prefs,
    save: (layout) => config.layout.save(layout),
  });
  const nudging = new MonitorNudge({
    state,
    targetsAt: (at) => plans.targetsAt(at),
    time: () => playhead.time,
  });
  const files = libraryFileChooser((message, kind) => config.toast(message, kind), state);
  const website = new WebsiteStatus({
    feed: () => config.controller.current?.session.widgetFeed ?? null,
    playerName: () => {
      const { replay } = config.parts();
      return replay === null ? null : (replay.playerName ?? '');
    },
    keeps: () => state.committed.website !== undefined,
    drawsPlace: () => preview.cardPlaces(),
    hidesUnset: () => config.prefs().hideWebsiteDataBadge,
    openApiSettings: () => config.openSettings('api'),
  });
  lifetime.signal.addEventListener('abort', () => website.dispose());
  const keeper = new WebsiteKeep({
    state,
    feed: () => config.controller.current?.session.widgetFeed ?? null,
    status: website,
    toast: (message, kind) => config.toast(message, kind),
  });
  lifetime.signal.addEventListener('abort', () => keeper.dispose());
  const button = studioButton(() => hooks.toggle());
  const status = el('span', { class: 'studio-status', attrs: { 'data-studio': 'status' } });
  const io = new IoControls({ run: (action) => hooks.runTimeline(action, false) });
  const listen = new ListenControl({
    volume: () => config.prefs().volume.listen,
    setVolume: (percent) => config.setListenVolume(percent),
    changed: () => preview.volumeChanged(),
  });
  const versionMenu = new VersionMenu({
    file: config.file,
    toast: (message, kind) => config.toast(message, kind),
    saveAs: () => hooks.saveAs(),
    rename: () => hooks.renameProject(),
    showInProjects: () => config.showInProjects(),
  });
  const saved = new SaveStatusChip(config.file, (anchor) => versionMenu.toggle(anchor));
  const skinPictures = skinPicturesOf(() => config.parts().data.manifest);
  const shape = new ShapeSwitch({
    file: config.file,
    starts: () =>
      studioStarts(
        {
          fitter: new PresetFitter(new SkinBoxes(skinPictures), () => state.editContext().styles),
          prefs: () => config.prefs(),
          context: () => state.editContext(),
        },
        state.project.layoutPresetId,
      ),
    toast: (message, kind) => config.toast(message, kind),
  });
  saved.element.append(shape.element);

  const plans = new PlanSource({
    state,
    facts: config.facts,
    frameMs: () => config.frameMs(),
    boxes: () => preview.boxes(),
  });
  const timing = playerTiming({ state, plans });
  const playhead = new StudioPlayhead({
    state,
    plans,
    controller: config.controller,
    preview: () => (preview.ready ? preview : null),
    setPlayhead: (ms, how) => timeline.setPlayhead(ms, how),
  });
  // The rows selected in the Rows list: the monitor selects them too.
  const rowSelection = new RowSelection();
  const monitor = new Monitor({
    view: config.view,
    state,
    targets: () => plans.targetsAt(playhead.time),
    surface: createPickSurface({
      media: windowAssetMedia(),
      element: (clipId) => elementClipById(state.timeline, clipId),
      textLines: (clipId, onCard) => {
        if (preview.ready) return preview.textLines(clipId);
        const clip = elementClipById(state.timeline, clipId);
        return clip === undefined
          ? null
          : (config.controller.current?.renderer.textLines(lookKey(clip), onCard) ?? null);
      },
    }),
    playhead: () => playhead.time,
    rows: {
      selection: rowSelection,
      at: (target, point) =>
        rowPickAt(elementClipById(state.timeline, target.clipId), target, point),
    },
    coveredArea: () => layout.coveredArea,
  });
  // What new projects start with: the layout preset's skin part, else the settings (the player's,
  // which the project's start shares its read of the layout preset with).
  const { startSeed } = config;
  const inspector = new Inspector({
    state,
    seed: () => startSeed.seed(),
    rowSelection,
    rowPictures: () => {
      const sources = config.controller.current?.session.widgetFeed?.sources ?? null;
      return {
        key: sources?.avatars ?? null,
        play: playerOfPlay(sources),
        avatarUrl: (userId) => {
          const sha256 = avatarOf(sources, userId);
          return sha256 === null ? null : pictureUrl(sha256);
        },
      };
    },
    boardRows: (query) => config.controller.current?.session.widgetFeed?.rowsOf(query) ?? null,
    boardOrder: (query) => config.controller.current?.session.widgetFeed?.orderOf(query) ?? null,
    playEndPlace: (query) => {
      const session = config.controller.current?.session;
      const sources = session?.widgetFeed?.sources ?? null;
      return session === undefined || sources === null
        ? null
        : playEndPlace(sources, session.record, query);
    },
    newRow: () => {
      const session = config.controller.current?.session;
      const sources = session?.widgetFeed?.sources ?? null;
      if (session === undefined || sources === null) return null;
      // The values of the end of the play, wherever the playhead is.
      return (id) =>
        addedRowAtPlayEnd(id, sources, session.record, replayGradeOf(session.result.grade));
    },
    boardsVersion: () => config.controller.current?.session.widgetFeed?.boardsVersion ?? 0,
    facts: () => config.facts,
    frameMs: () => config.frameMs(),
    files,
    styleFolds: {
      isOpen: (key, fallback) => layout.styleFoldOpen(key, fallback),
      setOpen: (key, open) => layout.setStyleFoldOpen(key, open),
    },
    replayMods: () => config.parts().rules.mods.map((mod) => mod.acronym),
    drawnMods: () => {
      const { mods, client } = config.parts().rules;
      return drawnMods(mods, client);
    },
    boxes: () => preview.boxes(),
    sceneData: () => preview.sceneData(),
    playhead: () => playhead.time,
    seek: (ms) => hooks.seekVideo(ms),
    play: () => {
      if (!config.controller.playing) config.controller.playPause();
    },
    keys: () => timeline.keyController,
    reveal: (id) => timeline.reveal(id),
    refreshFiles: () => void hooks.refreshFiles(),
    openMixer: () => timeline.setView('mixer'),
    website,
    keeper,
  });
  watchLibraryFiles(config, hooks, lifetime);
  const library = new LibraryPanel({
    state,
    playhead: () => playhead.time,
    fitTimeline: () => timeline.zoom('fit'),
    files,
    projectId: () => config.file.id(),
    media: {
      prefs: () => config.prefs().media,
      openSettings: (page) => config.openSettings(page),
      beatmapVideo: config.beatmapVideo,
    },
    bins: {
      isOpen: (id) => layout.binOpen(id),
      setOpen: (id, open) => layout.setBinOpen(id, open),
    },
    layoutPresets: config.layoutPresets,
    prefs: () => config.prefs(),
    applyPrefs: (next) => config.applyPrefs(next),
    toast: (message, kind) => config.toast(message, kind),
    statusChanged: () => hooks.updateStatus(),
    skinPictures,
  });

  const toolbar = createStudioTools(state, {
    undo: () => hooks.act({ type: 'undo' }),
    redo: () => hooks.act({ type: 'redo' }),
    preview: () => hooks.act({ type: 'preview' }),
  });
  const mixer = new Mixer({
    state,
    solo: () => timeline.soloed,
    toggleSolo: (track) => timeline.toggleSolo(track),
    levels: () => (preview.ready && preview.playing ? preview.levels() : null),
    loudness: {
      reading: () => preview.loudness.reading,
      subscribe: (listener) => preview.loudness.subscribe(listener),
      analyze: () => preview.analyzeLoudness(),
    },
  });
  const pending = PendingPlacements.of(state);
  const timeline = new StudioTimeline({
    state,
    pending: () => pendingBlockViews(pending.all, runningImports()),
    mixer: {
      element: mixer.element,
      initial: layout.mixer ? 'mixer' : 'timeline',
      changed: (view) => {
        layout.setMixer(view === 'mixer');
        mixer.setVisible(view === 'mixer' && hooks.isOpen());
      },
    },
    facts: () => config.facts,
    cardPlaces: () => preview.cardPlaces(),
    unsetScoresFrom: () => website.unsetScoresFrom,
    frameMs: () => config.frameMs(),
    markers: config.markers,
    breaks: config.breaks,
    scrub: {
      start: () => {
        playhead.scrubStart();
        config.controller.scrubStart();
      },
      move: (ms) => playhead.scrubMove(ms),
      end: () => config.controller.scrubEnd(),
      takeBack: () => {
        playhead.scrubTakeBack();
        config.controller.scrubTakeBack();
      },
    },
    loop: { active: () => hooks.isLooping(), toggle: () => hooks.toggleLoop() },
    soloChanged: () => {
      preview.projectChanged();
      mixer.update();
      hooks.updateMarks();
    },
    keysChanged: () => inspector.update(),
    seek: (ms) => hooks.seekVideo(ms),
    revealMedia: (sha256) => library.revealMedia(sha256),
    songUrl: config.songUrl,
    tools: toolbar.tools,
    markerKinds: {
      get: () => layout.markerKinds,
      set: (kinds) => layout.setMarkerKinds(kinds),
    },
    density: {
      compact: () => layout.compact,
      set: (compact) => {
        layout.setCompact(compact);
        timeline.densityChanged();
      },
    },
  });

  const zoom = new MonitorZoom({
    view: config.view,
    stage: config.stage,
    holder: () => preview.picture,
    videoSize: () => outputSize(config.prefs().export.video, shapeOf(state.timeline)),
    active: () => hooks.isOpen(),
    playPause: () => config.controller.playPause(),
    changed: () => hooks.place(),
  });
  const monitorHead = new MonitorHeader({
    zoom,
    state,
    toggleSafeAreas: () => {
      monitor.setSafeAreas(!monitor.safeAreas);
      return monitor.safeAreas;
    },
    platformAreas: platformAreasHost(layout, () => monitor.draw()),
    saveFrame: () => hooks.saveFrame(),
    website: {
      explain: () =>
        openWebsiteDialog({
          setUp: () => website.setUp(),
          hide: () => {
            config.applyPrefs({ ...config.prefs(), hideWebsiteDataBadge: true });
            hooks.updateMarks();
            config.toast('Hidden on this computer. Settings › osu! API brings it back.', 'info');
          },
        }),
      showProject: () => state.select({}),
    },
  });

  const workspaces = new StudioWorkspaces({
    screen: config.screen,
    state,
    thumbnail: config.thumbnail,
    layoutPresets: config.layoutPresets,
    styleRows: thumbnailStyleRows(
      state,
      {
        isOpen: (key, fallback) => layout.styleFoldOpen(key, fallback),
        setOpen: (key, open) => layout.setStyleFoldOpen(key, open),
      },
      files,
    ),
    replayMods: () => config.parts().rules.mods.map((mod) => mod.acronym),
    website,
    pause: () => config.controller.pause(),
    toast: (message, kind) => config.toast(message, kind),
    changed: () => hooks.changed('selection'),
  });
  // The preset's name in the status (and whether its layout preset is gone) follows the library.
  void startSeed.load(() => inspector.redraw());
  const stopLibrary = config.layoutPresets.subscribe(() => {
    // What new projects start with may be another (the reset of Skin & gameplay goes back to it).
    inspector.redraw();
    if (hooks.isOpen()) hooks.updateStatus();
  });
  // A read of the layout preset chosen that settles after the load's, because the list changed,
  // may give another start than the list did. The status names the project's own layout preset,
  // which the library's list decides and this read does not, so only the inspector is drawn again.
  const stopStartSeed = startSeed.subscribe(() => inspector.redraw());
  const stopLayoutPresets = (): void => {
    stopLibrary();
    stopStartSeed();
  };
  const preview = new StudioPreview({
    config,
    state,
    plans,
    playhead,
    open: () => hooks.isOpen(),
    looping: () => hooks.isLooping(),
    solo: () => timeline.soloed,
    listenGain: () => hooks.listenGain(),
    seekVideo: (ms) => hooks.seekVideo(ms),
    jumpToMarker: (direction) => timeline.jumpToMarker(direction),
    place: () => hooks.place(),
    // The board marks of the cards follow what the play's data says of their places.
    sceneDataMade: () => {
      if (hooks.isOpen()) timeline.update();
    },
  });

  keeper.subscribe(() => {
    if (hooks.isOpen() && !workspaces.thumbnail) inspector.update();
  });

  let unset = website.unsetScoresFrom;
  website.subscribe(() => {
    if (!hooks.isOpen()) return;
    hooks.updateMarks();
    // The leaderboards' marks say where their scores come from.
    if (website.unsetScoresFrom !== unset) timeline.update();
    unset = website.unsetScoresFrom;
    if (workspaces.thumbnail) workspaces.update();
    else inspector.update();
  });

  // The dialog that makes a style folder shows the monitor's picture of the clips.
  lifetime.signal.addEventListener(
    'abort',
    setMonitorPicture(() => preview.canvas),
  );
  wireFileDrops(config, hooks, lifetime, { pending, timeline, monitor, library });
  const { keys, unsubscribe, resizeObserver } = wireStudio(config, hooks, lifetime, {
    layout,
    nudging,
    listen,
    library,
    monitorHead,
    inspector,
    timeline,
    workspaces,
    zoom,
    monitor,
    preview,
    follow: leaderboardFollow(config, () => preview.cardPlaces()),
  });
  return {
    layout,
    nudging,
    button,
    status,
    io,
    listen,
    versionMenu,
    saved,
    shape,
    plans,
    timing,
    playhead,
    monitor,
    inspector,
    library,
    toolbar,
    mixer,
    timeline,
    zoom,
    monitorHead,
    website,
    workspaces,
    stopLayoutPresets,
    preview,
    keys,
    pending,
    unsubscribe,
    resizeObserver,
    lifetime,
  };
}
