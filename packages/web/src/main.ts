// The entry point of the main window: the library screen and the Auto playback. The hidden
// render window has a page of its own (`export.html`, `export-main.ts`).
import { audioCapture, captureNode } from './audio/capture/audio-capture.ts';
import { installCaptureShortcut } from './audio/capture/capture-shortcut.ts';
import { startDisplayProbe, watchDisplayChanges } from './studio/preview/display-rate.ts';
import './ui/tokens.css';
import './fonts.css';
import './ui/themes.css';
import './ui/base.css';
import './ui/controls.css';
import './ui/containers.css';
import './ui/backdrop.css';
import './ui/volume-overlay.css';
import './ui/auto-mods-picker.css';
import './ui/hint-line.css';
import './ui/api-sample-card.css';
// The screens' styles, in this order: later rules win over earlier ones of the same weight.
import './shell/app.css';
import './shell/screen/library.css';
import './shell/lists/library-list.css';
import './shell/detail/library-detail.css';
import './shell/detail/detail-tabs.css';
import './shell/detail/library-detail-themes.css';
import './shell/lists/replays-tab.css';
import './shell/compare/compare.css';
import './shell/projects/projects-tab.css';
import './shell/projects/save-indicator.css';
import './shell/screen/filter-panel.css';
import './shell/screen/welcome.css';
import './play/playback.css';
import { logUncaughtErrors } from './page-log.ts';
import { flushProjects } from './project/project-files.ts';
import { LayoutPresetLibrary } from './layout-presets/layout-preset-library.ts';
import './play/natural-panel.css';
import './studio/studio.css';
import './studio/library/library-panel.css';
import './studio/panel/inspector.css';
import './ui/player-controls.css';
import './ui/player-fill-list.css';
import './studio/panel/board-rows.css';
import './studio/media/media.css';
import './studio/media/import/import-panel.css';
import './studio/media-library/media-library.css';
import './studio/panel/panel.css';
import './studio/monitor/monitor.css';
import './studio/drop/drop.css';
import './studio/versions/project.css';
import './studio/preview/preview.css';
import './studio/timeline/timeline.css';
import './studio/timeline/timeline-clips.css';
import './studio/timeline/timeline-keys.css';
import './studio/timeline/timeline-audio.css';
import './studio/mixer/mixer.css';
import './thumbnail/thumbnail.css';
import './layout-presets-ui/layout-presets.css';
import './export-ui/export.css';
import './tutorial/tutorial.css';
import './help/help.css';
import './settings/settings.css';
import './settings/api-key.css';
// The CSP forbids eval(); this module swaps PixiJS's generated-code paths for
// eval-free ones. It must be imported before anything renders.
import 'pixi.js/unsafe-eval';
import { AudioOutput } from './audio/output.ts';
import { noteVolume, setVolumeHost } from './audio/volume-sync.ts';
import type { VolumeSettings } from './audio/volume.ts';
import { parseStudioLayout } from './prefs/studio-layout-prefs.ts';
import { call, onEvent } from './ipc.ts';
import { refreshStylePacks } from './project/pack-list.ts';
import { refreshDrafts } from './render/pack/draft-packs.ts';
import { onInstalledListChanged } from './render/pack/installed-packs.ts';
import { prepareBuiltinPresets } from './layout-presets/prepare-presets.ts';
import { upgradeSavedLayoutPresets } from './layout-presets/upgrade-saved.ts';
import { setShortcutOverrides, setTimelineKeymap } from './keys/shortcuts.ts';
import { mountPlayback } from './play/playback-view.ts';
import type { MountedPlayback, PlaybackPlace } from './play/playback-types.ts';
import { DEFAULT_PREFS } from './prefs/prefs.ts';
import type { Prefs } from './prefs/prefs.ts';
import {
  flushPrefs,
  initPrefs,
  loadPrefs,
  rememberLayoutPreset,
  savePrefs,
  selectedLayoutPreset,
} from './prefs/prefs-store.ts';
import { setLibraryPictureLimitMb } from './library/library-pictures.ts';
import { mediaMemory } from './render/media/media-memory.ts';
import { builtinSceneLooks } from '@ord/core';
import type { ProjectPlay, ReplayInfo } from '@ord/core';
import { initialState, showingProjects } from './shell/screen/library-state.ts';
import { revealPlay } from './shell/projects/project-groups.ts';
import { queueFailures } from './export-ui/queue-failures.ts';
import { closeSettings, setSettingsHost } from './settings/settings-screen.ts';
import { openMoveDialog } from './shell/screen/library-dialogs.ts';
import { mountLibrary } from './shell/library-view.ts';
import type { LibraryPosition, MountedLibrary } from './shell/screen/library-types.ts';
import { SYSTEM_LIGHT_QUERY, applyAppearance, watchSystemScheme } from './ui/appearance.ts';
import { notifyLookChange } from './ui/look-change.ts';
import { finishBootAfterFirstFrame, libraryStep, setBootStep } from './boot-screen.ts';
import { pageBackgroundRoot, reportBackground } from './boot-background.ts';
import { askAboutRunning, exportsOf, nothingRunning } from './close-running.ts';
import type { RunningAtClose } from './close-running.ts';
import { answerCloseRequest } from './close-request.ts';
import { listenToImports, runningImports } from './assets/import-jobs.ts';
import type { CloseRequestDeps } from './close-request.ts';
import { settleSaves } from './project/save-guard.ts';
import { installMediaHook } from './render/media/test-hook.ts';
import { installPeaksHook } from './studio/timeline/wave/test-hook.ts';
import { mountSaveIndicator } from './shell/projects/save-indicator.ts';
import { announceUpdate } from './shell/update-notice.ts';
import { askUnsaved } from './shell/projects/unsaved-dialog.ts';
import { el } from './dom.ts';
import { blockInput, installInputBlock } from './ui/block-input.ts';
import { confirmDialog } from './ui/confirm-dialog.ts';
import { showToast } from './ui/toast.ts';
import {
  mountPracticeBar,
  practiceAnew,
  readPractising,
  startPractice,
  takeReturnPlace,
} from './shell/practice.ts';
import type { Resume } from './play/playback-types.ts';
import { Coach } from './tutorial/coach.ts';
import { Guide } from './tutorial/guide.ts';
import { forgetTour, keepTour, keptTour } from './tutorial/tour-state.ts';
import type { Place, StepStart, TourState } from './tutorial/tour-state.ts';
import { putBack, sampleInStudio, studioCopy } from './tutorial/step-place.ts';
import type { Tour } from './tutorial/tour.ts';
import { TOURS } from './tutorial/tours.ts';
import { Tutorials } from './tutorial/tutorials.ts';
import { isPractising } from './ui/practice-lock.ts';
import { installTooltips } from './ui/tooltip.ts';
import { mountVolumeOverlay } from './ui/volume-overlay.ts';

const root = document.querySelector<HTMLElement>('#app');
if (!root) throw new Error('Missing #app element');
const app: HTMLElement = root;

installInputBlock(window);
installMediaHook();
installPeaksHook();
// The display's rate is measured from the boot on, and again when the window is found on
// another display; the preview and the player follow it when the setting says so.
void startDisplayProbe();
watchDisplayChanges();

// The end-to-end tests read what the page saved from its files: they have it written first.
if (__ORD_TEST_HOOKS__) {
  window.__ordTestMasterTap = {
    start: () => audioCapture?.startLevels('player-master'),
    stop: () => audioCapture?.stopLevels('player-master') ?? { rms: [], peak: [] },
  };
  window.__ordTestToast = showToast;
  window.__ordTestFlush = async () => {
    await Promise.all([flushProjects(), flushPrefs()]);
  };
  window.__ordTestPractise = (tour) =>
    practise(tour === undefined ? undefined : { tour, starts: [] });
}

// Ctrl+Alt+Shift+D writes the audio capture to a folder of the application's logs and shows where.
if (__ORD_TEST_HOOKS__) {
  installCaptureShortcut(window, {
    save: async (files) => (await call('app.saveCapture', { files })).folder,
    say: (message, kind) =>
      showToast(message, kind, kind === 'info' ? { durationMs: 60_000 } : undefined),
  });
}

/** The screen currently shown. */
let screen:
  { kind: 'library'; view: MountedLibrary } | { kind: 'playback'; view: MountedPlayback } | null =
  null;
/** The prefs, read from the settings files in `start` before anything is shown. */
let prefs: Prefs = DEFAULT_PREFS;
/** The user's layout presets. */
const layoutPresets = new LayoutPresetLibrary();
/** Where the user was in the library, given back when they return to it from a playback. */
let libraryPosition: LibraryPosition | null = null;

/** One audio context for the page, and the node everything played through it goes to. */
let audioGraph: { output: AudioOutput<AudioContext>; master: GainNode } | null = null;

function audioOutput(): { output: AudioOutput<AudioContext>; master: GainNode } {
  if (audioGraph === null) {
    const audio = new AudioContext({ latencyHint: 'interactive' });
    const master = audio.createGain();
    master.connect(audio.destination);
    if (__ORD_TEST_HOOKS__) {
      captureNode(master, 'player', 'player-master').catch((error: unknown) => {
        console.warn('The audio capture could not tap the player output:', error);
      });
    }
    audioGraph = { output: new AudioOutput(audio), master };
  }
  audioGraph.output.ensureRunning();
  return audioGraph;
}

/** Takes down the screen currently shown. */
function dispose(): void {
  screen?.view.dispose();
  screen = null;
  // What the studio changed last is written now, before the library lists projects.
  void flushProjects();
}

/** What the main process runs; the imports this page knows of are the fallback when it cannot be asked. */
const runningAtClose: RunningAtClose = {
  read: async () => {
    const { exports, imports } = await call('window.runningWork', {}).catch(() => ({
      exports: { items: [], paused: false },
      imports: runningImports().length,
    }));
    return { ...exportsOf(exports), imports };
  },
  confirm: ({ title, paragraphs }) =>
    confirmDialog({
      title,
      name: 'quit-running',
      body: paragraphs.map((text) => el('p', { text })),
      confirmLabel: 'Quit anyway',
    }),
};

const closeRequestDeps: CloseRequestDeps = {
  settle: settleSaves,
  idle: () => nothingRunning(runningAtClose),
  ask: async (saved, shown) => {
    if (!saved) {
      const answer = askUnsaved({
        title: 'Quit with changes not saved?',
        consequence: 'Closing now loses them.',
        stay: 'Cancel',
        goOn: 'Quit anyway',
      });
      shown();
      if (!(await answer)) return false;
    }
    return askAboutRunning(runningAtClose, shown);
  },
  answer: (answer) => call('window.closeAnswer', { answer }),
};

/**
 * Whether the player may be left: what the studio changed is written first, and when it cannot
 * be written the user is asked (the changes then stay in memory, with the Not saved mark).
 */
async function canLeavePlayer(): Promise<boolean> {
  if (await settleSaves()) return true;
  return askUnsaved({
    title: 'Changes are not saved',
    consequence:
      'If you leave, they stay in memory and are written when saving works again, but they are lost if the app closes first.',
    stay: 'Stay',
    goOn: 'Leave anyway',
  });
}

/** Gives the decoded media and the library pictures the memory the user allows (what is over a lowered limit goes at once). */
function applyMemoryLimit(performance: Prefs['performance']): void {
  mediaMemory.setLimit(performance.studioMemoryMb * 1024 * 1024);
  setLibraryPictureLimitMb(performance.libraryPictureCacheMb);
}

/** The theme and the mode the page shows now, to tell a change of the colours from another one. */
let shownLook = '';

/**
 * Puts the appearance on the page's root, tells the main process the colours the next start's
 * loading page begins with, and has what is drawn by script in these colours drawn again when
 * the theme or the mode shown changed.
 */
function applyLook(): void {
  const mode = applyAppearance(document.documentElement, prefs.appearance);
  reportBackground(
    pageBackgroundRoot(document.documentElement),
    mode,
    prefs.appearance.mode === 'system',
  );
  const look = `${prefs.appearance.theme}/${mode}`;
  if (look === shownLook) return;
  shownLook = look;
  notifyLookChange();
}

/** Remembers `next` and applies what the whole page follows: the theme, the shortcut keys and the memory limit. */
function rememberPrefs(next: Prefs): void {
  const appearanceChanged = next.appearance !== prefs.appearance;
  const shortcutsChanged = next.shortcuts !== prefs.shortcuts;
  const keymapChanged = next.keymap !== prefs.keymap;
  const performanceChanged = next.performance !== prefs.performance;
  prefs = next;
  if (performanceChanged) applyMemoryLimit(prefs.performance);
  if (appearanceChanged) applyLook();
  if (shortcutsChanged) setShortcutOverrides(prefs.shortcuts);
  if (keymapChanged) setTimelineKeymap(prefs.keymap);
  savePrefs(prefs);
}

/**
 * Keeps `volume` (changed by the volume display) and shows it on the screen. The followers are
 * told by the caller, once the mutes are settled.
 */
function applyVolume(volume: VolumeSettings): void {
  prefs = { ...prefs, volume };
  savePrefs(prefs);
  if (screen?.kind === 'library') screen.view.setPrefs(prefs);
  else screen?.view.setVolume(volume);
}

/** `show`: the library opens on its Projects tab (the user asked for a play's versions). */
function showLibrary(show?: ProjectPlay, importTokens?: readonly string[]): void {
  dispose();
  if (show !== undefined) {
    libraryPosition = showingProjects(libraryPosition ?? initialState(prefs.library));
    revealPlay(show);
  }
  // Nothing plays outside a playback: a suspended context stops the audio
  // thread from running for nothing. The next playback resumes it.
  audioGraph?.output.suspend();
  const view = mountLibrary(app, {
    prefs,
    position: libraryPosition,
    importTokens,
    onLeave(position) {
      libraryPosition = position;
    },
    onPrefsChange: rememberPrefs,
    onPlay(request) {
      showPlayback(
        request.setId,
        request.filename,
        request.title,
        request.beatmapMd5,
        request.projectId,
        request.replay,
        request.openStudio,
        request.newVertical,
      );
    },
  });
  screen = { kind: 'library', view };
  if (!isPractising()) tutorials.offerIn(view);
}

let shownPlayback: PlaybackPlace | null = null;

function showPlayback(
  setId: string,
  filename: string,
  title: string,
  beatmapMd5: string,
  projectId: string | undefined,
  replay: ReplayInfo | null,
  openStudio: boolean,
  newVertical: boolean,
  resume?: Resume,
): void {
  dispose();
  shownPlayback = { setId, filename, title, beatmapMd5, projectId, replay };
  // Created (or resumed) from the click that starts the playback, which lets it run.
  const { output, master } = audioOutput();
  const view = mountPlayback(app, {
    target: { setId, filename, skinId: prefs.skinId },
    replay,
    title,
    beatmapMd5,
    projectId,
    openStudio,
    newVertical,
    resume,
    auto: prefs.auto,
    showHit300: prefs.showHit300,
    playback: prefs.playback,
    timelineRules: prefs.export.timeline,
    scenes: builtinSceneLooks(),
    output,
    master,
    volume: prefs.volume,
    onVolumeChange(volume) {
      const before = prefs.volume;
      prefs = { ...prefs, volume };
      savePrefs(prefs);
      noteVolume(before, volume);
    },
    onStudioLayoutChange(studio) {
      prefs = { ...prefs, studio };
      savePrefs(prefs);
    },
    onPrefsChange(next) {
      prefs = next;
      savePrefs(prefs);
    },
    layoutPresets,
    canLeave: canLeavePlayer,
    onExit: showLibrary,
  });
  screen = { kind: 'playback', view };
}

/** Remembers prefs changed outside the screen, which gets the changes at once. */
function changePrefs(next: Prefs): void {
  const volumeBefore = prefs.volume;
  rememberPrefs(next);
  if (screen?.kind === 'library') screen.view.setPrefs(prefs);
  else screen?.view.setPrefs(prefs.playback, prefs.volume);
  if (prefs.volume !== volumeBefore) noteVolume(volumeBefore, prefs.volume);
}

const tutorials = new Tutorials({
  prefs: () => prefs,
  setPrefs: changePrefs,
  practise: (state) => practise(state),
  library: () => (screen?.kind === 'library' ? screen.view : null),
});

setSettingsHost({
  prefs: () => prefs,
  setPrefs: changePrefs,
  tutorials: () => tutorials.entries(),
  startTutorial: (id, from) => tutorials.start(id, from),
  moveLibrary(start, onFinished) {
    openMoveDialog({
      ...start,
      prepare() {
        // Playback reads library files: the library is shown (under the settings) instead.
        if (screen?.kind !== 'library') showLibrary();
        if (screen?.kind === 'library') screen.view.prepareMove();
      },
      onFinished(location, error) {
        onFinished(location, error);
        if (screen?.kind === 'library') screen.view.moved(location);
      },
    });
  },
  opened() {
    return screen?.kind === 'playback' ? screen.view.hold() : () => {};
  },
});

/** Where the page is, to come back to from a practice, paused; the studio's view is not kept. */
function placeNow(): PlaybackPlace | null {
  if (screen?.kind !== 'playback' || shownPlayback === null) return null;
  const { projectId, resume } = screen.view.place();
  const { view: _view, video, ...kept } = resume;
  const paused: Resume = {
    ...kept,
    playing: false,
    ...(video === undefined ? {} : { video: { ...video, playing: false } }),
  };
  return { ...shownPlayback, projectId: projectId ?? shownPlayback.projectId, resume: paused };
}

/** Starts a practice, of a tutorial from where `tour` is, with what the page holds written first; resolves with why it did not. */
async function practise(tour?: TourState): Promise<string | null> {
  const unblock = blockInput('Starting the practice…');
  // Where an import's file goes in the project is known to this page alone.
  if ((await runningAtClose.read()).imports > 0) {
    unblock();
    return 'Wait until the import is done, then start again.';
  }
  if (!(await settleSaves())) {
    unblock();
    return 'The open project could not be saved, so the practice did not start.';
  }
  const place = placeNow();
  if (place === null) dispose();
  await Promise.all([flushProjects(), flushPrefs()]);
  if (tour !== undefined) keepTour(tour);
  const refused = await startPractice(place);
  if (refused !== null) {
    forgetTour();
    unblock();
    if (place === null) showLibrary();
  }
  return refused;
}

function openPlayback(place: PlaybackPlace): void {
  const { setId, filename, title, beatmapMd5, projectId, replay, resume } = place;
  const studio = resume?.studio === true;
  showPlayback(setId, filename, title, beatmapMd5, projectId, replay, studio, false, resume);
}

function showStart(): void {
  const tellBack = tutorials.cameBack();
  const place = takeReturnPlace() as PlaybackPlace | null;
  if (place === null) showLibrary();
  else openPlayback(place);
  tellBack();
}

/** Where a step of `tour` begins, without the id of its project: a new practice makes its own. */
function tourPlace(tour: Tour): Place | null {
  if (screen?.kind === 'library') return { screen: 'library', library: screen.view.place() };
  const now = placeNow();
  if (now === null || screen === null) return null;
  const playback = { ...now, projectId: undefined };
  const copy = tour.opens === 'studio' ? screen.view.copy() : null;
  if (copy === null) return { screen: 'playback', playback };
  const { view } = screen.view.place().resume;
  const resume: Resume = {
    ...now.resume!,
    ...(view === undefined ? {} : { view }),
    selected: copy.selected,
  };
  return {
    screen: 'playback',
    playback: { ...playback, resume },
    studio: studioCopy(copy.project, prefs.studio),
  };
}

async function tourAgain(state: TourState): Promise<void> {
  const goOn = screen?.kind === 'playback' ? screen.view.hold() : () => {};
  const refused = await practiceAnew(() => keepTour(state));
  if (refused === null) return;
  goOn();
  showToast(refused, 'error');
}

/** Opens the practice where `start` says, else where the tutorial begins; false when its project cannot be used. */
async function openStep(tour: Tour | undefined, start: StepStart | undefined): Promise<boolean> {
  const { layout, place } = start ?? { layout: null, place: null };
  if (layout !== null) rememberLayoutPreset(layout);
  if (place?.screen === 'playback') {
    const { playback, studio } = place;
    const projectId = studio === undefined ? undefined : await putBack(studio);
    if (projectId === null) return false;
    if (studio !== undefined) {
      rememberPrefs({ ...prefs, studio: parseStudioLayout(studio.panels) });
    }
    openPlayback({ ...playback, projectId });
    return true;
  }
  const sample = place === null && tour?.opens === 'studio' ? await sampleInStudio() : null;
  if (sample !== null) {
    openPlayback(sample);
    return true;
  }
  if (place !== null) libraryPosition = { ...initialState(prefs.library), ...place.library };
  showLibrary();
  return true;
}

async function showPractice(): Promise<void> {
  const bar = mountPracticeBar(settleSaves);
  let state = keptTour();
  const tour = TOURS.find(({ id }) => id === state?.tour);
  if (!(await openStep(tour, state?.starts.at(-1))) && state !== null) {
    state = { ...state, starts: [] };
    keepTour(state);
    await openStep(tour, undefined);
  }
  if (state === null || tour === undefined) return;
  new Guide(tour, state, new Coach(bar.element), {
    facts: () => screen?.view.facts() ?? null,
    place: () => tourPlace(tour),
    layout: () => selectedLayoutPreset(),
    again: (from) => void tourAgain(from),
    leave: () => void bar.leave(),
    showTutorials() {
      keepTour({ ...keptTour()!, showList: true });
      void bar.leave();
    },
  }).start();
}

/**
 * Reads the settings, then shows the library: the loading page (see `boot-screen.ts`) covers the
 * window until the library has drawn, so that nothing is seen in the defaults first.
 */
async function start(): Promise<void> {
  // The first thing asked of the main process waits for the library to open there.
  setBootStep(document, libraryStep(null));
  onEvent(window.ord, 'library.linkWait', ({ wait }) => setBootStep(document, libraryStep(wait)));
  const practising = await readPractising();
  const notices = await initPrefs();
  prefs = loadPrefs();
  applyMemoryLimit(prefs.performance);
  // The stylesheets select on the root's appearance attributes; they are set before anything shows.
  applyLook();
  // With the System mode the page follows the system's light or dark setting as it changes.
  watchSystemScheme(matchMedia(SYSTEM_LIGHT_QUERY), () => {
    if (prefs.appearance.mode === 'system') applyLook();
  });
  // The key handling and the shortcut lists follow the keys the user rebound.
  setShortcutOverrides(prefs.shortcuts);
  setTimelineKeymap(prefs.keymap);
  void layoutPresets.refresh();
  // The installed style packs are known before a project is opened: its layout is read against them.
  await refreshStylePacks().catch((error: unknown) => console.error(error));
  // So are the drafts of the style folders a project may have been drawn in: without them its
  // clips would be drawn in the default styles and saved so.
  await refreshDrafts().catch((error: unknown) => console.error(error));
  onEvent(window.ord, 'stylePacks.changed', () => {
    void refreshStylePacks().catch((error: unknown) => console.error(error));
  });
  // Saved layout presets that use packs are upgraded by the packs installed, now and when they change.
  onInstalledListChanged(() => void upgradeSavedLayoutPresets());
  void upgradeSavedLayoutPresets();
  installTooltips();
  setVolumeHost({ volume: () => prefs.volume, apply: applyVolume });
  mountVolumeOverlay();
  mountSaveIndicator();
  onEvent(window.ord, 'window.closeRequested', () => void answerCloseRequest(closeRequestDeps));
  listenToImports(window.ord);
  queueFailures.uncover = closeSettings;
  onEvent(window.ord, 'export.changed', (state) => queueFailures.changed(state));
  // Only now can the window be asked before it closes.
  void call('window.closeAnswer', { answer: 'ready' }).catch(() => {});
  if (practising) {
    await showPractice();
  } else {
    showStart();
  }
  for (const notice of notices) showToast(notice, 'error');
  // After everything else, so that the notice never delays the library.
  void announceUpdate();
}

logUncaughtErrors();
// Once the library has drawn, or the start has failed (the loading page must not stay for good).
void start().finally(() => {
  finishBootAfterFirstFrame(document, window);
  prepareBuiltinPresets(window);
});
