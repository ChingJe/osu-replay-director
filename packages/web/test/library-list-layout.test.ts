import { describe, expect, it } from 'vitest';
import { visibleRange } from '../src/library/virtual-list.ts';
import {
  arcOffset,
  itemBox,
  listLayout,
  readListMetrics,
  revealScroll,
  visibleItems,
} from '../src/shell/lists/list-layout.ts';
import type { ListMetrics } from '../src/shell/lists/list-layout.ts';
import { PictureBudget } from '../src/library/picture-budget.ts';
import { LruCache } from '../src/library/lru-cache.ts';
import {
  ThumbnailCancelled,
  Thumbnails,
  coverBandHeight,
  thumbnailDelay,
} from '../src/library/thumbnails.ts';

const ROWS: ListMetrics = {
  rowHeight: 64,
  gap: 2,
  paddingTop: 6,
  paddingBottom: 40,
  paddingTopRatio: 0,
  paddingBottomRatio: 0,
  paddingX: 6,
  minColumnWidth: 0,
  aspect: 0,
};
const GRID: ListMetrics = { ...ROWS, gap: 14, paddingX: 18, minColumnWidth: 232, aspect: 0.5625 };
const BANNERS: ListMetrics = {
  ...ROWS,
  rowHeight: 72,
  gap: -3,
  paddingTop: 0,
  paddingBottom: 0,
  paddingTopRatio: 0.38,
  paddingBottomRatio: 0.55,
  paddingX: 0,
};

describe('the list layouts', () => {
  it('reads the metrics from the stylesheet’s custom properties', () => {
    const values: Record<string, string> = {
      '--vl-row-height': ' 64px',
      '--vl-gap': '-3px',
      '--vl-aspect': 'x',
    };
    const metrics = readListMetrics({ getPropertyValue: (name) => values[name] ?? '' });
    expect(metrics.rowHeight).toBe(64);
    expect(metrics.gap).toBe(-3);
    expect(metrics.aspect).toBe(0);
    expect(readListMetrics({ getPropertyValue: () => '' }).rowHeight).toBe(1);
  });

  it('renders the rows in view through the model’s visibleRange', () => {
    const layout = listLayout(ROWS, 400, 600);
    expect(layout.geometry).toEqual({
      columns: 1,
      rowHeight: 64,
      gap: 2,
      paddingTop: 6,
      paddingBottom: 40,
    });
    const range = visibleItems(3000, layout, 6600, 600);
    expect(range).toEqual(visibleRange(3000, layout.geometry, 6600, 600, 2));
    expect(range.first).toBe(97);
    expect(range.totalHeight).toBe(6 + 3000 * 64 + 2999 * 2 + 40);
    expect(itemBox(100, layout)).toEqual({ top: 6 + 100 * 66, left: 6, width: 388, height: 64 });
  });

  it('fits as many grid columns as the width allows, cards at 16:9', () => {
    const layout = listLayout(GRID, 1000, 700);
    // (1000 − 36 + 14) / (232 + 14) = 3.97…
    expect(layout.geometry.columns).toBe(3);
    expect(layout.columnWidth).toBeCloseTo((964 - 28) / 3);
    expect(layout.geometry.rowHeight).toBe(Math.round(layout.columnWidth * 0.5625));
    expect(itemBox(4, layout).left).toBeCloseTo(18 + layout.columnWidth + 14);
    expect(itemBox(4, layout).top).toBe(6 + layout.geometry.rowHeight + 14);
    expect(listLayout(GRID, 200, 700).geometry.columns).toBe(1);
  });

  it('gives banners room to centre the first and last and lets them overlap', () => {
    const layout = listLayout(BANNERS, 600, 1000);
    expect(layout.geometry.paddingTop).toBe(380);
    expect(layout.geometry.paddingBottom).toBe(550);
    expect(layout.geometry.gap).toBe(-3);
    // The selected banner sits 40 % down the viewport.
    const scroll = revealScroll(10, layout, 0, 1000, 50, 'centre');
    expect(scroll).toBe(Math.round(itemBox(10, layout).top + 36 - 400));
    expect(revealScroll(0, layout, 500, 1000, 50, 'centre')).toBe(16);
  });

  it('scrolls the least to reveal an item, as the model does', () => {
    const layout = listLayout(ROWS, 400, 600);
    expect(revealScroll(3, layout, 0, 600, 100, 'nearest')).toBe(0);
    expect(revealScroll(50, layout, 0, 600, 100, 'nearest')).toBe(6 + 50 * 66 + 64 - 600);
  });

  it('curves the banners away from the centre', () => {
    expect(arcOffset(0, 400)).toBe(0);
    expect(arcOffset(400, 400)).toBeCloseTo((3 - Math.sqrt(8)) * 400);
    expect(arcOffset(-400, 400)).toBe(arcOffset(400, 400));
    expect(arcOffset(4000, 400)).toBe(arcOffset(400, 400));
    expect(arcOffset(100, 0)).toBe(0);
  });
});

describe('the thumbnails', () => {
  it('keeps the most recently used images and frees the others', () => {
    const freed: string[] = [];
    const cache = new LruCache<string, string>(2, (value) => freed.push(value));
    cache.set('a', 'A');
    cache.set('b', 'B');
    expect(cache.get('a')).toBe('A');
    cache.set('c', 'C');
    expect(freed).toEqual(['B']);
    expect(cache.get('b')).toBeUndefined();
    cache.clear();
    expect(freed).toEqual(['B', 'A', 'C']);
    expect(cache.size).toBe(0);
  });

  it('loads from the centre outwards', () => {
    expect(thumbnailDelay(500, 0, 1000)).toBe(50);
    expect(thumbnailDelay(1000, 0, 1000)).toBe(100);
    expect(thumbnailDelay(5000, 0, 1000)).toBe(150);
  });

  it('cuts a banner to the band its box shows, and leaves boxes the picture already fits', () => {
    // A 684 x 72 banner box at 704 pixels wide shows a 74-pixel band of the 16:9 picture.
    expect(coverBandHeight(704, { w: 684, h: 72 })).toBe(74);
    expect(coverBandHeight(192, { w: 96, h: 54 })).toBe(108);
    expect(coverBandHeight(704, { w: 0, h: 72 })).toBe(1);
    expect(coverBandHeight(1, { w: 1000, h: 1 })).toBe(1);
  });

  it('keeps the same picture cut to different heights apart', async () => {
    const { thumbnails, decodes, fire } = harness();
    const signal = new AbortController().signal;
    const band = thumbnails.request('ord://a', 192, 0, signal, 20);
    fire();
    decodes[0]!.resolve('band');
    expect(await band).toBe('band');
    expect(decodes[0]!.height).toBe(20);
    expect(thumbnails.cached('ord://a', 192, 20)).toBe('band');
    expect(thumbnails.cached('ord://a', 192)).toBeNull();
    expect(thumbnails.cached('ord://a', 192, 30)).toBeNull();
  });

  /** A decoder whose decodings the test finishes by hand, and manual timers. */
  function harness() {
    const decodes: {
      url: string;
      width: number;
      height: number | undefined;
      resolve: (image: string) => void;
      signal: AbortSignal;
    }[] = [];
    const timers = new Map<number, () => void>();
    const released: string[] = [];
    let next = 1;
    const thumbnails = new Thumbnails<string>({
      cache: new PictureBudget<string>({ limitBytes: 2, sizeOf: () => 1 }).scope(),
      concurrency: 1,
      decode: (url, width, signal, height) =>
        new Promise((resolve) => decodes.push({ url, width, height, resolve, signal })),
      release: (image) => released.push(image),
      setTimer: (run) => {
        timers.set(next, run);
        return next++;
      },
      clearTimer: (id) => timers.delete(id),
    });
    const fire = (): void => {
      for (const [id, run] of [...timers]) {
        timers.delete(id);
        run();
      }
    };
    return { thumbnails, decodes, timers, released, fire };
  }

  it('decodes after the delay, a few at a time, and caches the result', async () => {
    const { thumbnails, decodes, fire } = harness();
    const signal = new AbortController().signal;
    const first = thumbnails.request('ord://a', 192, 50, signal);
    const second = thumbnails.request('ord://b', 192, 50, signal);
    expect(decodes).toHaveLength(0);
    fire();
    // One at a time.
    expect(decodes.map((d) => d.url)).toEqual(['ord://a']);
    decodes[0]!.resolve('A');
    expect(await first).toBe('A');
    expect(decodes.map((d) => d.url)).toEqual(['ord://a', 'ord://b']);
    decodes[1]!.resolve('B');
    expect(await second).toBe('B');
    expect(thumbnails.cached('ord://a', 192)).toBe('A');
    expect(thumbnails.cached('ord://a', 480)).toBeNull();
    expect(await thumbnails.request('ord://a', 192, 50, signal)).toBe('A');
  });

  it('drops a request whose item scrolled away before it was decoded', async () => {
    const { thumbnails, decodes, timers, fire } = harness();
    const gone = new AbortController();
    const request = thumbnails.request('ord://a', 192, 50, gone.signal);
    gone.abort();
    await expect(request).rejects.toBeInstanceOf(ThumbnailCancelled);
    expect(timers.size).toBe(0);
    fire();
    expect(decodes).toHaveLength(0);
  });

  it('stops everything when the library is about to move', async () => {
    const { thumbnails, decodes, fire } = harness();
    const signal = new AbortController().signal;
    const running = thumbnails.request('ord://a', 192, 0, signal);
    const waiting = thumbnails.request('ord://b', 192, 0, signal);
    fire();
    thumbnails.stop();
    await expect(running).rejects.toBeInstanceOf(ThumbnailCancelled);
    await expect(waiting).rejects.toBeInstanceOf(ThumbnailCancelled);
    expect(decodes[0]!.signal.aborted).toBe(true);
  });

  it('frees an image whose decoding ends after it was cancelled', async () => {
    const { thumbnails, decodes, released, fire } = harness();
    const gone = new AbortController();
    const request = thumbnails.request('ord://a', 192, 0, gone.signal);
    fire();
    gone.abort();
    await expect(request).rejects.toBeInstanceOf(ThumbnailCancelled);
    // The decoder did not stop in time and still hands an image over.
    decodes[0]!.resolve('A');
    await Promise.resolve();
    expect(released).toEqual(['A']);
    expect(thumbnails.cached('ord://a', 192)).toBeNull();
  });
});
