/**
 * The playback screen: a difficulty played by Auto, with a top bar (back to
 * the library, the title) above the picture and the player's control bar
 * below it.
 */

import { beatmapEndTime, resolveComboColours } from '@ord/core';
import type { AutoCursorStyle } from '@ord/core';
import { HitSoundPlayer } from '../audio/hitsound-player.ts';
import { createSampleSources } from '../audio/hitsounds.ts';
import { MusicPlayer, loadAudioBuffer } from '../audio/music-player.ts';
import { SampleBank } from '../audio/sample-bank.ts';
import { el } from '../dom.ts';
import { GameRenderer } from '../render/renderer.ts';
import type { HiddenParts } from '../render/types.ts';
import { icon } from '../ui/icons.ts';
import { setToastOffset, showToast } from '../ui/toast.ts';
import { clampToTimeline, playerKey, stepTarget } from './controls.ts';
import type { PlayerAction, TimelineRange } from './controls.ts';
import { PlayLoadError, loadPlayData } from './load.ts';
import type { PlayData, PlayTarget } from './load.ts';
import { PlayerPanel } from './player-panel.ts';
import { AutoSession } from './session.ts';
import { playStartTime } from './start-time.ts';
import { exposePlaybackHook } from './test-hook.ts';
import { breakSpans, objectDensity } from './timeline-data.ts';

/** The parts the "hide UI" toggle hides: everything of the HUD and the judgements stay. */
const HIDDEN_HUD: Readonly<HiddenParts> = Object.freeze({
  score: true,
  combo: true,
  health: true,
  skip: true,
  countdown: true,
  judgements: false,
  cursor: false,
});

/** Background dim of the playback, 0–1. */
const BACKGROUND_DIM = 0.7;
/** Bins of the timeline's density graph. */
const DENSITY_BINS = 160;

export interface PlaybackOptions {
  readonly target: PlayTarget;
  /** Shown in the top bar while loading. */
  readonly title: string;
  readonly autoCursorStyle: AutoCursorStyle;
  readonly showHit300: boolean;
  /** The audio graph of the page: the context and the node everything plays through. */
  readonly audio: AudioContext;
  readonly master: AudioNode;
  onExit(): void;
}

interface Loaded {
  readonly data: PlayData;
  renderer: GameRenderer;
  readonly bank: SampleBank;
  readonly session: AutoSession;
  readonly range: TimelineRange;
  readonly panel: PlayerPanel;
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
  /** A drag of the timeline: the time to move to on the next frame, and whether it was playing. */
  let pendingScrub: number | null = null;
  let resumeAfterScrub = false;
  let rebuilding = false;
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
  const top = el('div', { class: 'playback-top' }, [back, title]);
  const bottom = el('div', { class: 'playback-bottom' });
  const screen = el('div', { class: 'playback', attrs: { 'data-state': 'loading' } }, [
    top,
    el('div', { class: 'playback-view' }, [stage, status]),
    bottom,
  ]);
  root.replaceChildren(screen);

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
    loaded?.renderer.setHiddenParts(hudHidden ? HIDDEN_HUD : null);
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
  // The output frame is refitted whenever its area (the window minus the bars) changes size.
  const resizeObserver = new ResizeObserver(() => loaded?.renderer.resize());
  resizeObserver.observe(stage);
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

  async function createRenderer(data: PlayData): Promise<GameRenderer> {
    const renderer = await GameRenderer.create({
      container: stage,
      beatmap: data.beatmap,
      skin: data.skin,
      comboColours: resolveComboColours(data.parsed.colours.combo, data.skin.ini.colours.combo),
      sliderBorder: data.parsed.colours.sliderBorder,
      sliderTrackOverride: data.parsed.colours.sliderTrackOverride,
      backgroundUrl: data.backgroundUrl,
      options: {
        hidden: false,
        backgroundDim: BACKGROUND_DIM,
        hideHit300: !options.showHit300,
      },
    });
    renderer.setHiddenParts(hudHidden ? HIDDEN_HUD : null);
    return renderer;
  }

  /**
   * A lost WebGL context takes every GPU resource with it, and not all of
   * them come back with it. So the playback pauses when it goes, and when the
   * browser has it back a new renderer takes the place of the old one.
   */
  function watchContext(renderer: GameRenderer): void {
    const current = (): boolean => loaded?.renderer === renderer;
    renderer.canvas.addEventListener(
      'webglcontextlost',
      () => {
        if (current()) loaded?.session.pause();
      },
      listen,
    );
    renderer.canvas.addEventListener(
      'webglcontextrestored',
      () => {
        if (current()) void rebuildRenderer(renderer);
      },
      listen,
    );
  }

  async function rebuildRenderer(old: GameRenderer): Promise<void> {
    if (rebuilding || !loaded) return;
    rebuilding = true;
    try {
      const renderer = await createRenderer(loaded.data);
      if (disposed || loaded?.renderer !== old) {
        renderer.destroy();
        return;
      }
      loaded.renderer = renderer;
      loaded.session.setRenderer(renderer);
      old.destroy();
      watchContext(renderer);
    } catch (error) {
      if (!disposed) fail(error);
    } finally {
      rebuilding = false;
    }
  }

  async function load(): Promise<Loaded> {
    const data = await loadPlayData(options.target);
    const bank = new SampleBank(audio, { destination: master });
    const hitSounds = new HitSoundPlayer(bank, createSampleSources(data.manifest, data.skin));
    const rendererPromise = createRenderer(data);
    try {
      const [renderer, buffer, missingSamples] = await Promise.all([
        rendererPromise,
        data.audioUrl === null
          ? Promise.resolve(null)
          : loadAudioBuffer(audio, data.audioUrl).catch((error: unknown) => {
              console.error(error);
              throw new PlayLoadError('The audio file cannot be loaded or decoded.');
            }),
        hitSounds.preload(data.beatmap),
      ]);
      if (missingSamples.length > 0) {
        // Not worth refusing to play: those sounds stay silent.
        console.warn('Samples that could not be loaded:', missingSamples);
      }
      music.setBuffer(buffer);
      const startTime = playStartTime(data.beatmap, data.parsed.general.audioLeadIn);
      const range: TimelineRange = {
        start: startTime,
        end: Math.max(startTime + 1, beatmapEndTime(data.beatmap) + 1000),
      };
      const session = new AutoSession({
        beatmap: data.beatmap,
        introStart: startTime,
        autoCursor: { style: options.autoCursorStyle },
        renderer,
        music,
        hitSounds,
      });
      session.setPlaybackSpeed(speed);
      const panel = new PlayerPanel({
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
      return { data, renderer, bank, session, range, panel };
    } catch (error) {
      void rendererPromise.then(
        (renderer) => renderer.destroy(),
        () => {},
      );
      bank.dispose();
      throw error;
    }
  }

  function fail(error: unknown): void {
    console.error(error);
    setState('error');
    const message =
      error instanceof PlayLoadError || error instanceof Error
        ? error.message
        : 'The playback could not be started.';
    status.replaceChildren(
      el('div', { class: 'empty' }, [
        el('div', { class: 'empty__icon' }, [icon('circle-x')]),
        el('h4', { text: 'Cannot play this difficulty' }),
        el('p', { text: message }),
      ]),
    );
    status.hidden = false;
  }

  function release(target: Loaded): void {
    target.session.stop();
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
      title.replaceChildren(
        el('b', { text: `${general.artist} - ${general.title}` }),
        el('span', { text: ` [${general.version}] · Auto` }),
      );
      bottom.replaceChildren(result.panel.element);
      setToastOffset(bottom.offsetHeight + 16);
      status.hidden = true;
      setState('ready');
      exposePlaybackHook(() => result.session, result.range, data.beatmap, lifetime.signal);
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
    setToastOffset(0);
    if (loaded) release(loaded);
    loaded = null;
    music.dispose();
  }

  return dispose;
}
