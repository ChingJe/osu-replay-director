/**
 * The studio's scene monitor: a view that finishes after a newer look of its scene is dropped
 * (the newer one stays on the picture), a look that could not be made is made again when asked
 * for again, the play's data that could not be made is not asked for again until the playback
 * session changes, and nothing made after the monitor is destroyed is kept (the avatar's URL is
 * revoked).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLASSIC_THEME } from '@ord/core';
import type { SceneData, SceneLook, SceneTemplate } from '@ord/core';
import type { GameRenderer } from '../src/render/renderer.ts';
import type { SceneView } from '../src/scenes/scene-view.ts';
import type { HudState } from '../src/render/types.ts';
import type { PlayScenes, SceneInstant } from '../src/studio/scene-monitor.ts';

const createSceneView = vi.fn<(look: SceneLook) => Promise<SceneView>>();

vi.mock('../src/scenes/scene-view.ts', () => ({
  createSceneView: (look: SceneLook) => createSceneView(look),
}));
vi.mock('../src/ipc.ts', () => ({ call: vi.fn() }));
vi.mock('../src/scenes/build-scene-data.ts', () => ({ buildSceneData: vi.fn() }));
vi.mock('../src/scenes/scene-sources.ts', () => ({ loadSceneOnline: vi.fn() }));

const { SceneMonitor, loadPlayScenes } = await import('../src/studio/scene-monitor.ts');

/** A promise settled from outside. */
function deferred<T>(): { promise: Promise<T>; resolve(value: T): void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => (resolve = settle));
  return { promise, resolve };
}

/** Lets the promises settled so far run their callbacks. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function look(styleId: string): SceneLook {
  return { styleId, options: {}, template: { styleId } as unknown as SceneTemplate };
}

function view(name: string): SceneView & { name: string } {
  return { name, update: vi.fn(), destroy: vi.fn() } as unknown as SceneView & { name: string };
}

const SCENES: PlayScenes = {
  data: { beatmap: { backgroundUrl: null } } as unknown as SceneData,
  avatarUrl: null,
  hud: { score: 1234 } as HudState,
  hudTime: 90_000,
};

/**
 * `sceneTime` ms into a scene of `duration`, its clip's time 100 ms later (as a failure card's),
 * its card three quarters in.
 */
function at(sceneTime: number, duration: number): SceneInstant {
  return { sceneTime, duration, clipTime: sceneTime + 100, alpha: 0.75 };
}

function monitor(load: (signal: AbortSignal) => Promise<PlayScenes | null>, source = () => 1) {
  const renderer = { setCover: vi.fn() };
  const config = {
    load: vi.fn(load),
    source: vi.fn(source),
    renderer: () => renderer as unknown as GameRenderer,
    redraw: vi.fn(),
  };
  return { scenes: new SceneMonitor(config), renderer, config };
}

beforeEach(() => createSceneView.mockReset());
afterEach(() => vi.restoreAllMocks());

describe('the scene monitor', () => {
  it('keeps the newer look on the picture when an older one finishes after it', async () => {
    const older = deferred<SceneView>();
    const newer = deferred<SceneView>();
    createSceneView.mockImplementation((made) =>
      made.styleId === 'older' ? older.promise : newer.promise,
    );
    const { scenes, renderer } = monitor(async () => SCENES);
    expect(scenes.show('results', look('older'), CLASSIC_THEME, at(0, 1000))).toBe(false);
    await settle();
    expect(scenes.show('results', look('newer'), CLASSIC_THEME, at(0, 1000))).toBe(false);
    await settle();
    const newerView = view('newer');
    const olderView = view('older');
    newer.resolve(newerView);
    await settle();
    expect(renderer.setCover.mock.lastCall?.[0]).toBe(newerView);
    older.resolve(olderView);
    await settle();
    expect(olderView.destroy).toHaveBeenCalled();
    expect(newerView.destroy).not.toHaveBeenCalled();
    expect(renderer.setCover.mock.lastCall?.[0]).toBe(newerView);
    // The newer one is ready: shown again at once, with the layout's elements of the scene at
    // the play's result and the time in the scene's clip.
    expect(scenes.show('results', look('newer'), CLASSIC_THEME, at(500, 1000))).toBe(true);
    expect(renderer.setCover).toHaveBeenLastCalledWith(newerView, {
      scene: 'results',
      state: SCENES.hud,
      time: 90_000,
      clipTime: 600,
      alpha: 0.75,
    });
    // The older one, asked for again, is made again.
    createSceneView.mockResolvedValue(view('older again'));
    scenes.show('results', look('older'), CLASSIC_THEME, at(0, 1000));
    await settle();
    expect(createSceneView).toHaveBeenCalledTimes(3);
  });

  it('makes a look again when it could not be made', async () => {
    const shown = view('shown');
    createSceneView.mockRejectedValueOnce(new Error('no font')).mockResolvedValueOnce(shown);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { scenes, renderer } = monitor(async () => SCENES);
    scenes.show('playerCard', look('a'), CLASSIC_THEME, at(0, 1000));
    await settle();
    expect(renderer.setCover).not.toHaveBeenCalled();
    scenes.show('playerCard', look('a'), CLASSIC_THEME, at(0, 1000));
    await settle();
    expect(createSceneView).toHaveBeenCalledTimes(2);
    expect(renderer.setCover.mock.lastCall?.[0]).toBe(shown);
  });

  it('does not ask for the play’s data again until the session changes', async () => {
    let session = 1;
    const { scenes, config } = monitor(
      async () => null,
      () => session,
    );
    scenes.show('results', look('a'), CLASSIC_THEME, at(0, 1000));
    await settle();
    scenes.show('results', look('b'), CLASSIC_THEME, at(0, 1000));
    await settle();
    expect(config.load).toHaveBeenCalledTimes(1);
    session = 2;
    scenes.show('results', look('c'), CLASSIC_THEME, at(0, 1000));
    await settle();
    expect(config.load).toHaveBeenCalledTimes(2);
    expect(createSceneView).not.toHaveBeenCalled();
  });

  it('keeps nothing made after it is destroyed, revoking the avatar', async () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const loading = deferred<PlayScenes | null>();
    let signal: AbortSignal | null = null;
    const { scenes, renderer } = monitor((given) => {
      signal = given;
      return loading.promise;
    });
    scenes.show('playerCard', look('a'), CLASSIC_THEME, at(0, 1000));
    scenes.destroy();
    expect(signal!.aborted).toBe(true);
    loading.resolve({ ...SCENES, avatarUrl: 'blob:avatar' });
    await settle();
    expect(revoke).toHaveBeenCalledWith('blob:avatar');
    expect(createSceneView).not.toHaveBeenCalled();
    expect(renderer.setCover).not.toHaveBeenCalled();
  });
});

describe('the play’s scene data', () => {
  it('stops waiting for the widgets’ sources once aborted', async () => {
    const abort = new AbortController();
    const started = performance.now();
    const made = loadPlayScenes({
      setup: { data: null, rules: null, replay: null } as never,
      target: {} as never,
      extent: {} as never,
      signal: abort.signal,
      session: () => null,
    });
    abort.abort();
    expect(await made).toBeNull();
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
