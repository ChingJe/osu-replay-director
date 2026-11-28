/**
 * The thumbnails of the Media list are made one after another: a video that stalls must give up
 * after a time so the ones behind it are made, and a failure is tried again on the next request.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { videoThumbnail } from '../src/assets/video-files.ts';

const frames = vi.hoisted(() => ({
  log: [] as string[],
  closed: [] as string[],
  fails: new Set<string>(),
  stalls: new Set<string>(),
  /** Videos whose opening lasts until the test releases it. */
  slowOpen: new Map<string, PromiseLike<void>>(),
}));

vi.mock('../src/render/media/video-clip.ts', () => ({ BROWSER_VIDEO_BACKEND: {} }));
vi.mock('../src/render/media/source-frames.ts', () => ({
  openVideo: async () => 'unused',
  paintFrame: () => undefined,
  SourceFrames: {
    open: async (key: string) => {
      const wait = frames.slowOpen.get(key);
      if (wait !== undefined) await wait;
      return {
        durationMs: 1000,
        keyFrameAt: (_ms: number, _height: number, request: { signal?: AbortSignal }) => {
          frames.log.push(key);
          if (frames.stalls.has(key)) {
            return new Promise((_, reject) =>
              request.signal?.addEventListener('abort', () => reject(request.signal?.reason)),
            );
          }
          if (frames.fails.has(key)) return Promise.reject(new Error('decode failed'));
          return Promise.resolve({});
        },
        close: () => frames.closed.push(key),
      };
    },
  },
}));

type FakeCanvas = {
  dataset: Record<string, string>;
  className: string;
  width: number;
  height: number;
  getContext: () => null;
};
const canvas = (): FakeCanvas => ({
  dataset: {},
  className: '',
  width: 0,
  height: 0,
  getContext: () => null,
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('document', { createElement: canvas });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  frames.log.length = 0;
  frames.closed.length = 0;
  frames.fails.clear();
  frames.stalls.clear();
  frames.slowOpen.clear();
});

describe('video thumbnails', () => {
  it('give up on a video that stalls, so that the ones after it are made', async () => {
    frames.stalls.add('stalled');
    const first = videoThumbnail('stalled') as unknown as FakeCanvas;
    const second = videoThumbnail('behind') as unknown as FakeCanvas;
    await vi.advanceTimersByTimeAsync(5000);
    expect(first.dataset.thumb).toBe('loading');
    await vi.advanceTimersByTimeAsync(6000);
    expect(first.dataset.thumb).toBe('failed');
    expect(second.dataset.thumb).toBe('ready');
    expect(frames.closed).toEqual(['stalled', 'behind']);
  });

  it('close a video that was still opening when the time ran out', async () => {
    let opened = (): void => {};
    frames.slowOpen.set('slow', new Promise<void>((resolve) => (opened = resolve)));
    const slow = videoThumbnail('slow') as unknown as FakeCanvas;
    await vi.advanceTimersByTimeAsync(11_000);
    expect(slow.dataset.thumb).toBe('failed');
    expect(frames.closed).toEqual([]);
    opened();
    await vi.advanceTimersByTimeAsync(0);
    expect(frames.closed).toEqual(['slow']);
    expect(frames.log).toEqual([]);
  });

  it('leave a failed video alone for a minute, then try it again, and keep a good one', async () => {
    frames.fails.add('flaky');
    const first = videoThumbnail('flaky') as unknown as FakeCanvas;
    await vi.advanceTimersByTimeAsync(0);
    expect(first.dataset.thumb).toBe('failed');
    frames.fails.clear();
    const soon = videoThumbnail('flaky') as unknown as FakeCanvas;
    await vi.advanceTimersByTimeAsync(0);
    expect(soon.dataset.thumb).toBe('failed');
    expect(frames.log).toEqual(['flaky']);
    await vi.advanceTimersByTimeAsync(61_000);
    const again = videoThumbnail('flaky') as unknown as FakeCanvas;
    await vi.advanceTimersByTimeAsync(0);
    expect(again.dataset.thumb).toBe('ready');
    videoThumbnail('flaky');
    await vi.advanceTimersByTimeAsync(0);
    expect(frames.log).toEqual(['flaky', 'flaky']);
  });
});
