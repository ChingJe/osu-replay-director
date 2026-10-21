/**
 * The playback screen: a difficulty played by Auto or by a replay, with a
 * top bar (back to the library, the title, notes on the judgement; for Auto,
 * its cursor and options) above the picture and the player's control bar
 * below it. The natural cursor's options open in a panel beside them.
 */

import type { GameFrame, ReplayInfo } from '@ord/core';
import { MusicPlayer } from '../audio/music-player.ts';
import { el } from '../dom.ts';
import { IpcCallError } from '../library/ipc.ts';
import { describeError } from '../shell/messages.ts';
import { playerLabel, shownMods } from '../shell/replay-model.ts';
import { icon } from '../ui/icons.ts';
import { setToastSlot, showToast } from '../ui/toast.ts';
import { AutoGenerator } from './auto-generator.ts';
import { AutoOptions, autoChoiceOf } from './auto-options.ts';
import type { AutoCursorChoice } from './auto-options.ts';
import { contextRecovery } from './context-recovery.ts';
import { clampToTimeline, playerKey, stepTarget } from './controls.ts';
import type { PlayerAction } from './controls.ts';
import { PlayLoadError } from './load.ts';
import type { PlayTarget } from './load.ts';
import { PlayerPanel } from './player-panel.ts';
import { createPlaybackRenderer, setUpPlayback, showHud } from './playback-setup.ts';
import type { PlaybackSetup, RendererSettings } from './playback-setup.ts';
import { exposePlaybackHook } from './test-hook.ts';
import type { AutoGenerations } from './test-hook.ts';
import { breakSpans, objectDensity } from './timeline-data.ts';

/** Bins of the timeline's density graph. */
const DENSITY_BINS = 160;

/**
 * While paused, drawing stops this long (real ms) after the last thing that
 * could change the picture: by then the only animations that run in real
 * time while paused, the cursor's trail fading (at most 500 ms) and its
 * press animation, have settled.
 */
const IDLE_AFTER_MS = 1000;

export interface PlaybackOptions {
  readonly target: PlayTarget;
  /** The replay to play; null plays Auto. */
  readonly replay: ReplayInfo | null;
  /** Shown in the top bar while loading. */
  readonly title: string;
  /** Auto's cursor, when Auto plays. */
  readonly auto: AutoCursorChoice;
  readonly showHit300: boolean;
  /** The audio graph of the page: the context and the node everything plays through. */
  readonly audio: AudioContext;
  readonly master: AudioNode;
  /** Auto's cursor was changed in the player (to remember it). */
  onAutoChoice(choice: AutoCursorChoice): void;
  onExit(): void;
}

/**
 * A loaded playback; its renderer is replaced when the WebGL context is
 * restored, its session when Auto is generated again.
 */
interface Loaded extends Omit<PlaybackSetup, 'renderer' | 'session'> {
  renderer: PlaybackSetup['renderer'];
  session: PlaybackSetup['session'];
  readonly panel: PlayerPanel;
  /** Auto's cursor and options; null for a replay. */
  readonly auto: { readonly options: AutoOptions; readonly generator: AutoGenerator } | null;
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

/** Mounts the playback screen into `root`; returns the function that takes it down again. */
export function mountPlayback(root: HTMLElement, options: PlaybackOptions): () => void {
  const { audio, master } = options;
  const lifetime = new AbortController();
  const listen = { signal: lifetime.signal };
  let disposed = false;
  let loaded: Loaded | null = null;
  let animationFrame = 0;
  let hudHidden = false;
  let speed = 1;
  /** How often Auto was generated again, and its latest frames (for the tests). */
  const autoGenerations: AutoGenerations = { count: 0, frames: [] };
  /** A drag of the timeline: the time to move to on the next frame, and whether it was playing. */
  let pendingScrub: number | null = null;
  let resumeAfterScrub = false;
  /**
   * Real time of the last input, resize, new renderer or stop of the clock:
   * see `IDLE_AFTER_MS`.
   */
  let lastActivity = performance.now();
  let wasPlaying = false;
  const wake = (): void => {
    lastActivity = performance.now();
  };
  // Created at once: its clock estimate improves with every read, so it has
  // settled by the time the playback starts.
  const music = new MusicPlayer(audio, { destination: master });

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
  const top = el('div', { class: 'playback-top' }, [back, title, toastSlot]);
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

  function setState(state: 'loading' | 'ready' | 'error'): void {
    screen.dataset.state = state;
  }

  // ---- Commands ------------------------------------------------------------

  function playing(): boolean {
    return loaded?.session.playing ?? false;
  }

  function playPause(): void {
    if (!loaded) return;
    const { session, range } = loaded;
    if (playing()) {
      session.pause();
      return;
    }
    // At the end, play starts over.
    if (session.time >= range.end - 1) {
      session.start(range.start);
      return;
    }
    if (session.status === 'idle') session.begin();
    else session.resume();
  }

  function step(action: Extract<PlayerAction, { type: 'jump' | 'frame' }>): void {
    if (!loaded) return;
    if (action.type === 'frame' && playing()) {
      showToast('Pause first to step frames.');
      return;
    }
    const { session, range } = loaded;
    session.moveTo(stepTarget(session.time, action, range));
  }

  function setSpeed(next: number): void {
    speed = next;
    loaded?.session.setPlaybackSpeed(next);
    loaded?.panel.setSpeed(next);
  }

  function toggleHud(): void {
    hudHidden = !hudHidden;
    if (loaded) showHud(loaded.renderer, !hudHidden);
    loaded?.panel.setHudHidden(hudHidden);
  }

  function run(action: PlayerAction): void {
    switch (action.type) {
      case 'playPause':
        playPause();
        return;
      case 'jump':
      case 'frame':
        step(action);
        return;
      case 'speed':
        setSpeed(action.speed);
        showToast(`Speed ${action.speed}×`);
        return;
      case 'toggleHud':
        toggleHud();
        return;
      case 'back':
        exit();
        return;
    }
  }

  window.addEventListener(
    'keydown',
    (event) => {
      if (event.repeat && event.code === 'Space') return;
      // An open listbox handles its own keys.
      if ((event.target as Element | null)?.closest?.('.menu')) return;
      const action = playerKey(event);
      if (action === null) return;
      event.preventDefault();
      run(action);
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
    loaded?.renderer.resize();
  });
  resizeObserver.observe(stage);
  // A hidden window gets no animation frames, which would leave the loops
  // sounding and nothing drawn: the playback pauses instead.
  document.addEventListener(
    'visibilitychange',
    () => {
      wake();
      if (document.visibilityState === 'hidden' && playing()) loaded?.session.pause();
    },
    listen,
  );
  // A file dropped here is not an import; without this the page would open it.
  for (const type of ['dragover', 'drop'] as const) {
    window.addEventListener(type, (event) => event.preventDefault(), listen);
  }

  // ---- Frames ----------------------------------------------------------------

  function frame(): void {
    animationFrame = requestAnimationFrame(frame);
    if (!loaded) {
      music.currentTime();
      return;
    }
    const { session, range, panel } = loaded;
    const nowPlaying = playing();
    if (wasPlaying && !nowPlaying) wake();
    wasPlaying = nowPlaying;
    // Paused and settled: the picture would be the same, so nothing is drawn.
    if (!nowPlaying && pendingScrub === null && performance.now() - lastActivity > IDLE_AFTER_MS) {
      music.currentTime();
      return;
    }
    if (pendingScrub !== null) {
      session.prepare(pendingScrub);
      pendingScrub = null;
    }
    session.update();
    // The end of the timeline: everything is judged and has faded out.
    if (playing() && session.time >= range.end) session.pause();
    panel.update(clampToTimeline(session.time, range), playing());
  }

  // ---- Loading -----------------------------------------------------------------

  const rendererSettings: RendererSettings = {
    stage,
    showHit300: options.showHit300,
    hudHidden: () => hudHidden,
  };

  const watchContext = contextRecovery({
    signal: lifetime.signal,
    current: () => loaded?.renderer ?? null,
    onLost: () => loaded?.session.pause(),
    create: () =>
      loaded
        ? createPlaybackRenderer(loaded.data, loaded.rules, rendererSettings)
        : Promise.reject(new Error('No playback is loaded.')),
    install(renderer) {
      if (!loaded) return;
      wake();
      loaded.renderer = renderer;
      loaded.session.setRenderer(renderer);
    },
    onError: fail,
  });

  function createPanel(setup: PlaybackSetup): PlayerPanel {
    const { data, range } = setup;
    return new PlayerPanel({
      range,
      density: objectDensity(data.beatmap, range, DENSITY_BINS),
      breaks: breakSpans(data.beatmap, range),
      speed,
      hudHidden,
      handlers: {
        playPause,
        step,
        scrubStart() {
          resumeAfterScrub = playing();
          if (resumeAfterScrub) loaded?.session.pause();
        },
        scrub(time) {
          pendingScrub = time;
        },
        scrubEnd() {
          if (!loaded) return;
          if (pendingScrub !== null) {
            loaded.session.prepare(pendingScrub);
            pendingScrub = null;
          }
          if (resumeAfterScrub) loaded.session.begin();
          resumeAfterScrub = false;
        },
        setSpeed,
        toggleHud,
      },
    });
  }

  async function load(): Promise<Loaded> {
    const setup = await setUpPlayback({
      target: options.target,
      replay: options.replay,
      auto: autoChoiceOf(options.auto),
      speed,
      renderer: rendererSettings,
      audio,
      master,
      music,
    });
    return {
      ...setup,
      panel: createPanel(setup),
      auto: options.replay ? null : autoOptions(setup),
    };
  }

  /** Auto's cursor menu and options, regenerating the play on every change. */
  function autoOptions(setup: PlaybackSetup): NonNullable<Loaded['auto']> {
    const generator = new AutoGenerator(setup.data.beatmap, setup.data.parsed, setup.rules.mods);
    const auto = new AutoOptions({
      choice: options.auto,
      generator,
      onChoice: options.onAutoChoice,
      onFrames: playAutoFrames,
      onPanel() {
        // The picture's area changes; the resize observer refits it.
        wake();
      },
    });
    return { options: auto, generator };
  }

  /**
   * Plays Auto's new `frames` from where the playback is, as it was (running
   * or not): a fresh session of the same playback.
   */
  function playAutoFrames(frames: GameFrame[]): void {
    if (!loaded) return;
    const old = loaded.session;
    const time = old.time;
    const wasPlaying = old.playing;
    old.stop();
    const session = loaded.autoSession(frames);
    session.setRenderer(loaded.renderer);
    session.setPlaybackSpeed(speed);
    loaded.session = session;
    session.prepare(clampToTimeline(time, loaded.range));
    if (wasPlaying) session.begin();
    autoGenerations.count++;
    autoGenerations.frames = frames;
    wake();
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

  function release(target: Loaded): void {
    target.session.stop();
    target.auto?.options.dispose();
    target.auto?.generator.dispose();
    target.panel.destroy();
    target.bank.dispose();
    target.renderer.destroy();
  }

  load().then(
    (result) => {
      if (disposed) {
        release(result);
        return;
      }
      loaded = result;
      watchContext(result.renderer);
      const { data } = result;
      const general = data.parsed.metadata;
      const player = options.replay
        ? `${playerLabel(options.replay)} · ${shownMods(options.replay.mods).join('')}`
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
      if (result.auto) {
        top.append(...result.auto.options.controls);
        screen.append(result.auto.options.host);
      }
      status.hidden = true;
      setState('ready');
      if (result.audioMissing) {
        showToast('The audio file of this beatmap is missing; it plays without music.', 'warning');
      }
      exposePlaybackHook(
        () => loaded?.session ?? result.session,
        result.auto ? autoGenerations : null,
        result.range,
        data.beatmap,
        lifetime.signal,
      );
      result.session.start(result.range.start);
    },
    (error: unknown) => {
      if (!disposed) fail(error);
    },
  );
  animationFrame = requestAnimationFrame(frame);

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(animationFrame);
    lifetime.abort();
    resizeObserver.disconnect();
    setToastSlot(null);
    if (loaded) release(loaded);
    loaded = null;
    music.dispose();
  }

  return dispose;
}
