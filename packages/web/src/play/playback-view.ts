/**
 * The playback screen: a difficulty played by Auto or by a replay, with a
 * top bar (back to the library, the title, notes on the judgement; for Auto,
 * its mods, cursor and options; the skin) above the picture and the player's
 * control bar below it. The natural cursor's options open in a panel beside
 * them.
 */

import { skipTargetTime } from '@ord/core';
import type { GameEvent, LayoutRect, ProjectPlay, ReplayInfo } from '@ord/core';
import type { TimelineRules } from '@ord/core/edit';
import type { PlayFacts } from '@ord/core/edit';
import { MusicPlayer } from '../audio/music-player.ts';
import type { AudioOutput } from '../audio/output.ts';
import type { VolumeSettings } from '../audio/volume.ts';
import { applyAudibleVolume, followVolume } from '../audio/volume-sync.ts';
import { el } from '../dom.ts';
import { isRepeatedPlayPause } from '../keys/shortcuts.ts';
import type { PlaybackPrefs } from '../export-prefs.ts';
import { mediaLengths } from '../assets/asset-catalogue.ts';
import { exportSourceOf } from '../export/export-source.ts';
import { playFactsOf } from '../export/play-facts.ts';
import { previewOnline } from '../export/job-online.ts';
import { askThrough } from '../playback/online-play.ts';
import { projectVideoLook } from '../playback/video-look.ts';
import type { VideoTiming } from '../playback/video-look.ts';
import { openProjectExport } from '../export-ui/export-host.ts';
import type { StudioLayoutPrefs } from '../studio/layout-prefs.ts';
import { createQueuePanel } from '../export-ui/queue-panel.ts';
import { loadPrefs } from '../prefs-store.ts';
import type { AutoSettings, Prefs } from '../prefs.ts';
import type { LayoutPresetLibrary } from '../layout-presets-ui/layout-preset-library.ts';
import { openSettings } from '../settings/settings-screen.ts';
import { describeError } from '../messages.ts';
import { modsWithSpeed, playerLabel } from '../library/replay-model.ts';
import { windowFullScreen } from '../window-full-screen.ts';
import { icon } from '../ui/icons.ts';
import { setToastSlot, showToast } from '../ui/toast.ts';
import { AutoGenerator } from '../playback/auto-generator.ts';
import { AutoOptions } from './auto-options.ts';
import { contextRecovery } from '../playback/context-recovery.ts';
import { playerKey } from './controls.ts';
import { clampToTimeline } from '../playback/timeline-range.ts';
import { loadErrorMessage } from './load-error.ts';
import type { PlayTarget } from '../playback/load.ts';
import { PlayerPanel } from './player-panel.ts';
import { PlaybackController } from './playback-controller.ts';
import { mountStudio } from '../studio/mount-studio.ts';
import { ProjectHost, projectOfPlay } from '../studio/project-host.ts';
import { projectMenuButton, settingsButton } from './top-buttons.ts';
import { startStudioProject } from '../studio/project-start.ts';
import type { SceneDefaults } from '../studio/project.ts';
import type { Studio } from '../studio/studio.ts';
import { SkinMenu } from './skin-menu.ts';
import { overridesChanged } from '../playback/beatmap-overrides.ts';
import { createPlaybackRenderer, setUpPlayback } from '../playback/playback-setup.ts';
import type { PlaybackSetup, RendererSettings } from '../playback/playback-setup.ts';
import { exposePlaybackHook, exposeProjectHook } from './test-hook.ts';
import { breakSpans, objectDensity } from './timeline-data.ts';
import { failTime, markersBeforeFail, timelineMarkers } from '../playback/timeline-markers.ts';
import type { MarkersContent } from './timeline-markers-view.ts';

/** Bins of the timeline's density graph. */
const DENSITY_BINS = 160;

export interface PlaybackOptions {
  readonly target: PlayTarget;
  /** The replay to play; null plays Auto. */
  readonly replay: ReplayInfo | null;
  /** Shown in the top bar while loading. */
  readonly title: string;
  /** The MD5 of the beatmap's difficulty (lower-case hex). */
  readonly beatmapMd5: string;
  /** The id of the project to open; by default the play's version saved last. */
  readonly projectId?: string | undefined;
  /** How Auto plays, when it does. */
  readonly auto: AutoSettings;
  readonly showHit300: boolean;
  /** The background dim, the cursor size and the preview's audio offset when it starts. */
  readonly playback: PlaybackPrefs;
  /** The rules a new project's time line is laid out by (the cards, the failure screen, the HUD). */
  readonly timelineRules: TimelineRules;
  /** The scenes of the export settings: those of a project that has none of its own yet. */
  readonly scenes: SceneDefaults;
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
  /** The user sized the studio's panels (to remember it). */
  onStudioLayoutChange(layout: StudioLayoutPrefs): void;
  /**
   * A layout preset set the settings (the skin, the gameplay look, Auto's cursor, the export
   * settings and volumes): to remember them. The playback loads again when what it shows changed.
   */
  onPrefsChange(prefs: Prefs): void;
  /** The user's layout presets. */
  readonly layoutPresets: LayoutPresetLibrary;
  /** Asks whether the player may be left (what it changed is written first); false stays. */
  canLeave(): Promise<boolean>;
  /** Leaves the player; `show`: the library opens on the Projects tab, on this play's versions. */
  onExit(show?: ProjectPlay): void;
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
  /** Whether the studio was open. */
  readonly studio: boolean;
}

/** A playback on the screen. */
export interface MountedPlayback {
  /** Takes it down. */
  dispose(): void;
  /** The Playback settings or the volumes were changed elsewhere (the settings): shown at once. */
  setPrefs(look: PlaybackPrefs, volume: VolumeSettings): void;
  /** The volumes were changed elsewhere (the volume display): shown at once. */
  setVolume(volume: VolumeSettings): void;
  /**
   * Pauses it while something covers it (the settings); the function returned plays it on if it
   * was playing.
   */
  hold(): () => void;
}

/**
 * A loaded playback, without its session and renderer: the controller owns those (it replaces
 * them), and they are read from its `current`.
 */
interface Loaded extends Omit<PlaybackSetup, 'renderer' | 'session' | 'autoSession' | 'parts'> {
  readonly panel: PlayerPanel;
  /** The studio around the picture. */
  readonly studio: Studio;
  /** Auto's cursor and options; null for a replay. */
  readonly auto: { readonly options: AutoOptions; readonly generator: AutoGenerator } | null;
  /** What the export's time line is cut from (the play's extent and speed). */
  readonly facts: PlayFacts;
}

/** The markers of a replay's timeline: those up to the fail, if it fails. */
function markersOf(events: readonly GameEvent[]): MarkersContent {
  const fail = failTime(events);
  return { markers: markersBeforeFail(timelineMarkers(events), fail), failTime: fail, auto: false };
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
  // The studio's project lives as long as the screen, through reloads (and its undo history with
  // it), and is kept as a file of the library after every change.
  // The project's frame length, read from the settings when they change (edits ask for it often).
  let frameMs = 1000 / loadPrefs().export.video.fps;
  // The rules a new join and a new project follow, read again when the settings change.
  let timelineRules = options.timelineRules;
  const play = projectOfPlay(options);
  const studio = new ProjectHost(
    { play: play.play, id: options.projectId },
    options.scenes,
    () => timelineRules,
    () => frameMs,
    (opened) => startStudioProject(opened, { scenes: options.scenes, prefs: loadPrefs() }),
    play.describe,
  );
  const reload = (skinId: string, resume: Resume): void => {
    options.onSkinChange(skinId);
    mounted.dispose();
    latest = { ...latest, target: { ...latest.target, skinId } };
    mounted = mountOnce(root, tracked(), resume, reload, studio, applyPrefs);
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
  let mounted = mountOnce(root, tracked(), null, reload, studio, applyPrefs);
  return {
    dispose() {
      mounted.dispose();
      studio.dispose();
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

function mountOnce(
  root: HTMLElement,
  options: PlaybackOptions,
  resume: Resume | null,
  reload: (skinId: string, resume: Resume) => void,
  project: ProjectHost,
  applyPrefs: (next: Prefs, resume: () => Resume) => void,
): MountedPlayback {
  const { output, master } = options;
  const audio = output.context;
  const lifetime = new AbortController();
  const listen = { signal: lifetime.signal };
  const fullScreen = windowFullScreen();
  let disposed = false;
  let loaded: Loaded | null = null;
  // Created at once: its clock estimate improves with every read, so it has
  // settled by the time the playback starts.
  const music = new MusicPlayer(audio, { destination: master });
  let volume = options.volume;
  let look = options.playback;
  /** The settings the video's look reads (the scenes' accent), read again when they change. */
  let videoPrefs = loadPrefs();
  /** Sets the volumes on the output, the music and (once loaded) the effects. */
  const applyVolumes = (): void =>
    applyAudibleVolume(volume, { master, music, effects: loaded?.bank ?? null });
  applyVolumes();
  // A mute from outside (Ctrl+F4) is heard at once.
  followVolume(applyVolumes, lifetime.signal);
  const controller = new PlaybackController<PlaybackSetup['session'], PlaybackSetup['renderer']>({
    music,
    output,
    toast: (message, kind) => showToast(message, kind),
    exit: () => exit(),
    skipIntro: () => look.skipIntro,
  });
  const wake = (): void => controller.wake();
  if (resume) {
    controller.setSpeed(resume.speed);
    if (resume.hudHidden) controller.toggleHud();
  }
  /** Where the playback is, for one reloaded in its place. */
  const here = (): Resume => {
    const session = controller.current?.session;
    return {
      time: session?.time ?? null,
      playing: session?.playing ?? false,
      speed: controller.speed,
      hudHidden: controller.hudHidden,
      studio: loaded?.studio.active ?? resume?.studio ?? false,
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
  const status = el('div', { class: 'playback-status', text: 'Loading…' });
  const view = el('div', { class: 'playback-view' }, [stage, status]);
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
  const settings = settingsButton(() => openSettings('playback'));
  const top = el('div', { class: 'playback-top' }, [
    back,
    title,
    toastSlot,
    exportButton,
    projectMenuButton(project),
    queuePanel.button,
    skinMenu.element,
    settings,
  ]);
  const bottom = el('div', { class: 'playback-bottom' });
  const screen = el('div', { class: 'playback', attrs: { 'data-state': 'loading' } }, [
    top,
    view,
    bottom,
  ]);
  root.replaceChildren(screen);
  setToastSlot(toastSlot);

  function exit(show?: ProjectPlay): void {
    void options.canLeave().then((leave) => {
      if (!leave) return;
      dispose();
      options.onExit(show);
    });
  }

  let exporting = false;
  /** Opens the export dialog on what the player shows (the playback pauses meanwhile). */
  async function exportVideo(): Promise<void> {
    if (exporting) return;
    // A time line that keeps nothing of this play makes no video.
    const problem = loaded?.studio.exportProblem() ?? null;
    if (problem !== null) {
      showToast(problem, 'error');
      return;
    }
    exporting = true;
    controller.pause();
    // The playback the export was asked of: one left or replaced while waiting makes no job.
    const asked = { loaded, session: controller.current?.session };
    const open = () =>
      !disposed && loaded === asked.loaded && controller.current?.session === asked.session;
    try {
      // What the website told the preview, pictures and all, before a job is made of it.
      const online = await previewOnline(
        askThrough(window.ord!),
        asked.session?.widgetFeed ?? null,
        project.state!.committed.timeline,
        { waiting: () => showToast('Preparing online data…'), open },
      );
      if (online === 'closed') return;
      if (online === 'loading') {
        showToast(
          'The osu! website’s data of this play is still loading: export again in a moment.',
          'warning',
        );
        return;
      }
      // The studio's project as it stands (open or not), and the HUD as shown.
      await openProjectExport({
        source: await exportSourceOf(options, loaded?.playedAt ?? Date.now()),
        online,
        prefs: { ...loadPrefs(), skinId: options.target.skinId, volume },
        hudHidden: controller.hudHidden,
        onPrefsChange: options.onPrefsChange,
        state: project.state!,
        openMixer: () => loaded?.studio.showMixer(),
        stillOpen: () => open() && asked.loaded !== null,
      });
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
  const stopFullScreen = fullScreen.subscribe((on) => loaded?.panel.setFullscreen(on));
  // A file dropped here is not an import; without this the page would open it.
  for (const type of ['dragover', 'drop'] as const) {
    window.addEventListener(type, (event) => event.preventDefault(), listen);
  }

  // ---- Loading -----------------------------------------------------------------

  // What the renderer reads of the time line: the studio's, once the play is loaded.
  const timing: VideoTiming = {
    clock: (time) => loaded?.studio.timing.clock(time) ?? null,
    shown: (time) => loaded?.studio.timing.shown(time) ?? null,
    playfield: (time) => loaded?.studio.timing.playfield(time) ?? null,
  };
  const rendererSettings: RendererSettings = {
    stage,
    showHit300: options.showHit300,
    look: () => look,
    video: () => projectVideoLook(project.video, videoPrefs, timing),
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
        toggleFullscreen: () => fullScreen.toggle(),
        seekTo: (time) => controller.seekTo(time),
        jumpToMarker: (direction) => controller.jumpToMarker(direction),
      },
    });
  }

  /** The boxes drawn of the elements without a rect of their own, as the edits need them. */
  function studioBoxes(): ReadonlyMap<string, LayoutRect> {
    const boxes = new Map<string, LayoutRect>();
    const layout = project.video.layout;
    const playfield = layout.elements.find((element) => element.type === 'playfield');
    const drawn = controller.current?.renderer.elementBoxes(playfield?.id ?? 'playfield');
    for (const [id, box] of drawn ?? []) boxes.set(id, box);
    const box = playfield === undefined ? undefined : boxes.get(playfield.id);
    if (box !== undefined) boxes.set('playfield', box);
    return boxes;
  }

  async function load(): Promise<{ loaded: Loaded; setup: PlaybackSetup }> {
    // A new project's look (the layout preset it starts from) is needed to draw the video.
    await project.ready();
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
    const { data, replay, playedAt, rules, notices, bank, range, audioMissing } = setup;
    const panel = createPanel(setup);
    const markers = playMarkers(setup);
    const facts = playFactsOf(
      { data, rules, startTime: range.start, songLength: setup.songLength },
      look.skipIntro,
      markers.failTime,
    );
    // The project's time line for this play: kept, fitted to it, or new.
    const attached = project.attach(facts, () => ({
      mediaLengths: mediaLengths(),
      resolvedRects: studioBoxes(),
    }));
    if (attached.origin === 'fitted') {
      showToast('The timeline had parts outside this play; they were cut to fit it.', 'warning');
    } else if (attached.origin === 'rebuilt') {
      showToast(
        'The timeline kept for this video could not be used; a new one was made from the defaults.',
        'warning',
      );
    }
    // What of the layout preset's tracks the new time line could not have as the layout preset does.
    if (attached.notes.length > 0) showToast(attached.notes.join(' · '), 'warning');
    const loaded: Loaded = {
      data,
      replay,
      playedAt,
      rules,
      notices,
      bank,
      range,
      audioMissing,
      panel,
      studio: mountStudio({
        screen,
        view,
        stage,
        top,
        exportButton,
        panel,
        controller,
        project: attached.state,
        setup,
        facts,
        target: options.target,
        markers,
        videoPrefs: () => videoPrefs,
        frameMs: () => project.frameMs(),
        prefs: () => ({ ...loadPrefs(), skinId: options.target.skinId, volume }),
        setListenVolume: (listen) => {
          volume = { ...volume, listen };
          options.onVolumeChange(volume);
        },
        applyPrefs: (next) => applyPrefs(next, here),
        layout: {
          prefs: loadPrefs().studio,
          save: (layout) => options.onStudioLayoutChange(layout),
        },
        layoutPresets: options.layoutPresets,
        file: project.file,
        showInProjects: () => exit(project.play),
        toast: (message, kind) => showToast(message, kind),
        wake,
      }),
      auto: options.replay ? null : autoOptions(setup),
      facts,
      songLength: setup.songLength,
    };
    return { loaded, setup };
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
    target.studio.destroy();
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
        skipTarget: skipTargetTime(setup.data.beatmap),
        panel: result.panel,
        autoSession: setup.autoSession,
      });
      // The time line is there now: the renderer draws the video by it (the playfield, the
      // elements), which it was made without.
      setup.renderer.setVideo(projectVideoLook(project.video, videoPrefs, timing));
      exposeProjectHook(() => project.snapshot());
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
      result.panel.setFullscreen(fullScreen.isOn);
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
        () =>
          controller.current?.renderer.drawnElements(
            project.video.layout.elements.find((element) => element.type === 'playfield')?.id ??
              'playfield',
          ) ?? [],
        lifetime.signal,
      );
      if (resume?.studio) result.studio.toggle();
      const from = resume?.time ?? null;
      if (from === null) controller.playFromStart();
      else if (resume?.playing) setup.session.start(clampToTimeline(from, result.range));
      else setup.session.prepare(clampToTimeline(from, result.range));
    },
    (error: unknown) => {
      if (!disposed) fail(error);
    },
  );
  controller.start();

  function setVolume(next: VolumeSettings): void {
    volume = next;
    applyVolumes();
    loaded?.panel.setVolume(volume);
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    const live = controller.current;
    controller.dispose();
    lifetime.abort();
    queuePanel.dispose();
    resizeObserver.disconnect();
    setToastSlot(null);
    skinMenu.dispose();
    stopFullScreen();
    if (loaded && live) release(loaded, live);
    loaded = null;
    music.dispose();
  }

  return {
    dispose,
    setPrefs(next, nextVolume) {
      videoPrefs = loadPrefs();
      controller.current?.renderer.setVideo(projectVideoLook(project.video, videoPrefs, timing));
      // The beatmap's skin elements, hit sounds and colours, and the play's extent in the
      // studio (which the intro skip changes), are set when a playback loads: it loads again,
      // where it was.
      if (overridesChanged(look, next) || look.skipIntro !== next.skipIntro) {
        reload(options.target.skinId, here());
        return;
      }
      look = next;
      controller.current?.renderer.setLook({
        backgroundDim: look.backgroundDim / 100,
        cursorSize: look.cursorSize,
        automaticCursorSize: look.automaticCursorSize,
      });
      setVolume(nextVolume);
      wake();
    },
    setVolume,
    hold() {
      const wasPlaying = controller.playing;
      controller.pause();
      return () => {
        if (wasPlaying && !disposed && !controller.playing) controller.playPause();
      };
    },
  };
}
