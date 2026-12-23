import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ BrowserWindow: class {} }));

const { EXPORT_PAGE_ANSWER_MS, EXPORT_VIDEO_STALL_MS, EXPORT_WEBSITE_WAIT_MS } =
  await import('@ord/core');
const { pageReplayJob } = await import('../src/windows/render-window.ts');

/** A window whose page answers `answer` once `release` is called. */
function fakeWindow() {
  let release: (value: unknown) => void = () => {};
  const answer = new Promise<unknown>((resolve) => {
    release = resolve;
  });
  const window = {
    webContents: {
      isLoading: () => false,
      once: () => undefined,
      removeListener: () => undefined,
      executeJavaScript: () => answer,
    },
  };
  return { window: window as never, release };
}

const REQUEST = { replayId: 'r', beatmap: { setId: 's', md5: 'm' } } as never;

afterEach(() => {
  vi.useRealTimers();
});

describe('pageReplayJob', () => {
  it('gives up when the page does not answer in time', async () => {
    vi.useFakeTimers();
    const { window } = fakeWindow();
    const waiting = pageReplayJob(window, REQUEST, undefined, 1000);
    const failed = expect(waiting).rejects.toThrow('did not answer in time');
    await vi.advanceTimersByTimeAsync(1001);
    await failed;
  });

  it('waits on while a sign of life comes before the time is up, and gives up when they stop', async () => {
    vi.useFakeTimers();
    const { window } = fakeWindow();
    let sign: () => void = () => {};
    const stopped = vi.fn();
    const waiting = pageReplayJob(
      window,
      REQUEST,
      {
        onSign: (listener) => {
          sign = listener;
          return stopped;
        },
      },
      1000,
    );
    const failed = expect(waiting).rejects.toThrow('did not answer in time');
    // Three times as long as the limit, with a sign every 600 ms: still waiting.
    for (let step = 0; step < 5; step++) {
      await vi.advanceTimersByTimeAsync(600);
      sign();
    }
    await vi.advanceTimersByTimeAsync(1001);
    await failed;
    expect(stopped).toHaveBeenCalledOnce();
  });

  it.each([
    ['gives a stuck video up for', EXPORT_VIDEO_STALL_MS],
    ['waits for the website', EXPORT_WEBSITE_WAIT_MS],
  ])('waits, with its own limit, longer than the page %s, plus its finishing', async (_, ms) => {
    vi.useFakeTimers();
    const { window, release } = fakeWindow();
    // No sign of life at all: the page needs up to 25 s more to finish the job.
    const waiting = pageReplayJob(window, REQUEST);
    await vi.advanceTimersByTimeAsync(ms + 25_000);
    release({ job: 1, notes: [] });
    expect(await waiting).toEqual({ job: 1, notes: [] });
    expect(EXPORT_PAGE_ANSWER_MS - ms).toBeGreaterThanOrEqual(30_000);
  });

  it('answers with what the page answers', async () => {
    const { window, release } = fakeWindow();
    const waiting = pageReplayJob(window, REQUEST, undefined, 1000);
    release({ job: 1, notes: [] });
    expect(await waiting).toEqual({ job: 1, notes: [] });
  });
});
