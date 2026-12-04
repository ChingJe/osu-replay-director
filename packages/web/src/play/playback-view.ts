/**
 * The playback screen: a difficulty played by Auto or by a replay, with a
 * top bar (back to the library, the title, notes on the judgement; for Auto,
 * its mods, cursor and options; the skin) above the picture and the player's
 * control bar below it. The natural cursor's options open in a panel beside
 * them.
 */

import { MusicPlayer } from '../audio/music-player.ts';
import type { VolumeSettings } from '../audio/volume.ts';
import { followVolume } from '../audio/volume-sync.ts';
import type { SkinInfo } from '@ord/core';
import { sameLook } from '../project/load-look.ts';
import type { LoadLook } from '../project/load-look.ts';
import {
  lookOfOptions,
  withProjectAuto,
  withProjectLook,
  withSkinsRepaired,
} from './project-look.ts';
import { call } from '../ipc.ts';
import { loadPrefs } from '../prefs/prefs-store.ts';
import { currentDisplayRate, previewRateOf } from '../studio/preview/display-rate.ts';
import type { AutoSettings, Prefs } from '../prefs/prefs.ts';
import { describeError } from '../messages.ts';
import { setToastSlot, showToast } from '../ui/toast.ts';
import { contextRecovery } from '../playback/context-recovery.ts';
import { PlaybackController } from './playback-controller.ts';
import { ProjectHost, projectOfPlay } from '../studio/versions/project-host.ts';
import { startStudioProject } from '../layout-presets/project-start.ts';
import { SkinMenu } from './skin-menu.ts';
import type { BeatmapSkinState } from './skin-menu.ts';
import { overridesChanged } from '../playback/beatmap-overrides.ts';
import { createPlaybackRenderer } from '../playback/playback-setup.ts';
import { AutoChanges, AutoCommit } from './auto-commit.ts';
import { createPlayContext } from './playback-context.ts';
import { exportVideoOf } from './export-video.ts';
import { buildChrome } from './playback-chrome.ts';
import { listenToWindow } from './playback-events.ts';
import { loadPlayback, releasePlayback, showLoadedPlayback } from './playback-loader.ts';
import type { MountedPlayback, PlayController, PlaybackOptions, Resume } from './playback-types.ts';

/**
 * Mounts the playback screen into `root`. A change of skin in the player mounts it again with
 * the new skin, where it was. While the studio is open the playback is the project's: it is
 * loaded with the look of the project's first playfield clip and the project's intro skip, and
 * mounted again when they change (a skin chosen for that clip, an undo, a layout preset applied)
 * or the studio opens or closes on a look that differs from the player's settings. The skins of
 * the other playfield clips are loaded by the studio's preview. An Auto play is played with the
 * project's mods, which its time line is laid out for, and with the cursor of the player's
 * settings, or the project's while the studio is open.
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
  /** Where a change of Auto's options goes: the project's (studio open) or the player's settings. */
  const autoChanges = new AutoChanges(new AutoCommit(() => project.state), {
    current: () => latest.auto,
    set(auto) {
      latest = { ...latest, auto };
      options.onAutoChange(auto);
    },
  });
  // The studio's project lives as long as the screen, through reloads (and its undo history with
  // it), and is kept as a file of the library after every change.
  // The project's frame length, read from the settings when they change (edits ask for it often).
  let frameMs = 1000 / loadPrefs().export.video.fps;
  // The rules a new project follows, read again when the settings change.
  let timelineRules = options.timelineRules;
  const play = projectOfPlay(options);
  const project = new ProjectHost(
    { play: play.play, id: options.projectId },
    options.scenes,
    () => timelineRules,
    () => frameMs,
    (opened) =>
      startStudioProject(opened, {
        scenes: options.scenes,
        autoPlay: play.play.kind === 'auto',
        // A new project takes the choices the player has now.
        prefs: { ...loadPrefs(), skinId: options.target.skinId },
      }),
    play.describe,
  );
  /**
   * The options a playback is loaded with: the player's settings, or the project's look in the
   * studio; an Auto play has the project's mods either way and its cursor in the studio.
   */
  const wanted = (studio: boolean): PlaybackOptions => {
    const state = project.state;
    if (state === null) return tracked();
    const base = studio ? withProjectLook(tracked(), state.project) : tracked();
    return withProjectAuto(base, state.project, studio);
  };
  /** The look a playback is loaded with: the project's in the studio, else the player's. */
  const wantedLook = (studio: boolean): LoadLook => lookOfOptions(wanted(studio));
  /**
   * A playfield clip whose skin the library no longer has takes the default skin, all of them as
   * one step of the project's history and with a warning: the playback and an export could not be
   * made with it.
   */
  const repairSkin = async (): Promise<void> => {
    const state = project.state;
    if (state === null) return;
    let skins: SkinInfo[];
    try {
      skins = await call('library.listSkins', {});
    } catch {
      return;
    }
    const repaired = withSkinsRepaired(state.committed.timeline, skins);
    if (repaired === null || project.disposed) return;
    state.commit({ timeline: repaired.timeline }, `Skin not found: using ${repaired.name}`);
    // After the playback is mounted again for the new skin, which takes its toast slot down.
    setTimeout(
      () =>
        showToast(
          `A skin of this project is not in the library; using ${repaired.name} instead.`,
          'warning',
        ),
      0,
    );
  };
  const reload = (resume: Resume): void => {
    mounted.dispose();
    mounted = mountOnce(root, wanted(resume.studio), resume, looks);
  };
  /** Another skin was chosen in the player's top bar (the studio has no such menu: its clips have their own). */
  const chooseSkin = (skinId: string, resume: Resume): void => {
    if (latest.target.skinId === skinId) return;
    options.onSkinChange(skinId);
    latest = { ...latest, target: { ...latest.target, skinId } };
    reload(resume);
  };
  /** "Ignore beatmap skin" ticked in the player's top bar: the player's setting. */
  const ignoreBeatmapSkin = (ignored: boolean): void => {
    const prefs = loadPrefs();
    applyPrefs({ ...prefs, playback: { ...prefs.playback, ignoreBeatmapSkin: ignored } });
  };
  /** Settings a layout preset gives: kept, and shown (loading again when the look changed). */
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
    // The skin and gameplay look are the project's clips', and Auto's play the project's in the studio.
    mounted.setPrefs(next.playback, next.volume);
  };
  const looks: Looks = {
    project,
    wanted,
    wantedLook,
    repairSkin,
    reload,
    chooseSkin,
    ignoreBeatmapSkin,
    applyPrefs,
    changeAuto: (auto, studio) => autoChanges.change(auto, studio),
  };
  // Paused at the start of the video, as a studio opened on a loaded playback is.
  const first: Resume | null =
    options.openStudio === true
      ? { time: 0, playing: false, speed: 1, hudHidden: false, studio: true }
      : null;
  let mounted = mountOnce(root, tracked(), first, looks);
  return {
    dispose() {
      mounted.dispose();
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
  };
}

/** What a mounted playback asks of the screen that mounts it: the look it is loaded with, and mounting again. */
interface Looks {
  readonly project: ProjectHost;
  /** The options a playback is loaded with: the player's, or the project's look while the studio is open. */
  wanted(studio: boolean): PlaybackOptions;
  /** The skin and gameplay look of `wanted(studio)`, as they are (no round trip through the settings). */
  wantedLook(studio: boolean): LoadLook;
  /** "Ignore beatmap skin" was changed in the skin menu (the player's): the player's setting. */
  ignoreBeatmapSkin(ignored: boolean): void;
  /** Gives a project whose skin is gone the default skin (see `mountPlayback`). */
  repairSkin(): Promise<void>;
  /** Mounts the playback again, where `resume` says. */
  reload(resume: Resume): void;
  /** Another skin was chosen in the player's skin menu. */
  chooseSkin(skinId: string, resume: Resume): void;
  applyPrefs(next: Prefs): void;
  /** Auto's options were changed, `studio`: while the studio is open. */
  changeAuto(auto: AutoSettings, studio: boolean): void;
}

/** Mounts the playback once; a reload (another skin, other settings) mounts it again. */
function mountOnce(
  root: HTMLElement,
  options: PlaybackOptions,
  resume: Resume | null,
  looks: Looks,
): MountedPlayback {
  const { project, reload, applyPrefs } = looks;
  const { output, master } = options;
  const lifetime = new AbortController();
  // Created at once: its clock estimate improves with every read, so it has
  // settled by the time the playback starts.
  const music = new MusicPlayer(output.context, { destination: master });
  // The skin menu is the player's: the studio's clips have their own skins, so it is made for the
  // player's top bar and taken down while the studio is open.
  let skinMenu: SkinMenu | null = null;
  let beatmapSkin: BeatmapSkinState | null = null;
  const showSkinMenu = (shown: boolean): void => {
    if (!shown) {
      skinMenu?.dispose();
      skinMenu = null;
      chrome.setSkinControls([]);
      return;
    }
    if (skinMenu !== null || ctx.disposed) return;
    skinMenu = new SkinMenu({
      skinId: options.target.skinId,
      onChange(skinId) {
        looks.chooseSkin(skinId, ctx.here());
      },
      onError(error) {
        console.error(error);
        showToast(describeError(error), 'error');
      },
      onIgnoreBeatmapSkin(ignored) {
        looks.ignoreBeatmapSkin(ignored);
      },
    });
    if (beatmapSkin !== null) skinMenu.setBeatmapSkin(beatmapSkin);
    chrome.setSkinControls([skinMenu.marker, skinMenu.element]);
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
    controller,
    music,
    chrome,
    signal: lifetime.signal,
    resume,
    applyPrefs,
    changeAuto: looks.changeAuto,
    // Not at once: what asks (a toggle) goes on with the rest of its work first.
    syncLook: (open) => {
      showSkinMenu(!open);
      queueMicrotask(() => void settleLook());
    },
    repairSkin: () => looks.repairSkin(),
    dispose: () => dispose(),
  });
  ctx.applyVolumes();
  // A mute from outside (Ctrl+F4) is heard at once.
  followVolume(ctx.applyVolumes, lifetime.signal);
  if (resume) {
    controller.setSpeed(resume.speed);
    if (resume.hudHidden) controller.toggleHud();
  }
  let stopFollowing: (() => void) | undefined;
  const exportVideo = exportVideoOf(ctx);
  const stopListening = listenToWindow(ctx, exportVideo);
  const watchContext = contextRecovery({
    signal: lifetime.signal,
    current: () => controller.current?.renderer ?? null,
    onLost: () => controller.pause(),
    create: () =>
      ctx.loaded
        ? createPlaybackRenderer(ctx.loaded.data, ctx.loaded.rules, ctx.rendererSettings)
        : Promise.reject(new Error('No playback is loaded.')),
    install: (renderer) => controller.replaceRenderer(renderer),
    onError: ctx.fail,
  });
  /**
   * Mounts the playback again when it is not loaded with the look it should have: the project's
   * while the studio is open (it changed, or the studio opened on one that differs from the
   * player's), the player's otherwise.
   */
  let loadedAs = looks.wantedLook(resume?.studio ?? false);
  const syncLook = (): void => {
    if (ctx.disposed) return;
    const { studio } = ctx.here();
    if (!sameLook(looks.wantedLook(studio), loadedAs)) {
      reload(ctx.here());
      return;
    }
    // Auto's cursor is worked out again in place: the project's, after an undo or a layout preset.
    ctx.loaded?.auto?.options.apply(looks.wanted(studio).auto);
  };
  /** {@link syncLook}, after a project in the studio has a skin the library has. */
  const settleLook = async (): Promise<void> => {
    if (ctx.here().studio) await looks.repairSkin();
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
  if (resume?.studio) void settleLook();
  loadPlayback(ctx).then(
    ({ loaded, setup }) => {
      if (ctx.disposed) {
        releasePlayback(loaded, setup);
        return;
      }
      showLoadedPlayback(ctx, loaded, setup, resume, watchContext);
      beatmapSkin = {
        present: loaded.data.hasBeatmapSkin,
        ignored: options.playback.ignoreBeatmapSkin,
      };
      skinMenu?.setBeatmapSkin(beatmapSkin);
      // The play was loaded with the project's mods, which are not the ones the mount began with
      // when the project was not read yet.
      loadedAs = { ...loadedAs, autoMods: loaded.auto?.options.current.mods ?? [] };
      follow();
      // A change that came while this mount was loading is not lost.
      syncLook();
    },
    (error: unknown) => {
      if (!ctx.disposed) ctx.fail(error);
    },
  );
  // The player's top bar has the skin menu; a playback that resumes in the studio has none.
  if (!resume?.studio) showSkinMenu(true);
  controller.start();

  function setVolume(next: VolumeSettings): void {
    ctx.volume = next;
    ctx.applyVolumes();
    ctx.loaded?.panel.setVolume(ctx.volume);
  }

  function dispose(): void {
    if (ctx.disposed) return;
    ctx.disposed = true;
    const live = controller.current;
    controller.dispose();
    lifetime.abort();
    chrome.queuePanel.dispose();
    stopListening();
    setToastSlot(null);
    skinMenu?.dispose();
    stopFollowing?.();
    if (ctx.loaded && live) releasePlayback(ctx.loaded, live);
    ctx.loaded = null;
    music.dispose();
  }

  return {
    dispose,
    setPrefs(_look, nextVolume) {
      // The beatmap's skin elements, hit sounds and colours, and the play's extent in the
      // studio (which the intro skip changes), are set when a playback loads: it loads again,
      // where it was. In the studio they are the project's, whatever the settings become.
      const wanted = looks.wanted(ctx.loaded?.studio.active ?? false).playback;
      if (overridesChanged(ctx.look, wanted) || ctx.look.skipIntro !== wanted.skipIntro) {
        reload(ctx.here());
        return;
      }
      ctx.look = wanted;
      loadedAs = looks.wantedLook(ctx.here().studio);
      controller.current?.renderer.setLook({
        backgroundDim: ctx.look.backgroundDim / 100,
        cursorSize: ctx.look.cursorSize,
        automaticCursorSize: ctx.look.automaticCursorSize,
      });
      setVolume(nextVolume);
      ctx.wake();
    },
    setVolume,
    hold() {
      const wasPlaying = controller.playing;
      controller.pause();
      return () => {
        if (wasPlaying && !ctx.disposed && !controller.playing) controller.playPause();
      };
    },
  };
}
