/**
 * What the page keeps by asset key (a thumbnail, a size, a waveform, a file's bytes) must not
 * outlive the content of a linked file that was replaced and accepted or found again: the
 * catalogue tells them all through `assetContentChanged`, and each drops what it holds.
 */
import type { MediaStatus } from '@ord/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { solidPng } from '../../../test-support/images.ts';
import { until } from '../../../test-support/timing.ts';
import { refreshAssets, refreshLinkStatus } from '../src/assets/asset-catalogue.ts';
import { videoThumbnail } from '../src/assets/video-files.ts';
import { mediaShape } from '../src/assets/media-shape.ts';
import { assetBytes } from '../src/render/media/asset-bytes.ts';
import { assetContentChanged, onAssetContentChanged } from '../src/render/media/asset-content.ts';
import { assetWaveName } from '../src/studio/timeline/wave/wave-keys.ts';
import { WaveformStore } from '../src/studio/timeline/wave/wave-store.ts';
import type { WaveSource } from '../src/studio/timeline/wave/wave-store.ts';

const opened = vi.hoisted(() => ({ keys: [] as string[] }));
const ipc = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock('../src/ipc.ts', () => ({ call: ipc.call }));
vi.mock('../src/render/media/video-clip.ts', () => ({
  BROWSER_VIDEO_BACKEND: {
    // A video this computer cannot decode: the thumbnail is looked at (and its failure kept) once.
    open: async (key: string) => {
      opened.keys.push(key);
      return { header: { video: { orientation: 0 } }, close: () => {} };
    },
    unsupported: async () => 'This computer cannot decode the video.',
    codec: () => ({}),
  },
  videoReorder: () => null,
}));

/** Answers `ord://asset/<key>` with the picture the test has "on disk" now. */
function serve(file: { bytes: Uint8Array }): ReturnType<typeof vi.fn> {
  const fetcher = vi.fn(async () => new Response(file.bytes.slice().buffer));
  vi.stubGlobal('fetch', fetcher);
  return fetcher;
}

afterEach(() => {
  vi.unstubAllGlobals();
  opened.keys.length = 0;
});

describe('the files kept by a linked key', () => {
  it('serves the new bytes after the content of the key changed', async () => {
    const file = { bytes: Uint8Array.of(1, 2, 3) };
    const fetcher = serve(file);
    const first = await assetBytes('link-bytes');
    expect(Array.from(first!)).toEqual([1, 2, 3]);
    // Kept for as long as something holds them.
    expect(await assetBytes('link-bytes')).toBe(first);
    expect(fetcher).toHaveBeenCalledTimes(1);

    file.bytes = Uint8Array.of(9, 9);
    assetContentChanged('link-bytes');
    expect(Array.from((await assetBytes('link-bytes'))!)).toEqual([9, 9]);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('does not keep a fetch that began before the content changed', async () => {
    const file = { bytes: Uint8Array.of(1) };
    const fetcher = serve(file);
    const early = assetBytes('link-early');
    assetContentChanged('link-early');
    file.bytes = Uint8Array.of(2);
    expect(Array.from((await early)!)).toEqual([1]);
    // What the early fetch read is not kept for the next to ask.
    expect(Array.from((await assetBytes('link-early'))!)).toEqual([2]);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('reads the shape of a picture again after the content changed', async () => {
    const file = { bytes: solidPng(4, 2, [0, 0, 0, 255]) };
    serve(file);
    expect(await mediaShape('link-shape', 'png')).toMatchObject({ width: 4, height: 2 });
    expect(await mediaShape('link-shape', 'png')).toMatchObject({ width: 4, height: 2 });

    file.bytes = solidPng(8, 6, [0, 0, 0, 255]);
    assetContentChanged('link-shape');
    expect(await mediaShape('link-shape', 'png')).toMatchObject({ width: 8, height: 6 });
  });

  it('decodes the thumbnail of a video again after the content changed', async () => {
    const canvas = () => ({ dataset: {} as Record<string, string>, className: '' });
    vi.stubGlobal('document', { createElement: canvas });
    const first = videoThumbnail('link-thumb') as unknown as ReturnType<typeof canvas>;
    await until(() => first.dataset.thumb === 'failed');
    videoThumbnail('link-thumb');
    expect(opened.keys).toEqual(['link-thumb']);

    assetContentChanged('link-thumb');
    const again = videoThumbnail('link-thumb') as unknown as ReturnType<typeof canvas>;
    await until(() => again.dataset.thumb === 'failed');
    expect(opened.keys).toEqual(['link-thumb', 'link-thumb']);
  });
});

describe('the waveforms kept by a linked key', () => {
  const source = (key: string, peak: { value: number }, loads: number[]): WaveSource => ({
    key: `${assetWaveName(key)}@10ms@8000Hz`,
    async load() {
      loads.push(peak.value);
      return { sampleRate: 1000, channels: [new Float32Array(20).fill(peak.value)] };
    },
  });
  const wait = (store: WaveformStore, src: WaveSource) =>
    new Promise<void>((resolve) => {
      if (store.get(src, resolve) !== null) resolve();
    });

  it('makes the waveform again after the content changed, and only of that key', async () => {
    const store = new WaveformStore(() => null);
    const peak = { value: 0.2 };
    const other = { value: 0.5 };
    const loads: number[] = [];
    const a = source('link-wave', peak, loads);
    const b = source('link-other', other, loads);
    await wait(store, a);
    await wait(store, b);
    expect(loads).toEqual([0.2, 0.5]);
    expect(store.get(a, () => {})).not.toBeNull();

    peak.value = 0.9;
    assetContentChanged('link-wave');
    const onReady = vi.fn();
    expect(store.get(a, onReady)).toBeNull();
    await until(() => onReady.mock.calls.length > 0);
    const made = store.get(a, () => {});
    expect(made).not.toBeNull();
    expect(made !== 'failed' && Math.max(...made!.peaks)).toBeCloseTo(0.9);
    // The other key kept what it had.
    expect(store.get(b, () => {})).not.toBeNull();
    expect(loads).toEqual([0.2, 0.5, 0.9]);
    store.dispose();
  });

  it('does not keep a waveform that was being made when the content changed', async () => {
    const store = new WaveformStore(() => null);
    const peak = { value: 0.2 };
    const loads: number[] = [];
    const src = source('link-late', peak, loads);
    const early = vi.fn();
    expect(store.get(src, early)).toBeNull();
    assetContentChanged('link-late');
    peak.value = 0.7;
    await sleepTurns();
    expect(early).not.toHaveBeenCalled();
    const ready = vi.fn();
    expect(store.get(src, ready)).toBeNull();
    await until(() => ready.mock.calls.length > 0);
    const made = store.get(src, () => {});
    expect(made !== 'failed' && made !== null && Math.max(...made.peaks)).toBeCloseTo(0.7);
    store.dispose();
  });
});

/** Lets the work started before settle (the store's timers run on the next turns). */
async function sleepTurns(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 20));
}

describe('what tells the caches', () => {
  const state: { statuses: MediaStatus[] } = { statuses: [] };
  const linked = (key: string) => ({
    sha256: key,
    type: 'mp4',
    name: 'clip.mp4',
    bytes: 1,
    durationMs: 1000,
    linked: true,
  });
  const status = (over: Partial<MediaStatus>): MediaStatus => ({
    key: 'link-cat',
    state: 'ok',
    note: null,
    displayPath: null,
    indexed: true,
    version: 'v1',
    ...over,
  });

  it('is the catalogue, when a linked file changes state or content, and only then', async () => {
    ipc.call.mockImplementation(async (channel: string) =>
      channel === 'assets.list' ? [linked('link-cat'), linked('link-quiet')] : state.statuses,
    );
    const dropped: string[] = [];
    const stop = onAssetContentChanged((key) => dropped.push(key));
    const quiet = status({ key: 'link-quiet' });
    state.statuses = [status({}), quiet];
    await refreshAssets();
    // The first look has nothing to compare with.
    expect(dropped).toEqual([]);

    await refreshLinkStatus();
    expect(dropped).toEqual([]);

    // Changed, then accepted (the registration's version moves on): each step drops the key.
    state.statuses = [status({ state: 'changed', note: 'x' }), quiet];
    await refreshLinkStatus();
    state.statuses = [status({ version: 'v2' }), quiet];
    await refreshLinkStatus();
    // Relinked in a way that only the version shows.
    state.statuses = [status({ version: 'v3' }), quiet];
    await refreshLinkStatus();
    expect(dropped).toEqual(['link-cat', 'link-cat', 'link-cat']);
    stop();
  });
});
