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
import { projectVideoLook } from '../playback/video-look.ts';
import { loadPrefs } from '../prefs/prefs-store.ts';
import type { Prefs } from '../prefs/prefs.ts';
import { describeError } from '../messages.ts';
import { setToastSlot, showToast } from '../ui/toast.ts';
import { contextRecovery } from '../playback/context-recovery.ts';
import { PlaybackController } from './playback-controller.ts';
import { ProjectHost, projectOfPlay } from '../studio/versions/project-host.ts';
import { startStudioProject } from '../layout-presets/project-start.ts';
import { SkinMenu } from './skin-menu.ts';
import { overridesChanged } from '../playback/beatmap-overrides.ts';
import { createPlaybackRenderer } from '../playback/playback-setup.ts';
import { createPlayContext } from './playback-context.ts';
import { exportVideoOf } from './export-video.ts';
import { buildChrome } from './playback-chrome.ts';
import { listenToWindow } from './playback-events.ts';
import { loadPlayback, releasePlayback, showLoadedPlayback } from './playback-loader.ts';
import type { MountedPlayback, PlayController, PlaybackOptions, Resume } from './playback-types.ts';

/**
 * Mounts the playback screen into `root`. A change of skin in the player mounts it again with
 * the new skin, where it was.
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
    onAutoChange(auto) {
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
    (opened) => startStudioProject(opened, { scenes: options.scenes, prefs: loadPrefs() }),
    play.describe,
    () => loadPrefs().playback.backgroundDim / 100,
  );
  const reload = (skinId: string, resume: Resume): void => {
    options.onSkinChange(skinId);
    mounted.dispose();
    latest = { ...latest, target: { ...latest.target, skinId } };
    mounted = mountOnce(root, tracked(), resume, reload, project, applyPrefs);
  };
  /** Settings a layout preset gives: kept, and shown (loading again when the look changed). */
  const applyPrefs = (next: Prefs, resume: () => Resume): void => {
    options.onPrefsChange(next);
    frameMs = 1000 / next.export.video.fps;
    timelineRules = next.export.timeline;
    const before = latest;
    latest = {
      ...latest,
      auto: next.auto,
      showHit300: next.showHit300,
      playback: next.playback,
      volume: next.volume,
    };
    const reloads =
      next.skinId !== before.target.skinId ||
      next.showHit300 !== before.showHit300 ||
      JSON.stringify(next.playback) !== JSON.stringify(before.playback) ||
      JSON.stringify(next.auto.cursor) !== JSON.stringify(before.auto.cursor);
    if (reloads) reload(next.skinId, resume());
    else mounted.setPrefs(next.playback, next.volume);
  };
  let mounted = mountOnce(root, tracked(), null, reload, project, applyPrefs);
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

/** Mounts the playback once; a reload (another skin, other settings) mounts it again. */
function mountOnce(
  root: HTMLElement,
  options: PlaybackOptions,
  resume: Resume | null,
  reload: (skinId: string, resume: Resume) => void,
  project: ProjectHost,
  applyPrefs: (next: Prefs, resume: () => Resume) => void,
): MountedPlayback {
  const { output, master } = options;
  const lifetime = new AbortController();
  // Created at once: its clock estimate improves with every read, so it has
  // settled by the time the playback starts.
  const music = new MusicPlayer(output.context, { destination: master });
  const skinMenu = new SkinMenu({
    skinId: options.target.skinId,
    onChange(skinId) {
      reload(skinId, ctx.here());
    },
    onError(error) {
      console.error(error);
      showToast(describeError(error), 'error');
    },
  });
  const controller: PlayController = new PlaybackController({
    music,
    output,
    toast: (message, kind) => showToast(message, kind),
    exit: () => ctx.exit(),
    skipIntro: () => ctx.look.skipIntro,
  });
  const chrome = buildChrome(root, {
    title: options.title,
    project,
    skinMenu: skinMenu.element,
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
    dispose: () => dispose(),
  });
  ctx.applyVolumes();
  // A mute from outside (Ctrl+F4) is heard at once.
  followVolume(ctx.applyVolumes, lifetime.signal);
  if (resume) {
    controller.setSpeed(resume.speed);
    if (resume.hudHidden) controller.toggleHud();
  }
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
  loadPlayback(ctx).then(
    ({ loaded, setup }) => {
      if (ctx.disposed) releasePlayback(loaded, setup);
      else showLoadedPlayback(ctx, loaded, setup, resume, watchContext);
    },
    (error: unknown) => {
      if (!ctx.disposed) ctx.fail(error);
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
    const live = controller.current;
    controller.dispose();
    lifetime.abort();
    chrome.queuePanel.dispose();
    stopListening();
    setToastSlot(null);
    skinMenu.dispose();
    if (ctx.loaded && live) releasePlayback(ctx.loaded, live);
    ctx.loaded = null;
    music.dispose();
  }

  return {
    dispose,
    setPrefs(next, nextVolume) {
      ctx.videoPrefs = loadPrefs();
      controller.current?.renderer.setVideo(
        projectVideoLook(project.video, ctx.videoPrefs, ctx.timing),
      );
      // The beatmap's skin elements, hit sounds and colours, and the play's extent in the
      // studio (which the intro skip changes), are set when a playback loads: it loads again,
      // where it was.
      if (overridesChanged(ctx.look, next) || ctx.look.skipIntro !== next.skipIntro) {
        reload(options.target.skinId, ctx.here());
        return;
      }
      ctx.look = next;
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
