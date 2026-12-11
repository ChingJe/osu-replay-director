import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/fetch-image.ts', () => ({
  fetchCheckedImage: async () => ({}) as Blob,
}));

const { decodeThumbnail } = await import('../src/library/thumbnails.ts');

/** A raster of one colour per row: enough to see which rows a cut keeps. */
interface Raster {
  width: number;
  height: number;
  rows: string[];
  closed: boolean;
  close(): void;
}

function raster(width: number, rows: string[]): Raster {
  return {
    width,
    height: rows.length,
    rows,
    closed: false,
    close() {
      this.closed = true;
    },
  };
}

/** A 100 x 90 picture: 30 rows of top colour, 30 of middle, 30 of bottom. */
function picture(): Raster {
  return raster(100, [
    ...Array<string>(30).fill('top'),
    ...Array<string>(30).fill('middle'),
    ...Array<string>(30).fill('bottom'),
  ]);
}

const full = picture();

/** A stand-in for the browser's decoder that scales to the width and cuts a given area. */
function fakeCreateImageBitmap(source: unknown, ...args: unknown[]): Promise<Raster> {
  if (args.length === 1) {
    const { resizeWidth } = args[0] as { resizeWidth: number };
    // The picture is already 100 wide, so scaling to 100 keeps its rows.
    expect(resizeWidth).toBe(100);
    return Promise.resolve(full);
  }
  const [, sy, sw, sh] = args as [number, number, number, number];
  const from = source as Raster;
  return Promise.resolve(raster(sw, from.rows.slice(sy, sy + sh)));
}

afterEach(() => {
  full.closed = false;
});

describe('decoding a thumbnail cut to a band', () => {
  it('keeps the middle rows of the picture and frees the full one', async () => {
    vi.stubGlobal('createImageBitmap', fakeCreateImageBitmap);
    const signal = new AbortController().signal;
    const band = (await decodeThumbnail('ord://x', 100, signal, 30)) as unknown as Raster;
    expect(band.height).toBe(30);
    expect(band.rows.every((row) => row === 'middle')).toBe(true);
    expect(full.closed).toBe(true);
    // A surplus that does not split evenly still stays inside the middle third.
    const odd = (await decodeThumbnail('ord://x', 100, signal, 29)) as unknown as Raster;
    expect(odd.rows).toHaveLength(29);
    expect(new Set(odd.rows)).toEqual(new Set(['middle']));
  });

  it('keeps the whole picture when it is not taller than the band', async () => {
    vi.stubGlobal('createImageBitmap', fakeCreateImageBitmap);
    const signal = new AbortController().signal;
    expect(await decodeThumbnail('ord://x', 100, signal, 90)).toBe(full);
    expect(await decodeThumbnail('ord://x', 100, signal)).toBe(full);
    expect(full.closed).toBe(false);
  });
});
