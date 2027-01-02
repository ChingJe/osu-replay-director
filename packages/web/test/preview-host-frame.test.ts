/** What a saved frame waits for: the renderer is a fake that notes which files are loaded when it draws. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssetInfo } from '@ord/core';
import type { EditTimeline } from '@ord/core/edit';
import type { StudioProject } from '../src/project/project.ts';
import type { PreviewHostConfig } from '../src/studio/preview/preview-host.ts';
import { solidPng } from '../../../test-support/images.ts';
import { nextTurn, until, untilTurns } from '../../../test-support/timing.ts';
import { FACTS, newState, newTimeline, withElement } from './project-fixtures.ts';
import { installFakeDom } from './fake-dom.ts';

const PNG = new Uint8Array([9]);
const drawn = vi.hoisted(() => ({
  frames: [] as number[],
  files: [] as (string | undefined)[],
  absent: [] as string[][],
  boards: [] as boolean[],
  results: [] as unknown[],
  scenes: [] as unknown[],
  sizes: [] as unknown[],
  watch: '',
  boardsIn: false,
  fails: null as Error | null,
  undrawn: [] as unknown[],
}));
interface Created {
  size: { width: number; height: number };
  project: { absent: ReadonlySet<string>; results: { first: { widgetSources: unknown } } };
  plays: { first: { widgets: { sources: unknown } } };
}
vi.mock('../src/studio/preview/preview-renderer.ts', async () => {
  const { windowAssetMedia } = await import('../src/render/media/asset-media.ts');
  return {
    PreviewRenderer: {
      create: async ({ project, plays, size }: Created) => ({
        lost: false,
        complete: true,
        sync: (_: unknown, scenes: unknown) => {
          drawn.absent.push([...project.absent]);
          drawn.results.push(project.results.first.widgetSources, plays.first.widgets.sources);
          drawn.scenes.push(scenes);
          drawn.sizes.push([size.width, size.height]);
        },
        prepare: async () => {},
        draw: async (index: number) => {
          drawn.frames.push(index);
          drawn.files.push(windowAssetMedia().peek(drawn.watch)?.status);
          drawn.boards.push(drawn.boardsIn);
          if (drawn.fails !== null) throw drawn.fails;
        },
        png: async () => PNG,
        undrawnClips: () => drawn.undrawn,
        dispose: () => {},
      }),
    },
  };
});
vi.mock('../src/playback/result-hud.ts', () => ({
  resultHud: (_: unknown, widgetSources: unknown) => ({ widgetSources }),
}));

const { rememberAsset } = await import('../src/assets/asset-catalogue.ts');
const { windowAssetMedia } = await import('../src/render/media/asset-media.ts');
const { PreviewHost } = await import('../src/studio/preview/preview-host.ts');
const { UndrawnLog } = await import('../src/render/pack/undrawn.ts');

let next = 0;
/** A picture of the library, whose bytes come when `answer` is called. */
function picture(name: string) {
  const sha256 = (++next).toString(16).padStart(64, '0');
  const info: AssetInfo = {
    sha256,
    type: 'png',
    name,
    bytes: 1,
    durationMs: null,
    lastUsedMs: 0,
  };
  rememberAsset(info);
  library.push(info);
  let answer!: (response: Partial<Response>) => void;
  bytes.set(sha256, new Promise((resolve) => (answer = resolve)));
  const serve = (body: Uint8Array) =>
    answer({ ok: true, status: 200, arrayBuffer: async () => body.slice().buffer as ArrayBuffer });
  return { sha256, serve, lose: () => answer({ ok: false, status: 404 }) };
}

let library: AssetInfo[];
let bytes: Map<string, Promise<Partial<Response>>>;
let toasts: string[];
let fetched: number;

const SOURCES = { mods: [], markedFailTime: null };

interface HostParts {
  readonly timeline?: EditTimeline;
  readonly feed?: { readonly sources: unknown } | null;
  scenes?(): Promise<unknown>;
}

function withPictures(files: readonly string[]): EditTimeline {
  let timeline = newTimeline();
  for (const file of files) ({ timeline } = withElement(timeline, 'image', file, 12_000));
  return timeline;
}

function onlyClips(timeline: EditTimeline, keep: (id: string) => boolean): EditTimeline {
  const video = timeline.video.map((track) => ({
    ...track,
    clips: track.clips.filter((clip) => keep(clip.id)),
  }));
  return { ...timeline, video };
}

function hostOf({ timeline = newTimeline(), feed = null, scenes = async () => null }: HostParts) {
  const state = newState({
    timeline,
    media: [],
    inOut: { in: null, out: null },
  } as unknown as StudioProject);
  const session = {
    widgetFeed: feed,
    get widgetSources() {
      return feed === null ? SOURCES : feed.sources;
    },
    events: [],
    result: {},
  };
  const video = { width: 1280, height: 720, fps: 60, motionBlur: { enabled: false } };
  const config = {
    stage: { append: () => {}, removeAttribute: () => {} },
    state,
    facts: FACTS,
    playback: () => ({
      parts: { data: { storyboard: null } },
      session,
      songUrl: null,
      others: [],
    }),
    prefs: () => ({ export: { video: { ...video } } }),
    scenes,
    cardPlaces: () => undefined,
    toast: (message: string) => toasts.push(message),
    undrawn: new UndrawnLog(),
  } as unknown as PreviewHostConfig;
  return { host: new PreviewHost(config), state, video };
}

/** A feed whose data comes when `load` is called. */
function laterFeed() {
  let load!: () => void;
  const loaded = new Promise<void>((resolve) => (load = resolve));
  const feed = {
    sources: null as unknown,
    waitsFor: () => feed.sources === null,
    current: vi.fn(async (): Promise<null> => {
      await loaded;
      return null;
    }),
    exportedBoards: () => [],
    own: Promise.resolve(null as unknown),
    judgeCards: async () => undefined,
    noting: (ask: unknown) => ask,
  };
  return {
    feed,
    load: (sources: unknown = { ...SOURCES }) => {
      feed.sources = sources;
      drawn.boardsIn = true;
      load();
    },
  };
}

const DURING = 12_000;
/** Within the first card of a new project. */
const ON_CARD = 1000;
const LATE =
  'The values of this play are still being worked out. Save the frame again in a moment.';

beforeEach(() => {
  installFakeDom();
  library = [];
  bytes = new Map();
  toasts = [];
  Object.assign(drawn, {
    frames: [],
    files: [],
    absent: [],
    boards: [],
    results: [],
    scenes: [],
    sizes: [],
    boardsIn: false,
    fails: null,
    undrawn: [],
  });
  vi.stubGlobal('window', {
    ord: {
      on: () => () => {},
      invoke: async (channel: string) =>
        channel === 'assets.list'
          ? { ok: true, value: library }
          : { ok: false, error: { code: 'NOT_FOUND', message: channel } },
    },
  });
  fetched = 0;
  vi.stubGlobal('fetch', (url: string) => {
    fetched++;
    return bytes.get(url.split('/').at(-1)!);
  });
  vi.stubGlobal('createImageBitmap', async () => ({ width: 4, height: 2, close: () => {} }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a saved frame', () => {
  it('has the shape of the project', async () => {
    const upright: EditTimeline = { ...newTimeline(), shape: 'vertical' };
    await hostOf({}).host.framePicture(DURING);
    await hostOf({ timeline: upright }).host.framePicture(DURING);
    expect(drawn.sizes).toEqual([
      [1280, 720],
      [720, 1280],
    ]);
  });

  it('is drawn once its files are loaded, and lets go of them', async () => {
    const file = picture('late.png');
    drawn.watch = file.sha256;
    const saved = hostOf({ timeline: withPictures([file.sha256]) }).host.framePicture(DURING);
    await nextTurn();
    await nextTurn();
    expect(drawn.files).toEqual([]);
    file.serve(solidPng(4, 2, [1, 2, 3, 255]));
    expect(await saved).toEqual({ png: PNG, warnings: [] });
    expect(drawn.files).toEqual(['ready']);
    expect(windowAssetMedia().peek(file.sha256)).toBeUndefined();
  });

  it('shows the placeholder of a file that is lost, and says which', async () => {
    const [gone, broken] = [picture('gone.png'), picture('broken.png')];
    const saved = hostOf({
      timeline: withPictures([gone.sha256, broken.sha256]),
    }).host.framePicture(DURING);
    gone.lose();
    broken.serve(new Uint8Array([1, 2, 3]));
    expect((await saved)!.warnings).toEqual([
      '2 media files were missing; placeholders were drawn: gone.png, broken.png.',
    ]);
    expect(drawn.absent[0]!.sort()).toEqual([gone.sha256, broken.sha256].sort());
  });

  it('neither waits for nor tells of a file that is not in it', async () => {
    const elsewhere = picture('elsewhere.png');
    expect(
      await hostOf({ timeline: withPictures([elsewhere.sha256]) }).host.framePicture(0),
    ).toEqual({ png: PNG, warnings: [] });
  });

  it('says which element the picture is without', async () => {
    drawn.undrawn = [
      {
        clip: { kind: 'element', type: 'combo', name: null },
        found: { styleId: 'example:combo.heavy', reason: 'it draws too much', atMs: 0 },
      },
    ];
    expect((await hostOf({}).host.framePicture(DURING))!.warnings).toEqual([
      'Combo (style example:combo.heavy) is not drawn in this frame: it draws too much.',
    ]);
  });

  it('is the last frame at the end of the video', async () => {
    const { host } = hostOf({});
    await host.framePicture(29_000);
    await host.framePicture(2050);
    expect(drawn.frames).toEqual([29 * 60 - 1, 123]);
  });

  it('shows the result with the data that came while it waited, and says that it waits', async () => {
    const { feed, load } = laterFeed();
    const saved = hostOf({ feed }).host.framePicture(DURING);
    await until(() => feed.current.mock.calls.length > 0);
    expect(drawn.boards).toEqual([]);
    expect(toasts).toEqual(['Preparing online data…']);
    load();
    expect((await saved)!.png).toBe(PNG);
    expect(drawn.boards).toEqual([true]);
    expect(drawn.results).toEqual([feed.sources, feed.sources]);
  });

  it('waits for the values of the play no longer than 30 s', async () => {
    const { feed } = laterFeed();
    feed.own = new Promise(() => {});
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const saved = hostOf({ feed }).host.framePicture(DURING);
    const ended = vi.fn();
    saved.catch(ended);
    await untilTurns(() => vi.getTimerCount() > 0);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(ended).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await expect(saved).rejects.toThrow(LATE);
  });

  it('is made ready again when the data changes while its cards are', async () => {
    const { feed, load } = laterFeed();
    load();
    const made = [{ card: 1 }, { card: 2 }];
    let asked = 0;
    const scenes = async () => {
      if (asked === 0) feed.sources = { ...SOURCES };
      return made[asked++];
    };
    expect((await hostOf({ feed, scenes }).host.framePicture(ON_CARD))!.png).toBe(PNG);
    expect(drawn.scenes).toEqual([made[1]]);
    expect(drawn.results).toEqual([feed.sources, feed.sources]);
  });

  it('is not saved while the data goes on changing', async () => {
    const { feed, load } = laterFeed();
    load();
    const scenes = async () => {
      feed.sources = { ...SOURCES };
      return {};
    };
    await expect(hostOf({ feed, scenes }).host.framePicture(ON_CARD)).rejects.toThrow(LATE);
  });

  it.each(['project', 'size'] as const)(
    'is given up when the %s was changed meanwhile',
    async (what) => {
      const file = picture('late.png');
      const { host, state, video } = hostOf({ timeline: withPictures([file.sha256]) });
      const saved = host.framePicture(DURING);
      await until(() => fetched > 0);
      if (what === 'project') state.commit({ timeline: newTimeline() }, 'Changed');
      else video.width = 1920;
      file.serve(solidPng(4, 2, [1, 2, 3, 255]));
      expect(await saved).toBeNull();
      expect(drawn.files).toEqual([]);
      expect(windowAssetMedia().peek(file.sha256)).toBeUndefined();
    },
  );

  it('does not wait for data that nothing in it shows', async () => {
    const { feed } = laterFeed();
    const timeline = onlyClips(newTimeline(), (id) => /^(playfield|background|keys)/.test(id));
    expect(await hostOf({ timeline, feed }).host.framePicture(DURING)).toEqual({
      png: PNG,
      warnings: [],
    });
    expect(feed.current).not.toHaveBeenCalled();
    expect(toasts).toEqual([]);
  });

  it('waits for the data of the style drawn in place of one that is not installed', async () => {
    const { feed, load } = laterFeed();
    const timeline = onlyClips(newTimeline(), (id) => id.startsWith('leaderboard'));
    for (const clip of timeline.video.flatMap((track) => track.clips)) {
      if (clip.kind === 'element') clip.styleId = 'gone:leaderboard.mine';
    }
    const saved = hostOf({ timeline, feed }).host.framePicture(DURING);
    await until(() => feed.current.mock.calls.length > 0);
    load();
    expect((await saved)!.png).toBe(PNG);
    expect(drawn.boards).toEqual([true]);
  });

  it('is not saved without a leaderboard that could not be loaded', async () => {
    const { feed } = laterFeed();
    feed.current.mockRejectedValueOnce(new Error('HTTP 500'));
    await expect(hostOf({ feed }).host.framePicture(DURING)).rejects.toThrow(
      'The leaderboard could not be loaded for its filter: HTTP 500',
    );
    expect(drawn.files).toEqual([]);
  });

  it('is given up when the preview is let go of while it waits', async () => {
    const file = picture('late.png');
    const { host } = hostOf({ timeline: withPictures([file.sha256]) });
    const saved = host.framePicture(DURING);
    await until(() => fetched > 0);
    host.dispose();
    file.serve(solidPng(4, 2, [1, 2, 3, 255]));
    expect(await saved).toBeNull();
    expect(drawn.files).toEqual([]);
    expect(windowAssetMedia().peek(file.sha256)).toBeUndefined();
  });

  it('lets go of its files when its cards cannot be made', async () => {
    const file = picture('a.png');
    file.serve(solidPng(4, 2, [1, 2, 3, 255]));
    const { timeline, id } = withElement(newTimeline(), 'image', file.sha256, 12_000);
    const video = timeline.video.map((track) => ({
      ...track,
      clips: track.clips.map((clip) => (clip.id === id ? { ...clip, start: 0 } : clip)),
    }));
    const scenes = () => Promise.reject(new Error('No cards.'));
    const { host } = hostOf({ timeline: { ...timeline, video }, scenes });
    await expect(host.framePicture(ON_CARD)).rejects.toThrow('No cards.');
    expect(windowAssetMedia().peek(file.sha256)).toBeUndefined();
  });

  it('lets go of its files when it cannot be drawn', async () => {
    const file = picture('a.png');
    file.serve(solidPng(4, 2, [1, 2, 3, 255]));
    drawn.fails = new Error('No memory.');
    await expect(
      hostOf({ timeline: withPictures([file.sha256]) }).host.framePicture(DURING),
    ).rejects.toThrow('No memory.');
    expect(windowAssetMedia().peek(file.sha256)).toBeUndefined();
  });
});
