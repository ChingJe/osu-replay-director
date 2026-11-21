import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchCheckedImage, fetchImageBitmap } from '../src/fetch-image.ts';
import { solidPng } from '../../../test-support/images.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

function serve(bytes: Uint8Array): ReturnType<typeof vi.fn> {
  vi.stubGlobal(
    'fetch',
    async () => new Response(new Blob([Uint8Array.from(bytes)], { type: 'image/png' })),
  );
  const decode = vi.fn(async () => ({ width: 1, height: 1 }));
  vi.stubGlobal('createImageBitmap', decode);
  return decode;
}

/** `png` whose header states a size of `width` by `height`. */
function stating(png: Uint8Array, width: number, height: number): Uint8Array {
  const copy = png.slice();
  const view = new DataView(copy.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return copy;
}

describe('fetchImageBitmap', () => {
  it('decodes a picture within the limits', async () => {
    const decode = serve(solidPng(2, 2, [1, 2, 3, 255]));
    await fetchImageBitmap('ord://x/a.png');
    expect(decode).toHaveBeenCalledOnce();
  });

  it('refuses a picture beyond the limits before anything decodes it', async () => {
    const decode = serve(stating(solidPng(2, 2, [1, 2, 3, 255]), 30000, 30000));
    await expect(fetchImageBitmap('ord://x/a.png')).rejects.toThrow(/8192 pixels a side/);
    expect(decode).not.toHaveBeenCalled();
  });

  it('rejects a failed response', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }));
    await expect(fetchImageBitmap('ord://x/a.png')).rejects.toThrow(/404/);
  });

  it('hands out the checked blob, for the paths that decode it their own way', async () => {
    serve(solidPng(2, 2, [1, 2, 3, 255]));
    const blob = await fetchCheckedImage('ord://x/a.png', new AbortController().signal);
    expect(blob.size).toBeGreaterThan(0);
    serve(stating(solidPng(2, 2, [1, 2, 3, 255]), 9000, 10));
    await expect(fetchCheckedImage('ord://x/a.png')).rejects.toThrow(/8192 pixels a side/);
  });

  it('takes a JPEG cut short and a small BMP, which browsers still show', async () => {
    const cutJpeg = Uint8Array.from([
      ...[0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, 0, 100, 0, 100, 1, 1, 0x11, 0],
      ...[0xff, 0xda, 0, 8, 1, 1, 0, 0, 0x3f, 0, 0x12],
    ]);
    const bmp = new Uint8Array(54);
    bmp.set([0x42, 0x4d]);
    new DataView(bmp.buffer).setUint32(14, 40, true);
    new DataView(bmp.buffer).setInt32(18, 64, true);
    new DataView(bmp.buffer).setInt32(22, 48, true);
    for (const bytes of [cutJpeg, bmp]) {
      const decode = serve(bytes);
      await fetchImageBitmap('ord://x/background');
      expect(decode).toHaveBeenCalledOnce();
    }
  });
});
