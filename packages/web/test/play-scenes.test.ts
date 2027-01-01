/**
 * The play's scene data the studio's preview and thumbnail draw from: made once when asked for,
 * not asked for again after it could not be made until the playback session changes, and nothing
 * made after the cache is destroyed is kept.
 */
import { describe, expect, it, vi } from 'vitest';
import type { SceneData } from '@ord/core';
import type { PlayScenes } from '../src/studio/preview/play-scenes.ts';

vi.mock('../src/ipc.ts', () => ({ call: vi.fn() }));
vi.mock('../src/scenes/build-scene-data.ts', () => ({ buildSceneData: vi.fn() }));
vi.mock('../src/scenes/scene-sources.ts', () => ({ loadSceneOnline: vi.fn() }));

const { PlayScenesCache, loadPlayScenes } = await import('../src/studio/preview/play-scenes.ts');

/** A promise settled from outside. */
function deferred<T>(): { promise: Promise<T>; resolve(value: T): void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => (resolve = settle));
  return { promise, resolve };
}

const SCENES: PlayScenes = {
  data: { beatmap: { backgroundUrl: null } } as unknown as SceneData,
  dataFor: () => ({ beatmap: { backgroundUrl: null } }) as unknown as SceneData,
  avatarUrl: null,
  covers: async () => [],
};

function cache(
  load: (signal: AbortSignal) => Promise<PlayScenes | null>,
  source = () => 1,
  board: () => unknown = () => 'board',
) {
  const config = { load: vi.fn(load), source: vi.fn(source), board: vi.fn(board) };
  return { scenes: new PlayScenesCache(config), config };
}

describe('the play’s scene data cache', () => {
  it('makes the data once and gives it again to whoever asks', async () => {
    const { scenes, config } = cache(async () => SCENES);
    expect(await scenes.playScenes()).toBe(SCENES);
    expect(await scenes.playScenes()).toBe(SCENES);
    expect(config.load).toHaveBeenCalledTimes(1);
  });

  it('tries data that could not be made again only when told to', async () => {
    let made: PlayScenes | null = null;
    const { scenes, config } = cache(async () => made);
    expect(await scenes.playScenes()).toBeNull();
    made = SCENES;
    expect(await scenes.playScenes()).toBeNull();
    expect(config.load).toHaveBeenCalledTimes(1);
    scenes.retry();
    expect(await scenes.playScenes()).toBe(SCENES);
  });

  it('makes the data again when the leaderboard shown is another', async () => {
    let board = 'a';
    let made = 0;
    const { scenes, config } = cache(
      async () => ({ ...SCENES, avatarUrl: `made ${++made}` }),
      () => 1,
      () => board,
    );
    expect((await scenes.playScenes())?.avatarUrl).toBe('made 1');
    expect((await scenes.playScenes())?.avatarUrl).toBe('made 1');
    board = 'b';
    expect((await scenes.playScenes())?.avatarUrl).toBe('made 2');
    expect((await scenes.playScenes())?.avatarUrl).toBe('made 2');
    expect(config.load).toHaveBeenCalledTimes(2);
  });

  it('keeps the newer data when an older load of another board fails late', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let board = 'a';
    const old = deferred<PlayScenes | null>();
    const loads = [old.promise, Promise.resolve(SCENES)];
    const { scenes, config } = cache(
      () => loads.shift()!,
      () => 1,
      () => board,
    );
    const first = scenes.playScenes();
    board = 'b';
    expect(await scenes.playScenes()).toBe(SCENES);
    old.resolve(null);
    await first;
    expect(await scenes.playScenes()).toBe(SCENES);
    expect(config.load).toHaveBeenCalledTimes(2);
  });

  it('gives the data of an older load that succeeds after a newer one failed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let board = 'a';
    const old = deferred<PlayScenes | null>();
    const loads = [old.promise, Promise.resolve(null), Promise.resolve(SCENES)];
    const { scenes, config } = cache(
      () => loads.shift()!,
      () => 1,
      () => board,
    );
    const first = scenes.playScenes();
    board = 'b';
    expect(await scenes.playScenes()).toBeNull();
    old.resolve(SCENES);
    expect(await first).toBe(SCENES);
    expect(await scenes.playScenes()).toBe(SCENES);
    expect(config.load).toHaveBeenCalledTimes(3);
  });

  it('keeps the data made before when it cannot be made again for another board', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let board = 'a';
    const loads: (() => Promise<PlayScenes | null>)[] = [
      async () => SCENES,
      async () => null,
      async () => {
        throw new Error('no network');
      },
      async () => ({ ...SCENES, avatarUrl: 'made again' }),
    ];
    const { scenes, config } = cache(
      () => loads.shift()!(),
      () => 1,
      () => board,
    );
    expect(await scenes.playScenes()).toBe(SCENES);
    board = 'b';
    expect(await scenes.playScenes()).toBe(SCENES);
    // Asked again for the same board: the data kept, not asked for again nor lost for the session.
    expect(await scenes.playScenes()).toBe(SCENES);
    expect(config.load).toHaveBeenCalledTimes(2);
    board = 'c';
    expect(await scenes.playScenes()).toBe(SCENES);
    // The next change of the boards makes it again.
    board = 'd';
    expect((await scenes.playScenes())?.avatarUrl).toBe('made again');
    expect(config.load).toHaveBeenCalledTimes(4);
  });

  it('does not give the data of another session when a new session’s load fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let session = 1;
    let board = 'a';
    const loads = [Promise.resolve(SCENES), Promise.resolve(null)];
    const { scenes } = cache(
      () => loads.shift()!,
      () => session,
      () => board,
    );
    expect(await scenes.playScenes()).toBe(SCENES);
    session = 2;
    board = 'b';
    expect(await scenes.playScenes()).toBeNull();
  });

  it('ignores the answer of a load made from a session that has since changed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let session = 1;
    let board = 'a';
    const old = deferred<PlayScenes | null>();
    const loads = [old.promise, Promise.resolve(null), Promise.resolve(SCENES)];
    const { scenes, config } = cache(
      () => loads.shift()!,
      () => session,
      () => board,
    );
    const first = scenes.playScenes();
    session = 2;
    board = 'b';
    expect(await scenes.playScenes()).toBeNull();
    // The old session's load succeeds late: the new session still could not be made, and is not
    // tried again from it.
    old.resolve(SCENES);
    await first;
    expect(await scenes.playScenes()).toBeNull();
    expect(config.load).toHaveBeenCalledTimes(2);
  });

  it('makes its own data for a new session whose board is the same', async () => {
    let session = 1;
    let made = 0;
    const { scenes, config } = cache(
      async () => ({ ...SCENES, avatarUrl: `made ${++made}` }),
      () => session,
    );
    expect((await scenes.playScenes())?.avatarUrl).toBe('made 1');
    session = 2;
    expect((await scenes.playScenes())?.avatarUrl).toBe('made 2');
    expect(config.load).toHaveBeenCalledTimes(2);
  });

  it('does not ask for the data again until the session changes', async () => {
    let session = 1;
    const { scenes, config } = cache(
      async () => null,
      () => session,
    );
    expect(await scenes.playScenes()).toBeNull();
    expect(await scenes.playScenes()).toBeNull();
    expect(config.load).toHaveBeenCalledTimes(1);
    session = 2;
    expect(await scenes.playScenes()).toBeNull();
    expect(config.load).toHaveBeenCalledTimes(2);
  });

  it('asks again after the data could not be made, from a session that changed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let session = 1;
    let fail = true;
    const { scenes } = cache(
      async () => {
        if (fail) throw new Error('no network');
        return SCENES;
      },
      () => session,
    );
    expect(await scenes.playScenes()).toBeNull();
    fail = false;
    session = 2;
    expect(await scenes.playScenes()).toBe(SCENES);
  });

  it('keeps nothing made after it is destroyed', async () => {
    const loading = deferred<PlayScenes | null>();
    let signal: AbortSignal | null = null;
    const { scenes } = cache((given) => {
      signal = given;
      return loading.promise;
    });
    const asked = scenes.playScenes();
    scenes.destroy();
    expect(signal!.aborted).toBe(true);
    loading.resolve({ ...SCENES, avatarUrl: `ord://picture/${'a'.repeat(64)}` });
    expect(await asked).toBeNull();
  });
});

describe('the play’s scene data', () => {
  it('stops waiting for the widgets’ sources once aborted', async () => {
    const abort = new AbortController();
    const started = performance.now();
    const made = loadPlayScenes({
      setup: { data: null, rules: null, replay: null } as never,
      target: {} as never,
      signal: abort.signal,
      bestScores: true,
      session: () => null,
    });
    abort.abort();
    expect(await made).toBeNull();
    expect(performance.now() - started).toBeLessThan(5_000);
  });
});
