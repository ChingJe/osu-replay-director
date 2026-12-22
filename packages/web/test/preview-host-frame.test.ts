/**
 * What a saved frame waits for before it is drawn, with the window's own asset media: the renderer
 * alone is a fake, which notes the state of the files at the moment it draws.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssetInfo } from '@ord/core';
import type { StudioProject } from '../src/project/project.ts';
import type { PreviewHostConfig } from '../src/studio/preview/preview-host.ts';
import { solidPng } from '../../../test-support/images.ts';
import { nextTurn, until } from '../../../test-support/timing.ts';
import { FACTS, newState, newTimeline, withElement } from './project-fixtures.ts';
import { installFakeDom } from './fake-dom.ts';

const PNG = new Uint8Array([9]);
const drawn = vi.hoisted(() => ({
  frames: [] as number[],
  files: [] as (string | undefined)[],
  absent: [] as string[][],
  boards: [] as boolean[],
  watch: '',
  boardsIn: false,
  fails: null as Error | null,
}));
vi.mock('../src/studio/preview/preview-renderer.ts', async () => {
  const { windowAssetMedia } = await import('../src/render/media/asset-media.ts');
  return {
    PreviewRenderer: {
      create: async ({ project }: { project: { absent: ReadonlySet<string> } }) => ({
        lost: false,
        complete: true,
        sync: () => drawn.absent.push([...project.absent]),
        prepare: async () => {},
        draw: async (index: number) => {
          drawn.frames.push(index);
          drawn.files.push(windowAssetMedia().peek(drawn.watch)?.status);
          drawn.boards.push(drawn.boardsIn);
          if (drawn.fails !== null) throw drawn.fails;
        },
        png: async () => PNG,
        dispose: () => {},
      }),
    },
  };
});
vi.mock('../src/playback/result-hud.ts', () => ({ resultHud: () => ({}) }));

const { rememberAsset } = await import('../src/assets/asset-catalogue.ts');
const { windowAssetMedia } = await import('../src/render/media/asset-media.ts');
const { PreviewHost } = await import('../src/studio/preview/preview-host.ts');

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

/** The host of a project with the pictures `files` over its play. */
function hostWith(files: readonly string[], feed: unknown = null) {
  let timeline = newTimeline();
  for (const file of files) ({ timeline } = withElement(timeline, 'image', file, 12_000));
  const state = newState({
    timeline,
    media: [],
    inOut: { in: null, out: null },
  } as unknown as StudioProject);
  const session = {
    widgetFeed: feed,
    widgetSources: { mods: [], markedFailTime: null },
    events: [],
    result: {},
  };
  const config = {
    stage: { append: () => {}, removeAttribute: () => {} },
    state,
    facts: FACTS,
    playback: () => ({ parts: { data: { storyboard: null } }, session, songUrl: null }),
    prefs: () => ({
      export: { video: { width: 1280, height: 720, fps: 60, motionBlur: { enabled: false } } },
    }),
    scenes: async () => null,
    cardPlaces: () => undefined,
    toast: (message: string) => toasts.push(message),
  } as unknown as PreviewHostConfig;
  return new PreviewHost(config);
}

const DURING = 12_000;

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
    boardsIn: false,
    fails: null,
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
  vi.stubGlobal('fetch', (url: string) => bytes.get(url.split('/').at(-1)!));
  vi.stubGlobal('createImageBitmap', async () => ({ width: 4, height: 2, close: () => {} }));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a saved frame', () => {
  it('is drawn once its files are loaded, and lets go of them', async () => {
    const file = picture('late.png');
    drawn.watch = file.sha256;
    const saved = hostWith([file.sha256]).framePicture(DURING);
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
    const saved = hostWith([gone.sha256, broken.sha256]).framePicture(DURING);
    gone.lose();
    broken.serve(new Uint8Array([1, 2, 3]));
    expect((await saved)!.warnings).toEqual([
      '2 media files were missing; placeholders were drawn: gone.png, broken.png',
    ]);
    expect(drawn.absent[0]!.sort()).toEqual([gone.sha256, broken.sha256].sort());
  });

  it('neither waits for nor tells of a file that is not in it', async () => {
    const elsewhere = picture('elsewhere.png');
    expect(await hostWith([elsewhere.sha256]).framePicture(0)).toEqual({ png: PNG, warnings: [] });
  });

  it('is the last frame at the end of the video', async () => {
    const host = hostWith([]);
    await host.framePicture(29_000);
    await host.framePicture(2050);
    expect(drawn.frames).toEqual([29 * 60 - 1, 123]);
  });

  it('waits for the leaderboards, and says so', async () => {
    let load!: () => void;
    const feed = {
      sources: {},
      waitsFor: () => !drawn.boardsIn,
      current: () =>
        new Promise((resolve) => {
          load = () => {
            drawn.boardsIn = true;
            resolve(null);
          };
        }),
      exportedBoards: () => [],
      judgeCards: async () => undefined,
    };
    const saved = hostWith([], feed).framePicture(DURING);
    await until(() => load !== undefined);
    expect(drawn.boards).toEqual([]);
    expect(toasts).toEqual(['Preparing online data…']);
    load();
    expect((await saved)!.png).toBe(PNG);
    expect(drawn.boards).toEqual([true]);
  });

  it('is not saved without a leaderboard that could not be loaded, or is late', async () => {
    const feed = {
      waitsFor: () => true,
      current: (): Promise<null> => Promise.reject(new Error('HTTP 500')),
      exportedBoards: () => [],
      judgeCards: async () => undefined,
    };
    await expect(hostWith([], feed).framePicture(DURING)).rejects.toThrow(
      'The leaderboard could not be loaded for its filter: HTTP 500',
    );
    vi.useFakeTimers();
    feed.current = () => new Promise(() => {});
    const late = hostWith([], feed).framePicture(DURING);
    const told = expect(late).rejects.toThrow(
      'The osu! website’s data of this play is still loading. Save the frame again in a moment.',
    );
    await vi.advanceTimersByTimeAsync(30_000);
    await told;
    vi.useRealTimers();
    expect(drawn.files).toEqual([]);
  });

  it('is given up when the preview is let go of while it waits', async () => {
    const file = picture('late.png');
    const host = hostWith([file.sha256]);
    const saved = host.framePicture(DURING);
    host.dispose();
    file.serve(solidPng(4, 2, [1, 2, 3, 255]));
    expect(await saved).toBeNull();
    expect(drawn.files).toEqual([]);
  });

  it('lets go of its files when it cannot be drawn', async () => {
    const file = picture('a.png');
    file.serve(solidPng(4, 2, [1, 2, 3, 255]));
    drawn.fails = new Error('No memory.');
    await expect(hostWith([file.sha256]).framePicture(DURING)).rejects.toThrow('No memory.');
    expect(windowAssetMedia().peek(file.sha256)).toBeUndefined();
  });
});
