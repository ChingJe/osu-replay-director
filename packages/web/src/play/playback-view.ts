/**
 * The playback screen: a difficulty played by Auto or by a replay, with a
 * top bar (back to the library, the title, notes on the judgement; for Auto,
 * its mods, cursor and options; the skin) above the picture and the player's
 * control bar below it. The natural cursor's options open in a panel beside
 * them.
 */

import { beatmapEndTime, clockRate } from '@ord/core';
import type { ExportSource, GameEvent, ProgramSettings, ReplayInfo } from '@ord/core';
import { MusicPlayer } from '../audio/music-player.ts';
import type { AudioOutput } from '../audio/output.ts';
import { applyVolume } from '../audio/volume.ts';
import type { VolumeSettings } from '../audio/volume.ts';
import { el } from '../dom.ts';
import { isRepeatedPlayPause } from '../help/shortcuts.ts';
import type { PlaybackPrefs } from '../export-prefs.ts';
import { buildExportJob } from '../export/build-job.ts';
import { openExportDialog } from '../export/export-dialog.ts';
import { createQueuePanel } from '../export/queue-panel.ts';
import { IpcCallError, call } from '../library/ipc.ts';
import { loadPrefs } from '../prefs.ts';
import type { AutoSettings } from '../prefs.ts';
import { openSettings } from '../settings/settings-screen.ts';
import { describeError } from '../shell/messages.ts';
import { modsWithSpeed, playerLabel } from '../shell/replay-model.ts';
import { icon } from '../ui/icons.ts';
import { setToastSlot, showToast } from '../ui/toast.ts';
import { AutoGenerator } from './auto-generator.ts';
import { AutoOptions } from './auto-options.ts';
import { contextRecovery } from './context-recovery.ts';
import { clampToTimeline, playerKey } from './controls.ts';
import { PlayLoadError } from './load.ts';
import type { PlayTarget } from './load.ts';
import { PlayerPanel } from './player-panel.ts';
import { PlaybackController } from './playback-controller.ts';
import { playExtent } from './segment-edit.ts';
import type { SegmentState } from './segment-edit.ts';
import { SegmentMode } from './segment-mode.ts';
import { SkinMenu } from './skin-menu.ts';
import { overridesChanged } from './beatmap-overrides.ts';
import { createPlaybackRenderer, setUpPlayback } from './playback-setup.ts';
import type { PlaybackSetup, RendererSettings } from './playback-setup.ts';
import { exposePlaybackHook } from './test-hook.ts';
import { breakSpans, objectDensity } from './timeline-data.ts';
import { failTime, markersBeforeFail, timelineMarkers } from './timeline-markers.ts';
import type { MarkersContent } from './timeline-markers-view.ts';

/** Bins of the timeline's density graph. */
const DENSITY_BINS = 160;

export interface PlaybackOptions {
  readonly target: PlayTarget;
  /** The replay to play; null plays Auto. */
  readonly replay: ReplayInfo | null;
  /** Shown in the top bar while loading. */
  readonly title: string;
  /** How Auto plays, when it does. */
  readonly auto: AutoSettings;
  readonly showHit300: boolean;
  /** The background dim, the cursor size and the preview's audio offset when it starts. */
  readonly playback: PlaybackPrefs;
  /** The program's choices besides the segments (the intro, outro, failure screen, HUD). */
  readonly program: Omit<ProgramSettings, 'segments'>;
  /** The audio graph of the page: the context's output and the node everything plays through. */
  readonly output: AudioOutput<AudioContext>;
  readonly master: GainNode;
  /** The user's volumes when the playback starts. */
  readonly volume: VolumeSettings;
  /** The user changed the volumes in the player (to remember them). */
  onVolumeChange(volume: VolumeSettings): void;
  /** Auto's settings were changed in the player (to remember them). */
  onAutoChange(settings: AutoSettings): void;
  /** Another skin was chosen in the player (to remember it); the playback reloads with it. */
  onSkinChange(skinId: string): void;
  onExit(): void;
}

/**
 * Where a playback reloaded (with another skin, or other Playback settings) goes on from: as
 * the one before was.
 */
interface Resume {
  /** The time it was at; null when it had not loaded yet. */
  readonly time: number | null;
  readonly playing: boolean;
  readonly speed: number;
  readonly hudHidden: boolean;
  /** The segments kept so far, and whether their mode was on; null when it had not loaded. */
  readonly segments: { readonly state: SegmentState; readonly on: boolean } | null;
}

/** A playback on the screen. */
export interface MountedPlayback {
  /** Takes it down. */
  dispose(): void;
  /** The Playback settings or the volumes were changed elsewhere (the settings): shown at once. */
  setPrefs(look: PlaybackPrefs, volume: VolumeSettings): void;
  /**
   * Pauses it while something covers it (the settings); the function returned plays it on if it
   * was playing.
   */
  hold(): () => void;
}

/** A mounted playback as `mountOnce` gives it; `keepFullscreen` when another takes its place. */
interface MountedOnce extends Omit<MountedPlayback, 'dispose'> {
  dispose(keepFullscreen?: boolean): void;
}

/**
 * A loaded playback, without its session and renderer: the controller owns those (it replaces
 * them), and they are read from its `current`.
 */
interface Loaded extends Omit<PlaybackSetup, 'renderer' | 'session' | 'autoSession'> {
  readonly panel: PlayerPanel;
  /** The segments mode, on the panel. */
  readonly segments: SegmentMode;
  /** Auto's cursor and options; null for a replay. */
  readonly auto: { readonly options: AutoOptions; readonly generator: AutoGenerator } | null;
}

/** The markers of a replay's timeline: those up to the fail, if it fails. */
function markersOf(events: readonly GameEvent[]): MarkersContent {
  const fail = failTime(events);
  return { markers: markersBeforeFail(timelineMarkers(events), fail), failTime: fail, auto: false };
}

/**
 * What to tell the user about a failed load: the messages written for them,
 * and a generic one for anything unexpected (its details go to the console).
 */
function loadErrorMessage(error: unknown): string {
  if (error instanceof PlayLoadError) return error.message;
  if (error instanceof IpcCallError) return describeError(error);
  return 'The playback could not be started.';
}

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
  const reload = (skinId: string, resume: Resume): void => {
    options.onSkinChange(skinId);
    mounted.dispose(true);
    latest = { ...latest, target: { ...latest.target, skinId } };
    mounted = mountOnce(root, tracked(), resume, reload);
  };
  let mounted = mountOnce(root, tracked(), null, reload);
  return {
    dispose: () => mounted.dispose(),
    setPrefs(playback, volume) {
      latest = { ...latest, playback, volume };
      mounted.setPrefs(playback, volume);
    },
    hold: () => mounted.hold(),
  };
}

function mountOnce(
  root: HTMLElement,
  options: PlaybackOptions,
  resume: Resume | null,
  reload: (skinId: string, resume: Resume) => void,
): MountedOnce {
  const { output, master } = options;
  const audio = output.context;
  const lifetime = new AbortController();
  const listen = { signal: lifetime.signal };
  let disposed = false;
  let loaded: Loaded | null = null;
  // Created at once: its clock estimate improves with every read, so it has
  // settled by the time the playback starts.
  const music = new MusicPlayer(audio, { destination: master });
  let volume = options.volume;
  let look = options.playback;
  /** A preview of the video sounds only in places: the music and the effects are muted meanwhile. */
  let muted = false;
  /** Sets the volumes on the output, the music and (once loaded) the effects. */
  const applyVolumes = (): void =>
    applyVolume(muted ? { ...volume, music: 0, effects: 0 } : volume, {
      master,
      music,
      effects: loaded?.bank ?? null,
    });
  applyVolumes();
  const controller = new PlaybackController<PlaybackSetup['session'], PlaybackSetup['renderer']>({
    music,
    output,
    toast: (message, kind) => showToast(message, kind),
    exit: () => exit(),
    toggleFullscreen: () => toggleFullscreen(),
  });
  const wake = (): void => controller.wake();
  if (resume) {
    controller.setSpeed(resume.speed);
    if (resume.hudHidden) controller.toggleHud();
  }
  /** Where the playback is, for one reloaded in its place. */
  const here = (): Resume => {
    // A preview puts the playback back where it was.
    controller.endOverride();
    const session = controller.current?.session;
    const segments = loaded?.segments;
    return {
      time: session?.time ?? null,
      playing: session?.playing ?? false,
      speed: controller.speed,
      hudHidden: controller.hudHidden,
      segments: segments ? { state: segments.saved(), on: segments.active } : null,
    };
  };
  const skinMenu = new SkinMenu({
    skinId: options.target.skinId,
    onChange(skinId) {
      reload(skinId, here());
    },
    onError(error) {
      console.error(error);
      showToast(describeError(error), 'error');
    },
  });

  const stage = el('div', { class: 'playback-stage' });
  const back = el(
    'button',
    {
      class: 'btn btn--ghost btn--sm',
      attrs: { type: 'button', 'data-tip': 'Back to the library', 'data-kbd': 'Esc' },
    },
    [icon('chevron-left'), 'Library'],
  );
  back.addEventListener('click', () => exit(), listen);
  const title = el('span', { class: 'playback-title', text: options.title });
  const status = el('div', { class: 'playback-status', text: 'Loading…' });
  // Toasts go in the top bar so that they never cover the output frame.
  const toastSlot = el('div', { class: 'toast-slot' });
  const queuePanel = createQueuePanel();
  const exportButton = el(
    'button',
    {
      class: 'icon-btn icon-btn--sm',
      attrs: {
        id: 'export-video-button',
        type: 'button',
        'aria-label': 'Export video',
        'data-tip': 'Export video…',
        'data-kbd': 'Ctrl+E',
      },
    },
    [icon('film')],
  );
  exportButton.addEventListener('click', () => void exportVideo(), listen);
  const settingsButton = el(
    'button',
    {
      class: 'icon-btn icon-btn--sm',
      attrs: {
        id: 'player-settings-button',
        type: 'button',
        'aria-label': 'Settings',
        'data-tip': 'Settings',
      },
    },
    [icon('settings')],
  );
  settingsButton.addEventListener('click', () => openSettings('playback'), listen);
  const top = el('div', { class: 'playback-top' }, [
    back,
    title,
    toastSlot,
    exportButton,
    queuePanel.button,
    skinMenu.element,
    settingsButton,
  ]);
  const bottom = el('div', { class: 'playback-bottom' });
  const screen = el('div', { class: 'playback', attrs: { 'data-state': 'loading' } }, [
    top,
    el('div', { class: 'playback-view' }, [stage, status]),
    bottom,
  ]);
  root.replaceChildren(screen);
  setToastSlot(toastSlot);

  function exit(): void {
    dispose();
    options.onExit();
  }

  /**
   * Fullscreen is the whole page (the bars included), so that the tooltips, menus and toasts,
   * which live at the end of the page, still show.
   */
  function toggleFullscreen(): void {
    const request = document.fullscreenElement
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen();
    request.catch((error: unknown) => {
      console.warn('Fullscreen could not be changed:', error);
      showToast('Fullscreen is not available here.', 'warning');
    });
  }

  /** What the video plays: this replay, or Auto as the user has set it up. */
  async function exportSource(): Promise<ExportSource> {
    const { target, replay } = options;
    let md5 = replay?.beatmapMd5 ?? null;
    if (md5 === null) {
      const sets = await call('library.listBeatmapSets', {});
      const set = sets.find((candidate) => candidate.id === target.setId);
      md5 = set?.difficulties.find((d) => d.filename === target.filename)?.md5 ?? null;
    }
    if (md5 === null) throw new Error('This difficulty is not in the library.');
    const beatmap = { setId: target.setId, md5 };
    if (replay) return { kind: 'replay', replayId: replay.id, beatmap };
    const { auto } = loadPrefs();
    return { kind: 'auto', beatmap, mods: [...auto.mods], cursor: auto.cursor };
  }

  let exporting = false;
  /** Opens the export dialog on what the player shows (the playback pauses meanwhile). */
  async function exportVideo(): Promise<void> {
    if (exporting) return;
    exporting = true;
    controller.pause();
    try {
      const prefs = { ...loadPrefs(), skinId: options.target.skinId, volume };
      const job = buildExportJob({
        source: await exportSource(),
        prefs,
        segments: [],
        elements: {},
      });
      await openExportDialog(job);
    } catch (error) {
      console.error(error);
      showToast(describeError(error), 'error');
    } finally {
      exporting = false;
    }
  }

  function setState(state: 'loading' | 'ready' | 'error'): void {
    screen.dataset.state = state;
  }

  window.addEventListener(
    'keydown',
    (event) => {
      if (isRepeatedPlayPause(event)) return;
      // Ctrl+E (Cmd+E on macOS) exports what the player shows.
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.code === 'KeyE') {
        event.preventDefault();
        if (!event.repeat && !document.querySelector('dialog[open]')) void exportVideo();
        return;
      }
      // Keys typed into a dialog (the export dialog's file name) are not the player's.
      if ((event.target as Element | null)?.closest?.('dialog')) return;
      // An open listbox handles its own keys.
      if ((event.target as Element | null)?.closest?.('.menu')) return;
      const action = playerKey(event);
      if (action === null) return;
      event.preventDefault();
      // In fullscreen, Esc only leaves fullscreen (as it does everywhere).
      if (action.type === 'back' && document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {});
        return;
      }
      controller.run(action);
    },
    listen,
  );
  // Whatever the user does may change the picture.
  for (const type of ['keydown', 'pointerdown', 'pointermove', 'wheel'] as const) {
    window.addEventListener(type, wake, { ...listen, capture: true, passive: true });
  }
  // The output frame is refitted whenever its area (the window minus the bars) changes size.
  const resizeObserver = new ResizeObserver(() => {
    wake();
    controller.current?.renderer.resize();
  });
  resizeObserver.observe(stage);
  // A hidden window gets no animation frames, which would leave the loops
  // sounding and nothing drawn: the playback pauses instead.
  document.addEventListener(
    'visibilitychange',
    () => {
      wake();
      if (document.visibilityState === 'hidden') controller.pauseWhileAway();
      else controller.cameBack();
    },
    listen,
  );
  window.addEventListener('focus', () => controller.cameBack(), listen);
  document.addEventListener(
    'fullscreenchange',
    () => loaded?.panel.setFullscreen(document.fullscreenElement !== null),
    listen,
  );
  // A file dropped here is not an import; without this the page would open it.
  for (const type of ['dragover', 'drop'] as const) {
    window.addEventListener(type, (event) => event.preventDefault(), listen);
  }

  // ---- Loading -----------------------------------------------------------------

  const rendererSettings: RendererSettings = {
    stage,
    showHit300: options.showHit300,
    look: () => look,
    hudHidden: () => controller.hudHidden,
  };

  const watchContext = contextRecovery({
    signal: lifetime.signal,
    current: () => controller.current?.renderer ?? null,
    onLost: () => controller.pause(),
    create: () =>
      loaded
        ? createPlaybackRenderer(loaded.data, loaded.rules, rendererSettings)
        : Promise.reject(new Error('No playback is loaded.')),
    install: (renderer) => controller.replaceRenderer(renderer),
    onError: fail,
  });

  /** The markers of the play. Auto plays every object a 300: it has none (and never fails). */
  function playMarkers(setup: PlaybackSetup): MarkersContent {
    return options.replay === null
      ? { markers: [], failTime: null, auto: true }
      : markersOf(setup.session.events);
  }

  function createPanel(setup: PlaybackSetup): PlayerPanel {
    const { data, range } = setup;
    return new PlayerPanel({
      range,
      density: objectDensity(data.beatmap, range, DENSITY_BINS),
      breaks: breakSpans(data.beatmap, range),
      markers: playMarkers(setup),
      speed: controller.speed,
      volume,
      hudHidden: controller.hudHidden,
      handlers: {
        playPause: () => controller.playPause(),
        step: (action) => controller.step(action),
        scrubStart: () => controller.scrubStart(),
        scrub: (time) => controller.scrub(time),
        scrubEnd: () => controller.scrubEnd(),
        setSpeed: (speed) => controller.setSpeed(speed),
        setVolume: (next) => {
          volume = next;
          applyVolumes();
          options.onVolumeChange(next);
        },
        toggleHud: () => controller.toggleHud(),
        toggleFullscreen: () => toggleFullscreen(),
        seekTo: (time) => controller.seekTo(time),
        jumpToMarker: (direction) => controller.jumpToMarker(direction),
      },
    });
  }

  async function load(): Promise<{ loaded: Loaded; setup: PlaybackSetup }> {
    const setup = await setUpPlayback({
      target: options.target,
      replay: options.replay,
      auto: options.auto.cursor,
      autoMods: options.auto.mods,
      speed: controller.speed,
      renderer: rendererSettings,
      audio,
      master,
      music,
    });
    const { data, rules, notices, bank, range, audioMissing } = setup;
    const panel = createPanel(setup);
    const loaded: Loaded = {
      data,
      rules,
      notices,
      bank,
      range,
      audioMissing,
      panel,
      segments: segmentMode(setup, panel),
      auto: options.replay ? null : autoOptions(setup),
    };
    return { loaded, setup };
  }

  /** The segments mode of the playback's panel. */
  function segmentMode(setup: PlaybackSetup, panel: PlayerPanel): SegmentMode {
    const { data, rules, range } = setup;
    const markers = playMarkers(setup);
    return new SegmentMode({
      screen,
      stage,
      panel,
      controller,
      range,
      play: playExtent(
        range.start,
        beatmapEndTime(data.beatmap, rules),
        markers.failTime,
        clockRate(rules.mods),
      ),
      beatmap: data.beatmap,
      markers,
      program: options.program,
      initial: resume?.segments?.state ?? null,
      setMuted(next) {
        if (next === muted) return;
        muted = next;
        applyVolumes();
      },
      ensureAudio: () => output.ensureRunning(),
      toast: (message, kind) => showToast(message, kind),
    });
  }

  /** Auto's cursor menu and options, regenerating the play on every change. */
  function autoOptions(setup: PlaybackSetup): NonNullable<Loaded['auto']> {
    const generator = new AutoGenerator(setup.data.beatmap, setup.data.parsed, setup.rules.mods);
    const auto = new AutoOptions({
      settings: options.auto,
      generator,
      onChange: options.onAutoChange,
      onFrames: (frames) => controller.playAutoFrames(frames),
      onPanel() {
        // The picture's area changes; the resize observer refits it.
        wake();
      },
    });
    return { options: auto, generator };
  }

  function fail(error: unknown): void {
    console.error(error);
    setState('error');
    const message = loadErrorMessage(error);
    status.replaceChildren(
      el('div', { class: 'empty' }, [
        el('div', { class: 'empty__icon' }, [icon('circle-x')]),
        el('h4', {
          text: options.replay ? 'Cannot play this replay' : 'Cannot play this difficulty',
        }),
        el('p', { text: message }),
      ]),
    );
    status.hidden = false;
  }

  function release(target: Loaded, live: Pick<PlaybackSetup, 'session' | 'renderer'>): void {
    live.session.stop();
    target.auto?.options.dispose();
    target.auto?.generator.dispose();
    target.segments.destroy();
    target.panel.destroy();
    target.bank.dispose();
    live.renderer.destroy();
  }

  load().then(
    ({ loaded: result, setup }) => {
      if (disposed) {
        release(result, setup);
        return;
      }
      loaded = result;
      applyVolumes();
      controller.attach({
        session: setup.session,
        renderer: setup.renderer,
        range: result.range,
        panel: result.panel,
        autoSession: setup.autoSession,
      });
      watchContext(setup.renderer);
      const { data } = result;
      const general = data.parsed.metadata;
      const player = options.replay
        ? `${playerLabel(options.replay)} · ${modsWithSpeed(options.replay.mods)}`
        : 'Auto';
      title.replaceChildren(
        el('b', { text: `${general.artist} - ${general.title}` }),
        el('span', { text: ` [${general.version}] · ${player}` }),
      );
      title.after(
        ...result.notices.map((notice) =>
          el(
            'span',
            {
              class: 'badge badge--warning playback-notice',
              attrs: { 'data-tip': notice.detail, 'aria-label': notice.detail },
            },
            [icon('triangle-alert'), notice.label],
          ),
        ),
      );
      bottom.replaceChildren(result.panel.element);
      result.panel.setFullscreen(document.fullscreenElement !== null);
      if (result.auto) {
        skinMenu.element.before(...result.auto.options.controls);
        screen.append(result.auto.options.host);
      }
      status.hidden = true;
      setState('ready');
      if (result.audioMissing) {
        showToast('The audio file of this beatmap is missing; it plays without music.', 'warning');
      }
      exposePlaybackHook(
        () => controller.current?.session ?? setup.session,
        result.auto ? controller.autoGenerations : null,
        result.range,
        data.beatmap,
        () => ({ master: master.gain.value, music: music.volume, effects: result.bank.volume }),
        lifetime.signal,
      );
      if (resume?.segments?.on) result.segments.toggle();
      const from = resume?.time ?? null;
      if (from === null) setup.session.start(result.range.start);
      else if (resume?.playing) setup.session.start(clampToTimeline(from, result.range));
      else setup.session.prepare(clampToTimeline(from, result.range));
    },
    (error: unknown) => {
      if (!disposed) fail(error);
    },
  );
  controller.start();

  function dispose(keepFullscreen = false): void {
    if (disposed) return;
    disposed = true;
    const live = controller.current;
    controller.dispose();
    lifetime.abort();
    queuePanel.dispose();
    resizeObserver.disconnect();
    setToastSlot(null);
    skinMenu.dispose();
    // The library is not shown in fullscreen.
    if (!keepFullscreen && document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    }
    if (loaded && live) release(loaded, live);
    loaded = null;
    music.dispose();
  }

  return {
    dispose,
    setPrefs(next, nextVolume) {
      // The beatmap's hit sounds and colours are chosen when a playback loads: it loads again.
      if (overridesChanged(look, next)) {
        reload(options.target.skinId, here());
        return;
      }
      look = next;
      controller.current?.renderer.setLook({
        backgroundDim: look.backgroundDim / 100,
        cursorSize: look.cursorSize,
      });
      volume = nextVolume;
      applyVolumes();
      loaded?.panel.setVolume(volume);
      wake();
    },
    hold() {
      const wasPlaying = controller.playing;
      controller.pause();
      return () => {
        if (wasPlaying && !disposed && !controller.playing) controller.playPause();
      };
    },
  };
}
