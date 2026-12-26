// The size of an avatar's or a cover's picture, read from the file's bytes: read again a while
// after a failure (not at every draw), and at once when a linked file changed.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { solidPng } from '../../../test-support/images.ts';
import { until } from '../../../test-support/timing.ts';
import { pictureSizeOf } from '../src/assets/picture-size.ts';
import { assetContentChanged } from '../src/render/media/asset-content.ts';

interface Request {
  readonly url: string;
  /** Answers with the file, or with 404 for null. */
  readonly answer: (file: Uint8Array | null) => void;
}

/** The files asked for, in order: the test answers each. */
let requests: Request[] = [];

const picture = (width: number, height: number): Uint8Array =>
  solidPng(width, height, [0, 0, 0, 255]);

/** Answers request `index` and waits until its callers have been told. */
async function answer(index: number, file: Uint8Array | null, told: () => boolean): Promise<void> {
  await until(() => requests.length > index, { what: `request ${index}` });
  requests[index]!.answer(file);
  await until(told, { what: `the callers of request ${index} told` });
}

beforeEach(() => {
  requests = [];
  vi.stubGlobal(
    'fetch',
    (url: string) =>
      new Promise<Response>((resolve) => {
        requests.push({
          url,
          answer: (file) =>
            resolve(
              file === null ? new Response(null, { status: 404 }) : new Response(file.slice()),
            ),
        });
      }),
  );
  vi.useFakeTimers({ toFake: ['Date', 'performance'] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the size of a picture', () => {
  it('tells everyone who asked while it loaded, and loads it once', async () => {
    const first = vi.fn();
    const second = vi.fn();
    expect(pictureSizeOf('made-up-one', first)).toBeUndefined();
    expect(pictureSizeOf('made-up-one', second)).toBeUndefined();
    await answer(0, picture(120, 80), () => second.mock.calls.length > 0);
    expect([first.mock.calls.length, second.mock.calls.length]).toEqual([1, 1]);
    expect(pictureSizeOf('made-up-one', vi.fn())).toEqual({ w: 120, h: 80 });
    expect(requests).toHaveLength(1);
  });

  it('reads a picture that could not be read again a while later, not at every draw', async () => {
    const loaded = vi.fn();
    pictureSizeOf('made-up-offline', loaded);
    await answer(0, null, () => loaded.mock.calls.length === 1);
    for (let draw = 0; draw < 100; draw++) {
      expect(pictureSizeOf('made-up-offline', loaded)).toBeUndefined();
      vi.advanceTimersByTime(16);
    }
    expect(requests).toHaveLength(1);
    vi.advanceTimersByTime(5000);
    expect(pictureSizeOf('made-up-offline', loaded)).toBeUndefined();
    await answer(1, picture(300, 300), () => loaded.mock.calls.length === 2);
    expect(pictureSizeOf('made-up-offline', loaded)).toEqual({ w: 300, h: 300 });
  });

  it('reads the new file of a linked picture at once when what its key names changed', async () => {
    const loaded = vi.fn();
    pictureSizeOf('made-up-linked', loaded);
    await answer(0, picture(100, 50), () => loaded.mock.calls.length === 1);
    expect(pictureSizeOf('made-up-linked', loaded)).toEqual({ w: 100, h: 50 });
    assetContentChanged('made-up-linked');
    expect(pictureSizeOf('made-up-linked', loaded)).toBeUndefined();
    await answer(1, null, () => loaded.mock.calls.length === 2);
    assetContentChanged('made-up-linked');
    pictureSizeOf('made-up-linked', loaded);
    await answer(2, picture(40, 90), () => loaded.mock.calls.length === 3);
    expect(pictureSizeOf('made-up-linked', loaded)).toEqual({ w: 40, h: 90 });
    expect(requests.map((request) => request.url)).toEqual(
      Array(3).fill('ord://asset/made-up-linked'),
    );
  });

  it('tells who asked of a read whose file changed meanwhile, which then reads the new one', async () => {
    const asked = vi.fn();
    pictureSizeOf('made-up-moved', asked);
    await until(() => requests.length === 1);
    assetContentChanged('made-up-moved');
    await answer(0, picture(10, 10), () => asked.mock.calls.length === 1);
    const again = vi.fn();
    expect(pictureSizeOf('made-up-moved', again)).toBeUndefined();
    await answer(1, picture(20, 30), () => again.mock.calls.length === 1);
    expect(pictureSizeOf('made-up-moved', vi.fn())).toEqual({ w: 20, h: 30 });
  });

  it('reads one again a while after it failed, even when the clock was set back', async () => {
    const loaded = vi.fn();
    pictureSizeOf('made-up-clock', loaded);
    await answer(0, null, () => loaded.mock.calls.length === 1);
    vi.setSystemTime(Date.now() - 3_600_000);
    vi.advanceTimersByTime(5000);
    expect(pictureSizeOf('made-up-clock', loaded)).toBeUndefined();
    await answer(1, picture(8, 8), () => loaded.mock.calls.length === 2);
    expect(pictureSizeOf('made-up-clock', loaded)).toEqual({ w: 8, h: 8 });
  });

  it('is there for each of many pictures asked for at every draw', async () => {
    const names = Array.from({ length: 200 }, (_, index) => `made-up-many-${index}`);
    // One draw at a time, as the screen does: many pictures read together ask for one.
    let wanted = false;
    let draws = 0;
    const draw = (): ReturnType<typeof pictureSizeOf>[] =>
      names.map((name) => pictureSizeOf(name, () => (wanted = true)));
    expect(draw()).toEqual(names.map(() => undefined));
    await until(() => requests.length === names.length, { what: 'every picture asked for' });
    for (const [index, { answer: reply }] of requests.entries()) reply(picture(index + 1, 1));
    const all = names.map((_, index) => ({ w: index + 1, h: 1 }));
    await until(
      () => {
        if (!wanted) return false;
        wanted = false;
        if (++draws > names.length * 2) throw new Error('It never stops drawing.');
        return draw().every((size) => size !== undefined);
      },
      { what: 'the size of every picture' },
    );
    expect(draw()).toEqual(all);
    expect(requests).toHaveLength(names.length);
  });
});
