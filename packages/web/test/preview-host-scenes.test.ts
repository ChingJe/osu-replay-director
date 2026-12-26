/**
 * The preview host asks for the scene data of a play soon after the project is shown, when its
 * clips have a card, and not before a frame shows one: the data and the views made from it are
 * then there when the playhead gets to a card. The picture, the sound and the project are fakes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_STYLES } from '@ord/core';
import type { PreviewHostConfig } from '../src/studio/preview/preview-host.ts';

/** The picture the host draws with: it counts what it is asked to draw, and says whether a card waits for data. */
const screen = vi.hoisted(() => ({
  made: 0,
  score: 100,
  draws: 0,
  waiting: false,
  synced: [] as unknown[],
}));
// The display is not measured here: its animation frames do not come on the tests' clock.
vi.mock('../src/studio/preview/display-rate.ts', async (original) => ({
  ...(await original<typeof import('../src/studio/preview/display-rate.ts')>()),
  currentDisplayRate: () => 60,
}));
vi.mock('../src/studio/preview/preview-screen.ts', () => ({
  PreviewScreen: {
    create: async () => ({
      dispose: () => {},
      canvas: document.createElement('canvas'),
      sync: (_project: unknown, scenes: unknown) => screen.synced.push(scenes),
      draw: async () => {
        screen.draws++;
        return undefined;
      },
      get waiting() {
        return screen.waiting;
      },
      lost: false,
      sessions: 0,
    }),
  },
}));
vi.mock('../src/studio/preview/preview-audio.ts', () => ({
  PreviewAudio: {
    create: async () => {
      throw new Error('no audio output');
    },
  },
}));
vi.mock('../src/playback/result-hud.ts', () => ({
  resultHud: () => ({ score: screen.score, judgements: [1, 2] }),
}));
vi.mock('../src/prefs/gameplay-look.ts', () => ({ gameplayLook: () => ({}) }));

const { PreviewHost } = await import('../src/studio/preview/preview-host.ts');
const { needsSceneData } = await import('../src/studio/preview/scene-need.ts');
const { UndrawnLog } = await import('../src/render/pack/undrawn.ts');

/** A time line with the clips of the given kinds, or the clips given, on its main track. */
function timelineOf(...kinds: (string | object)[]): unknown {
  return { video: [{ clips: kinds.map((kind) => (typeof kind === 'string' ? { kind } : kind)) }] };
}

const PLAYER_INFO = {
  kind: 'element',
  type: 'playerInfo',
  styleId: BUILTIN_STYLES.defaultOf('playerInfo')!.id,
  options: {},
};

/** A feed that lets a test say the boards changed: `change()` calls the listener the host gave. */
function boardFeed() {
  let listener: (() => void) | null = null;
  return {
    onBoardsChange: (next: () => void) => {
      listener = next;
      return () => {
        listener = null;
      };
    },
    /** Whether the host listens to the feed. */
    get listened(): boolean {
      return listener !== null;
    },
    change: () => listener?.(),
  };
}

async function started(
  kinds: (string | object)[],
  answer: unknown = null,
  feed: ReturnType<typeof boardFeed> | null = null,
  ask: () => Promise<unknown> = async () => answer,
  undrawn = new UndrawnLog(),
) {
  screen.draws = 0;
  screen.made = 0;
  screen.score = 100;
  screen.waiting = false;
  screen.synced.length = 0;
  const scenes = vi.fn(ask);
  const config = {
    stage: {
      append: () => {},
      toggleAttribute: () => {},
      removeAttribute: () => {},
      getBoundingClientRect: () => ({ width: 0, height: 0 }),
    },
    state: {
      timeline: { video: [], audio: [], groups: [], clockRate: 1 },
      project: { gameplay: {} },
    },
    facts: { play: { end: 0 } },
    playback: () => ({
      parts: { data: { storyboard: null } },
      session: { widgetFeed: feed, widgetSources: {} },
      songUrl: null,
    }),
    prefs: () => ({
      export: { video: { width: 1280, height: 720, fps: 60, motionBlur: { enabled: false } } },
      performance: { previewRate: 60 },
    }),
    listenGain: () => 1,
    solo: () => new Set(),
    loop: () => null,
    loudness: { set: () => {} },
    scenes,
    sceneDataMade: () => screen.made++,
    undrawn,
    toast: () => {},
    changed: () => {},
  } as unknown as PreviewHostConfig;
  const host = new PreviewHost(config);
  vi.spyOn(host as unknown as { projectOf(): unknown }, 'projectOf').mockReturnValue({
    timeline: timelineOf(...kinds),
  });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  host.setVisible(true);
  await vi.waitFor(() => expect(host.ready).toBe(true));
  return { host, scenes };
}

beforeEach(() => {
  vi.stubGlobal('document', {
    createElement: () => ({ setAttribute: () => {}, append: () => {}, remove: () => {} }),
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the clips that need the scene data', () => {
  it('are a card on any track, and no other', () => {
    const need = (...kinds: string[]) => needsSceneData(timelineOf(...kinds) as never);
    expect(need('gameplay', 'scene')).toBe(true);
    expect(need('fail')).toBe(false);
    expect(need('gameplay', 'element')).toBe(false);
    expect(need()).toBe(false);
    expect(
      needsSceneData({ video: [{ clips: [] }, { clips: [{ kind: 'scene' }] }] } as never),
    ).toBe(true);
  });
});

describe('the scene data of the preview', () => {
  it('is asked for soon after the project is shown when its clips have a card, before a frame shows one', async () => {
    const { host, scenes } = await started(['gameplay', 'scene']);
    vi.useFakeTimers();
    host.tick();
    expect(scenes).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5000);
    expect(scenes).toHaveBeenCalledTimes(1);
  });

  it('is asked for by a project with no card only when a panel wants it, and once', async () => {
    const made = { data: { beatmap: { backgroundUrl: null } }, avatarUrl: null };
    const { host, scenes } = await started(['gameplay', PLAYER_INFO], made);
    vi.useFakeTimers();
    host.tick();
    await vi.advanceTimersByTimeAsync(5000);
    expect(scenes).not.toHaveBeenCalled();
    host.wantScenes();
    host.wantScenes();
    await vi.advanceTimersByTimeAsync(0);
    host.wantScenes();
    expect(scenes).toHaveBeenCalledTimes(1);
  });

  it('says it is on its way while a panel’s ask runs, and is not asked for again once it failed', async () => {
    let answer: (made: unknown) => void = () => {};
    const ask = () => new Promise<unknown>((resolve) => (answer = resolve));
    const { host, scenes } = await started(['gameplay', PLAYER_INFO], null, null, ask);
    expect(host.scenesLoad).toBeNull();
    host.wantScenes();
    expect(host.scenesLoad).toBe('loading');
    answer(null);
    await vi.waitFor(() => expect(host.scenesLoad).toBe('failed'));
    host.wantScenes();
    expect(scenes).toHaveBeenCalledTimes(1);
    expect(host.scenesLoad).toBe('failed');
  });

  it('fails when the ask throws', async () => {
    const { host } = await started(['gameplay', PLAYER_INFO], null, null, async () => {
      throw new Error('offline');
    });
    host.wantScenes();
    await vi.waitFor(() => expect(host.scenesLoad).toBe('failed'));
  });

  it('is on its way no more once it came', async () => {
    const made = { data: { beatmap: { backgroundUrl: null } }, avatarUrl: null };
    const { host } = await started(['gameplay', PLAYER_INFO], made);
    host.wantScenes();
    expect(host.scenesLoad).toBe('loading');
    await vi.waitFor(() => expect(host.sceneData()).not.toBeNull());
    expect(host.scenesLoad).toBeNull();
  });

  it('is asked for by a panel again once the preview is made again after it failed', async () => {
    const made = { data: { beatmap: { backgroundUrl: null } }, avatarUrl: null };
    const answers = [null, made];
    const ask = async () => answers.shift();
    const before = await started(['gameplay', PLAYER_INFO], null, null, ask);
    before.host.wantScenes();
    await vi.waitFor(() => expect(before.host.scenesLoad).toBe('failed'));
    before.host.dispose();
    const { host, scenes } = await started(['gameplay', PLAYER_INFO], null, null, ask);
    host.wantScenes();
    expect(scenes).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(host.sceneData()).not.toBeNull());
    expect(host.scenesLoad).toBeNull();
  });

  it('is not prepared while a panel’s ask runs in a project with no card', async () => {
    let answer: (made: unknown) => void = () => {};
    const ask = () => new Promise<unknown>((resolve) => (answer = resolve));
    const { host } = await started(['gameplay', PLAYER_INFO], null, null, ask);
    host.tick();
    expect(host.scenesPrepared).toBe(true);
    host.wantScenes();
    expect(host.scenesPrepared).toBe(false);
    answer({ data: { beatmap: { backgroundUrl: null } }, avatarUrl: null });
    await vi.waitFor(() => expect(host.sceneData()).not.toBeNull());
    expect(host.scenesPrepared).toBe(false);
    host.tick();
    expect(host.scenesPrepared).toBe(true);
  });

  it('is not asked for by a panel while the preview is not shown, and is once it is', async () => {
    const { host, scenes } = await started(['gameplay', PLAYER_INFO]);
    host.setVisible(false);
    host.wantScenes();
    expect(scenes).not.toHaveBeenCalled();
    // The studio draws its panels before it shows the preview.
    host.setVisible(true);
    expect(scenes).toHaveBeenCalledTimes(1);
    expect(host.scenesLoad).toBe('loading');
  });

  it('is not asked for by a panel before there is a play: it could only fail', async () => {
    const { host, scenes } = await started(['gameplay', PLAYER_INFO]);
    (host as unknown as { config: PreviewHostConfig }).config.playback = () => null;
    host.setVisible(false);
    host.wantScenes();
    host.setVisible(true);
    expect(scenes).not.toHaveBeenCalled();
    expect(host.scenesLoad).toBeNull();
  });

  it('is not asked for by a project with no card, which asks the website for nothing', async () => {
    const { host, scenes } = await started(['gameplay', 'fail']);
    vi.useFakeTimers();
    host.tick();
    await vi.advanceTimersByTimeAsync(5000);
    expect(scenes).not.toHaveBeenCalled();
  });

  it('is not asked for while the preview is not shown, which the player or an export may be running behind, and is when it is shown again', async () => {
    const { host, scenes } = await started(['gameplay', 'scene']);
    vi.useFakeTimers();
    host.tick();
    // The studio is left before the data was asked for.
    host.setVisible(false);
    await vi.advanceTimersByTimeAsync(5000);
    expect(scenes).not.toHaveBeenCalled();
    host.setVisible(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(scenes).toHaveBeenCalledTimes(1);
  });

  it('is not asked for once the host is gone', async () => {
    const { host, scenes } = await started(['gameplay', 'scene']);
    vi.useFakeTimers();
    host.tick();
    host.dispose();
    await vi.advanceTimersByTimeAsync(5000);
    expect(scenes).not.toHaveBeenCalled();
  });

  it('are taken by the renderer without drawing the frame again, unless the frame waited for them', async () => {
    const made = { data: { beatmap: { backgroundUrl: null } }, avatarUrl: null };
    const { host, scenes } = await started(['gameplay', 'scene'], made);
    vi.useFakeTimers();
    // The quick picture of the frame, then the exact one once it has stood still.
    host.tick();
    await vi.advanceTimersByTimeAsync(300);
    host.tick();
    await vi.advanceTimersByTimeAsync(50);
    const drawn = screen.draws;
    // The data comes, 1.5 s after the project is shown, and the renderer takes it at the next tick.
    await vi.advanceTimersByTimeAsync(5000);
    expect(scenes).toHaveBeenCalledTimes(1);
    host.tick();
    await vi.advanceTimersByTimeAsync(50);
    host.tick();
    await vi.advanceTimersByTimeAsync(50);
    // The renderer was given the data, and the frame (which shows no card) was not drawn again.
    expect(screen.synced.at(-1)).toMatchObject({ data: made.data });
    expect(screen.draws).toBe(drawn);
  });

  it('are drawn again at once when the frame on show waited for them', async () => {
    const made = { data: { beatmap: { backgroundUrl: null } }, avatarUrl: null };
    const { host } = await started(['gameplay', 'scene'], made);
    vi.useFakeTimers();
    host.tick();
    await vi.advanceTimersByTimeAsync(300);
    host.tick();
    await vi.advanceTimersByTimeAsync(50);
    // The frame on show has a card, which waits for the data.
    screen.waiting = true;
    const before = screen.draws;
    await vi.advanceTimersByTimeAsync(5000);
    host.tick();
    await vi.advanceTimersByTimeAsync(50);
    host.tick();
    await vi.advanceTimersByTimeAsync(50);
    expect(screen.draws).toBeGreaterThan(before);
  });
});

describe('the picture of the preview', () => {
  it('is not exact after an edit until the next frame has followed it, then is exact again', async () => {
    const { host } = await started(['gameplay']);
    vi.useFakeTimers();
    host.tick();
    await vi.advanceTimersByTimeAsync(300);
    host.tick();
    await vi.advanceTimersByTimeAsync(300);
    host.tick();
    await vi.advanceTimersByTimeAsync(50);
    expect(host.exact).toBe(true);
    // The project is edited: the frame that follows draws it again, and until then the picture on
    // show is the old one, which a reader must not be told is the video's.
    host.changed();
    expect(host.exact).toBe(false);
    host.tick();
    expect(host.exact).toBe(false);
    await vi.advanceTimersByTimeAsync(300);
    host.tick();
    await vi.advanceTimersByTimeAsync(300);
    host.tick();
    await vi.advanceTimersByTimeAsync(50);
    expect(host.exact).toBe(true);
  });
});

describe('the picture of the preview when the boards change', () => {
  /** Settles the preview on its frame, exact, with nothing left to draw. */
  async function settle(host: { tick(): void; exact: boolean }): Promise<void> {
    for (let turn = 0; turn < 4; turn++) {
      host.tick();
      await vi.advanceTimersByTimeAsync(300);
    }
    expect(host.exact).toBe(true);
  }

  it('is drawn again while paused, whatever the rows are made of', async () => {
    const feed = boardFeed();
    const { host } = await started(['gameplay', 'element'], null, feed);
    vi.useFakeTimers();
    await settle(host);
    expect(feed.listened).toBe(true);
    const drawn = screen.draws;
    // Rows that have no picture to wait for come in: the frame on show is not the video's.
    feed.change();
    expect(host.exact).toBe(false);
    await settle(host);
    expect(screen.draws).toBeGreaterThan(drawn);
  });

  it('is drawn again for the line of a clip not drawn when the scene data comes', async () => {
    const made = { data: { beatmap: { backgroundUrl: null } }, avatarUrl: null };
    const undrawn = new UndrawnLog();
    const { host } = await started(['gameplay', 'element'], made, null, undefined, undrawn);
    vi.useFakeTimers();
    await settle(host);
    const drawn = screen.draws;
    undrawn.note('a', 100, { styleId: 'example:combo.heavy', reason: 'it draws too much' });
    host.wantScenes();
    await settle(host);
    expect(screen.draws).toBeGreaterThan(drawn);
  });

  it('forgets what it could not draw once the boards changed', async () => {
    const feed = boardFeed();
    const undrawn = new UndrawnLog();
    const clip = { id: 'a' } as never;
    await started(['gameplay', 'element'], null, feed, async () => null, undrawn);
    undrawn.note('a', 100, { styleId: 'example:combo.heavy', reason: 'it draws too much' });
    feed.change();
    undrawn.settle();
    expect(undrawn.of(clip)).toBeUndefined();
  });

  it('is left alone once the host is gone', async () => {
    const feed = boardFeed();
    const { host } = await started(['gameplay', 'element'], null, feed);
    host.dispose();
    expect(feed.listened).toBe(false);
  });
});

describe('the scene data of the preview when the boards change', () => {
  /** Scene data whose default board puts the play at `rank`. */
  const answerOf = (rank: number) => ({
    data: { rank, beatmap: { backgroundUrl: null } },
    dataFor: () => ({ rank }),
    avatarUrl: null,
    covers: async () => [],
  });

  it('is asked for again once it has come, and the renderer takes what it says now', async () => {
    const feed = boardFeed();
    const answers = [answerOf(3), answerOf(2)];
    const { host, scenes } = await started(['gameplay', 'scene'], null, feed, async () =>
      answers.shift(),
    );
    vi.useFakeTimers();
    host.tick();
    await vi.advanceTimersByTimeAsync(5000);
    host.tick();
    expect(scenes).toHaveBeenCalledTimes(1);
    expect(screen.synced.at(-1)).toMatchObject({ data: { rank: 3 } });
    // A board answers late: the play's place on it is another one.
    feed.change();
    await vi.advanceTimersByTimeAsync(50);
    host.tick();
    expect(scenes).toHaveBeenCalledTimes(2);
    expect(screen.synced.at(-1)).toMatchObject({ data: { rank: 2 } });
  });

  it('is told to the studio only when it says something else than the data before', async () => {
    const feed = boardFeed();
    // The second is another object with the same data: a board other than the default's answered.
    const answers = [answerOf(3), answerOf(3), answerOf(2)];
    const { host, scenes } = await started(['gameplay', 'scene'], null, feed, async () =>
      answers.shift(),
    );
    vi.useFakeTimers();
    host.tick();
    await vi.advanceTimersByTimeAsync(5000);
    expect(screen.made).toBe(1);
    const first = host.sceneData();
    feed.change();
    await vi.advanceTimersByTimeAsync(50);
    expect(scenes).toHaveBeenCalledTimes(2);
    expect(screen.made).toBe(1);
    // The panels that show the data compare it by identity: it stays the object it was.
    expect(host.sceneData()).toBe(first);
    feed.change();
    await vi.advanceTimersByTimeAsync(50);
    expect(scenes).toHaveBeenCalledTimes(3);
    expect(screen.made).toBe(2);
    expect(host.sceneData()).not.toBe(first);
  });

  it('keeps the result of the play as the object it was while it says the same', async () => {
    const { host } = await started(['gameplay']);
    // One session whose sources are made again (a board answered).
    const session = { widgetFeed: null, widgetSources: {} };
    (host as unknown as { config: PreviewHostConfig }).config.playback = (() => ({
      session,
    })) as unknown as PreviewHostConfig['playback'];
    const resultOf = () => (host as unknown as { resultOf(): unknown }).resultOf();
    const first = resultOf();
    session.widgetSources = {};
    expect(resultOf()).toBe(first);
    screen.score = 200;
    session.widgetSources = {};
    expect(resultOf()).not.toBe(first);
    expect(resultOf()).toMatchObject({ score: 200 });
  });

  it('makes the result again for another session that says the same', async () => {
    const { host } = await started(['gameplay']);
    const resultOf = () => (host as unknown as { resultOf(): unknown }).resultOf();
    const first = resultOf();
    // The mock gives another session on every call: its sources are not the old ones' even
    // though the text of the result is.
    expect(resultOf()).not.toBe(first);
  });

  it('is asked for again when the boards change while it is being asked for', async () => {
    const feed = boardFeed();
    let answerFirst: (value: unknown) => void = () => {};
    const answers: Promise<unknown>[] = [
      new Promise((resolve) => {
        answerFirst = resolve;
      }),
      Promise.resolve(answerOf(2)),
    ];
    const { host, scenes } = await started(['gameplay', 'scene'], null, feed, () =>
      answers.shift()!,
    );
    vi.useFakeTimers();
    host.tick();
    await vi.advanceTimersByTimeAsync(5000);
    expect(scenes).toHaveBeenCalledTimes(1);
    // The board changes before the first answer is in: that answer may have been made before it.
    feed.change();
    answerFirst(answerOf(3));
    await vi.advanceTimersByTimeAsync(50);
    host.tick();
    expect(scenes).toHaveBeenCalledTimes(2);
    expect(screen.synced.at(-1)).toMatchObject({ data: { rank: 2 } });
  });

  it('is asked for again only once the preview is shown, when the boards change while it is not', async () => {
    const feed = boardFeed();
    const answers = [answerOf(3), answerOf(2)];
    const { host, scenes } = await started(['gameplay', 'scene'], null, feed, async () =>
      answers.shift(),
    );
    vi.useFakeTimers();
    host.tick();
    await vi.advanceTimersByTimeAsync(5000);
    host.tick();
    expect(scenes).toHaveBeenCalledTimes(1);
    // The player (or an export) runs behind the studio: the preview asks nothing meanwhile.
    host.setVisible(false);
    feed.change();
    await vi.advanceTimersByTimeAsync(50);
    expect(scenes).toHaveBeenCalledTimes(1);
    host.setVisible(true);
    await vi.advanceTimersByTimeAsync(50);
    host.tick();
    expect(scenes).toHaveBeenCalledTimes(2);
    expect(screen.synced.at(-1)).toMatchObject({ data: { rank: 2 } });
  });

  it('is not asked for by a change of the boards before it ever was', async () => {
    const feed = boardFeed();
    const { host, scenes } = await started(['gameplay', 'scene'], answerOf(3), feed);
    vi.useFakeTimers();
    host.tick();
    feed.change();
    await vi.advanceTimersByTimeAsync(50);
    expect(scenes).not.toHaveBeenCalled();
  });
});
