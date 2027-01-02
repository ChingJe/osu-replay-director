/**
 * The playback screen: a difficulty played by Auto or by a replay, with a
 * top bar (back to the library, the title, notes on the judgement; for Auto,
 * its mods, cursor and options; the skin of the project's gameplay clips) above the picture and the player's
 * control bar below it. The natural cursor's options open in a panel beside
 * them.
 */

import { MusicPlayer } from '../audio/music-player.ts';
import type { VolumeSettings } from '../audio/volume.ts';
import { followVolume } from '../audio/volume-sync.ts';
import { dialogHasKeys } from '../keys/control-keys.ts';
import { DEFAULT_SKIN_ID, shapeOfSize } from '@ord/core';
import type { AppliedMod } from '@ord/core';
import type { SkinEnvironment } from '@ord/core/edit';
import type { LoadLook } from '../project/load-look.ts';
import { mountAgain } from './mount-again.ts';
import {
  lookOfOptions,
  withProjectAuto,
  withProjectLook,
  withProjectPlays,
} from './project-look.ts';
import { ProjectSkins } from './project-skins.ts';
import { PlayerPlays } from './player-plays.ts';
import { loadPrefs } from '../prefs/prefs-store.ts';
import { currentDisplayRate, previewRateOf } from '../studio/preview/display-rate.ts';
import type { AutoSettings, Prefs } from '../prefs/prefs.ts';
import { describeError } from '../messages.ts';
import { setToastSlot, showToast } from '../ui/toast.ts';
import { contextRecovery } from '../playback/context-recovery.ts';
import { PlaybackController } from './playback-controller.ts';
import { ProjectHost } from '../studio/versions/project-host.ts';
import { projectOfPlay } from '../studio/versions/project-meta.ts';
import { startStudioProject } from '../layout-presets/project-start.ts';
import { StartSeedSource } from '../layout-presets/start-seed-source.ts';
import { currentStyles } from '../render/pack/installed-packs.ts';
import { SkinMenu } from './skin-menu.ts';
import { songFileOffset } from './song-file-offset.ts';
import { createPlaybackRenderer } from '../playback/playback-setup.ts';
import { projectVideoLook } from '../playback/video-look.ts';
import type { GameRenderer } from '../render/renderer.ts';
import { AutoCommit } from './auto-commit.ts';
import { historyMessage } from '../studio/control/actions.ts';
import { followHistoryKeys } from './history-keys.ts';
import { createPlayContext } from './playback-context.ts';
import { ExportOnLoad, exportVideoOf } from './export-video.ts';
import { buildChrome } from './playback-chrome.ts';
import { listenToWindow } from './playback-events.ts';
import { loadPlayback, releasePlayback, showLoadedPlayback } from './playback-loader.ts';
import type {
  MountedPlayback,
  PlayController,
  PlaybackFacts,
  PlaybackOptions,
  Resume,
} from './playback-types.ts';

/**
 * Mounts the playback screen into `root`. The player draws the project: the playback is loaded
 * with the look of the project's first drawn playfield clip and the project's intro skip, whether
 * the studio is open or not, and is mounted again when that look changes (a skin chosen for that
 * clip, in the top bar's Skin menu or the Inspector, an undo, a layout preset applied). The skins
 * of the other playfield clips are loaded beside it (`PlayerPlays`), and each moment of the
 * replay is drawn as the clip that plays it draws it. An Auto play is played with the project's
 * mods and cursor. The settings only say what a new project starts with.
 */
export function mountPlayback(root: HTMLElement, options: PlaybackOptions): MountedPlayback {
  /** The options with the changes made in the player so far, for the next mount. */
  let latest = options;
  const tracked = (): PlaybackOptions => ({
    ...latest,
    onVolumeChange(volume) {
      latest = { ...latest, volume };
      options.onVolumeChange(volume);
    },
  });
  /** Where a change of Auto's options goes: the project's, as a step of its history. */
  const autoCommit = new AutoCommit(() => project.state);
  // The studio's project lives as long as the screen, through reloads (and its undo history with
  // it), and is kept as a file of the library after every change.
  // The project's frame length, read from the settings when they change (edits ask for it often).
  let frameMs = 1000 / loadPrefs().export.video.fps;
  // The rules a new project follows, read again when the settings change.
  let timelineRules = options.timelineRules;
  const play = projectOfPlay(options);
  // What a new project starts with now: the project until it has started, a clip put on a video
  // with none, and the studio's (the reset of Skin & gameplay).
  const startSeed = new StartSeedSource(options.layoutPresets, () => loadPrefs());
  void startSeed.load();
  const project = new ProjectHost(
    { play: play.play, id: options.projectId },
    options.scenes,
    () => timelineRules,
    () => frameMs,
    (opened) =>
      startStudioProject(
        opened,
        {
          scenes: options.scenes,
          autoPlay: play.play.kind === 'auto',
          // A new project takes the choices the settings have now.
          prefs: loadPrefs(),
        },
        // The read of the layout preset that what the host reports before the start is made of.
        (id) => startSeed.read(id),
      ),
    play.describe,
    startSeed,
  );
  /** The options a playback is loaded with: the project's look and Auto play, the settings' audio offset. */
  const wanted = (): PlaybackOptions =>
    withProjectPlays(withProjectAuto(withProjectLook(tracked(), project.look), project), project);
  /** The look a playback is loaded with: the project's, as it is (no round trip through the settings). */
  const wantedLook = (): LoadLook => lookOfOptions(wanted());
  const skins = new ProjectSkins({ state: () => project.state, projectId: () => project.id });
  const exportOnLoad = new ExportOnLoad(
    () => project.state?.lineage,
    () => dialogHasKeys(document.activeElement),
  );
  const reload = (resume: Resume): void => {
    mounted.dispose();
    mounted = mountOnce(root, wanted(), resume, looks);
  };
  /** Settings a layout preset gives: kept, and shown. */
  const applyPrefs = (next: Prefs): void => {
    options.onPrefsChange(next);
    frameMs = 1000 / next.export.video.fps;
    timelineRules = next.export.timeline;
    latest = {
      ...latest,
      auto: next.auto,
      showHit300: next.showHit300,
      playback: next.playback,
      volume: next.volume,
    };
    // The skin and gameplay look are the project's clips', and Auto's play is the project's.
    mounted.setPrefs(next.playback, next.volume);
  };
  const looks: Looks = {
    project,
    startSeed,
    wanted,
    wantedLook,
    skins,
    reload,
    applyPrefs,
    changeAuto: (auto) => autoCommit.set(auto),
    dragAuto: (auto) => autoCommit.drag(auto),
    changeAutoMods: (auto) => autoCommit.setMods(auto),
    modsUndo: () => {
      const { state } = project;
      const step = autoCommit.failedLoadStep();
      if (state === null || step === null) return null;
      // The same step as Ctrl+Z, and only that step: not whatever came on top of it since.
      return () => showToast(historyMessage('undo', autoCommit.undoStep(step)), 'info');
    },
    loadedWith: (mods) => autoCommit.loaded(mods),
    exportOnLoad,
  };
  // Paused at the start of the video, as a studio opened on a loaded playback is.
  const inStudio: Resume = { time: 0, playing: false, speed: 1, hudHidden: false, studio: true };
  const first: Resume | null =
    options.resume ??
    (options.openStudio === true ? { ...inStudio, vertical: options.newVertical === true } : null);
  project.onStartedOver(() => reload(inStudio));
  let mounted = mountOnce(root, tracked(), first, looks);
  return {
    dispose() {
      exportOnLoad.dispose();
      mounted.dispose();
      skins.dispose();
      project.dispose();
    },
    setPrefs(playback, volume) {
      const { export: exported } = loadPrefs();
      frameMs = 1000 / exported.video.fps;
      timelineRules = exported.timeline;
      latest = { ...latest, playback, volume };
      mounted.setPrefs(playback, volume);
    },
    setVolume(volume) {
      latest = { ...latest, volume };
      mounted.setVolume(volume);
    },
    hold: () => mounted.hold(),
    place: () => ({ projectId: project.id, resume: mounted.here() }),
    facts: () => ({
      ...mounted.facts(),
      layout: project.state?.project.layoutPresetId ?? null,
    }),
    copy() {
      const now = project.snapshot();
      if (now === null || project.state === null) return null;
      const { meta, project: content } = now;
      return { project: { meta, project: content }, selected: project.state.selected };
    },
  };
}

type MountedOnce = Omit<MountedPlayback, 'place' | 'facts' | 'copy'> & {
  here(): Resume;
  facts(): Omit<PlaybackFacts, 'layout'>;
};

/** The skin environment of a playback that has not loaded (never read: it is set when it has). */
const DEFAULT_ENVIRONMENT: SkinEnvironment = {
  skinId: DEFAULT_SKIN_ID,
  ignoreBeatmapSkin: false,
  ignoreBeatmapColours: false,
};

/** What a mounted playback asks of the screen that mounts it: the look it is loaded with, and mounting again. */
interface Looks {
  readonly project: ProjectHost;
  /** What a new project starts with now. */
  readonly startSeed: StartSeedSource;
  /** The options a playback is loaded with: the project's look and Auto play. */
  wanted(): PlaybackOptions;
  /** The skin and gameplay look of `wanted()`, as they are (no round trip through the settings). */
  wantedLook(): LoadLook;
  /** The skins of the project that cannot be read. */
  readonly skins: ProjectSkins;
  /** Mounts the playback again, where `resume` says. */
  reload(resume: Resume): void;
  applyPrefs(next: Prefs): void;
  /** Auto's options were changed: the project's Auto play. */
  changeAuto(auto: AutoSettings): void;
  dragAuto(auto: AutoSettings | null): void;
  /** Auto's mods were applied in the studio: the project's, as a step of its own. */
  changeAutoMods(auto: AutoSettings): void;
  /** What undoes the change of mods the failed load was made for (null: it was not). */
  modsUndo(): (() => void) | null;
  /** A playback loaded with `mods`. */
  loadedWith(mods: readonly AppliedMod[]): void;
  /** An export asked while the playback was mounted again, for the one that loads next. */
  readonly exportOnLoad: ExportOnLoad;
}

/** Mounts the playback once; a reload (another skin, other settings) mounts it again. */
function mountOnce(
  root: HTMLElement,
  options: PlaybackOptions,
  resume: Resume | null,
  looks: Looks,
): MountedOnce {
  const { project, reload, applyPrefs } = looks;
  const { output, master } = options;
  const lifetime = new AbortController();
  // Created at once: its clock estimate improves with every read, so it has
  // settled by the time the playback starts.
  const music = new MusicPlayer(output.context, {
    destination: master,
    fileOffset: () => songFileOffset(project.state),
  });
  // The Skin menu is the project's: the same in the player's top bar and the studio's. It exists
  // from the start (so that a skin chosen after a load that failed loads again) and reads the
  // project once there is one.
  let skinMenu: SkinMenu | null = null;
  const showSkinMenu = (): void => {
    if (skinMenu !== null) return;
    skinMenu = new SkinMenu({
      project: () => project.state?.project ?? null,
      styles: currentStyles,
      hasBeatmapSkin: () => ctx.loaded?.data.hasBeatmapSkin ?? false,
      edit: (change) => void project.state?.edit(change.edits, change.also),
      onError(error) {
        console.error(error);
        showToast(describeError(error), 'error');
      },
    });
    chrome.setSkinControls([skinMenu.marker, skinMenu.element]);
  };
  // The renderers of the other skins the project's clips draw with, once the playback is loaded.
  let plays: PlayerPlays | null = null;
  let environment: SkinEnvironment = DEFAULT_ENVIRONMENT;
  const makePlays = (renderer: GameRenderer): void => {
    plays?.dispose();
    const loaded = ctx.loaded;
    if (loaded === null) return;
    plays = new PlayerPlays(renderer, {
      container: chrome.stage,
      play: loaded,
      hostEnvironment: environment,
      timeline: () => project.state?.timeline ?? null,
      lookAt: (moment) => ctx.timing.look(moment),
      // Every skin is loaded: one that cannot be read is the default one (`ProjectSkins`).
      skins: () => Promise.resolve(null),
      onProblem: (message) => showToast(message, 'warning'),
      // A skin loaded or let go of: the HUD parts that draw its pictures are made again with it.
      onSkins: () => {
        renderer.setVideo(projectVideoLook(project.video, ctx.timing, ctx.skinOf));
        ctx.wake();
      },
    });
    plays.follow();
  };
  const controller: PlayController = new PlaybackController({
    music,
    output,
    toast: (message, kind) => showToast(message, kind),
    exit: () => ctx.exit(),
    skipIntro: () => ctx.look.skipIntro,
    // The player has no export to follow, so "match the export" is 60 here.
    previewRate: () =>
      previewRateOf(loadPrefs().performance.previewRate, currentDisplayRate(), null),
  });
  const chrome = buildChrome(root, {
    title: options.title,
    project,
    signal: lifetime.signal,
    onBack: () => ctx.exit(),
    onExport: () => void exportVideo(),
  });
  const ctx = createPlayContext({
    options,
    project,
    startSeed: looks.startSeed,
    controller,
    music,
    chrome,
    signal: lifetime.signal,
    resume,
    wanted: looks.wanted,
    applyPrefs,
    changeAuto: looks.changeAuto,
    dragAuto: looks.dragAuto,
    changeAutoMods: looks.changeAutoMods,
    modsUndo: looks.modsUndo,
    // Not at once: what asks (a toggle) goes on with the rest of its work first.
    syncLook: (open) => queueMicrotask(() => void (open ? settleLook() : syncLook())),
    skins: looks.skins,
    skinOf: (environment) => plays?.skinOf(environment) ?? null,
    dispose: () => dispose(),
  });
  showSkinMenu();
  ctx.applyVolumes();
  // A mute from outside (Ctrl+F4) is heard at once.
  followVolume(ctx.applyVolumes, lifetime.signal);
  if (resume) {
    controller.setSpeed(resume.speed);
    if (resume.hudHidden) controller.toggleHud();
  }
  let stopFollowing: (() => void) | undefined;
  const exportVideo = exportVideoOf(ctx, {
    pressed: () => looks.exportOnLoad.pressed(),
    ask: (lineage, press) => {
      if (!failed) looks.exportOnLoad.ask(lineage, press);
    },
  });
  const exportOnLoad = (): void => void exportVideo();
  const stopListening = listenToWindow(ctx, exportVideo);
  const watchContext = contextRecovery({
    signal: lifetime.signal,
    current: () => controller.current?.renderer ?? null,
    onLost: () => controller.pause(),
    create: () =>
      ctx.loaded
        ? createPlaybackRenderer(ctx.loaded.data, ctx.loaded.rules, ctx.rendererSettings)
        : Promise.reject(new Error('No playback is loaded.')),
    install: (renderer) => {
      controller.replaceRenderer(renderer);
      // The renderers of the other skins shared the lost context: made again for the new one.
      makePlays(renderer);
    },
    onError: ctx.fail,
  });
  /**
   * What the playback was loaded with: mounted again when the project's look is not that any more
   * (a skin chosen for its first clip, an undo, a layout preset applied). Null while it loads.
   */
  let loadedAs: LoadLook | null = null;
  let failed = false;
  const syncLook = (): void => {
    if (ctx.disposed) return;
    skinMenu?.refresh();
    // A load that failed is tried again with what the project has now (another skin chosen).
    if (failed) {
      failed = false;
      reload(ctx.here());
      return;
    }
    if (loadedAs === null) return;
    if (looks.skins.unasked) {
      // Another version was opened, say: its skins are looked for before they are loaded.
      void looks.skins
        .lookAtNew()
        .then(() => (ctx.loaded?.studio.active ? settleLook() : syncLook()));
      return;
    }
    // The renderer keeps the frame it was made with: another version's can have another shape.
    const drawn = controller.current?.renderer.frameLayout.frame;
    const frame = drawn === undefined ? null : shapeOfSize(drawn);
    const { skins } = looks;
    const again = mountAgain(
      { frame, look: loadedAs },
      project.shape,
      looks.wantedLook(),
      skins.held,
    );
    if (again !== 'keep') {
      if (again === 'later') skins.followLater();
      else reload(ctx.here());
      return;
    }
    // Auto's cursor is worked out again in place: the project's, after an undo or a layout preset.
    ctx.loaded?.auto?.options.apply(looks.wanted().auto);
    // Skins the project's clips came to draw with are loaded beside the first one's, and the
    // samples of the skins its game sound clips came to play.
    plays?.follow();
    void ctx.loaded?.sounds.follow();
    skinMenu?.refresh();
    ctx.wake();
  };
  /** {@link syncLook}, after the skins of the project that cannot be read were seen to. */
  const settleLook = async (): Promise<void> => {
    await looks.skins.settle();
    syncLook();
  };
  /** Follows the project's changes (from the start, so that a skin chosen after a failed load loads again). */
  const follow = (): void => {
    if (stopFollowing !== undefined || project.state === null) return;
    stopFollowing = project.state.subscribe((change) => {
      if (change === 'project') queueMicrotask(syncLook);
    });
  };
  follow();
  // The studio's keys come with the playback it is part of: until this one has loaded, Ctrl+Z
  // and Ctrl+Y still take the project's history, which is the project's and not the playback's.
  if (resume?.studio === true) {
    followHistoryKeys({
      signal: lifetime.signal,
      state: () => project.state,
      // Also after a load that failed: an undo then loads again, as a skin chosen does.
      withoutStudio: () => ctx.loaded === null,
      toast: (message) => showToast(message, 'info'),
    });
  }
  loadPlayback(ctx, resume?.studio === true).then(
    ({ loaded, setup, look, environment: drawn }) => {
      if (ctx.disposed) {
        releasePlayback(loaded, setup);
        return;
      }
      loadedAs = look;
      looks.loadedWith(look.autoMods);
      environment = drawn;
      ctx.loaded = loaded;
      makePlays(setup.renderer);
      showLoadedPlayback(ctx, loaded, setup, resume, watchContext);
      looks.skins.shown({
        reload: () => reload(ctx.here()),
        follow: syncLook,
        studioOpen: () => ctx.loaded?.studio.active ?? false,
        playing: () => controller.playing,
      });
      if (resume?.vertical === true) loaded.studio.goVertical();
      follow();
      skinMenu?.refresh();
      // A change that came while this mount was loading is not lost.
      syncLook();
      if (!ctx.disposed) looks.exportOnLoad.loaded(exportOnLoad);
    },
    (error: unknown) => {
      if (ctx.disposed) return;
      failed = true;
      looks.exportOnLoad.failed();
      follow();
      ctx.fail(error);
    },
  );
  controller.start();

  function setVolume(next: VolumeSettings): void {
    ctx.volume = next;
    ctx.applyVolumes();
    ctx.loaded?.panel.setVolume(ctx.volume);
  }

  function dispose(): void {
    if (ctx.disposed) return;
    ctx.disposed = true;
    looks.exportOnLoad.unloaded(exportOnLoad);
    looks.skins.shown(null);
    const live = controller.current;
    controller.dispose();
    lifetime.abort();
    chrome.queuePanel.dispose();
    stopListening();
    setToastSlot(null);
    skinMenu?.dispose();
    plays?.dispose();
    stopFollowing?.();
    if (ctx.loaded && live) releasePlayback(ctx.loaded, live);
    ctx.loaded = null;
    music.dispose();
  }

  return {
    dispose,
    setPrefs(_look, nextVolume) {
      // The look is the project's: of the settings only the audio offset (read when a session is
      // made) and the volumes matter here.
      ctx.look = looks.wanted().playback;
      setVolume(nextVolume);
      ctx.wake();
    },
    setVolume,
    here: () => ctx.here(),
    facts() {
      const { loaded } = ctx;
      const studio = loaded?.studio.active ?? resume?.studio === true;
      return {
        screen: studio ? 'studio' : 'player',
        ready: loaded !== null && (!studio || loaded.studio.settled),
        playing: controller.playing,
        studio: loaded !== null && studio ? loaded.studio.facts() : null,
      };
    },
    hold() {
      const wasPlaying = controller.playing;
      controller.pause();
      return () => {
        if (wasPlaying && !ctx.disposed && !controller.playing) controller.playPause();
      };
    },
  };
}
