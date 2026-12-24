import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchCheckedImage, fetchImageBitmap } from '../src/fetch-image.ts';
import { makeGif, solidPng, statingSize } from '../../../test-support/images.ts';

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

describe('fetchImageBitmap', () => {
  it('decodes a picture within the limits', async () => {
    const decode = serve(solidPng(2, 2, [1, 2, 3, 255]));
    await fetchImageBitmap('ord://x/a.png');
    expect(decode).toHaveBeenCalledOnce();
  });

  it('gives a GIF to the browser whole, whose bitmap of an animation is its first frame', async () => {
    const red = [255, 0, 0, 255] as const;
    const frames = [0, 1].map((colour) => ({ pixels: () => colour, delayMs: 100 }));
    const gif = makeGif(2, 2, [red, red, red, red], frames);
    const decode = serve(gif);
    await fetchImageBitmap('ord://asset/a');
    const [blob] = decode.mock.calls[0] as unknown as [Blob];
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(Uint8Array.from(gif));
    expect(decode.mock.calls[0]).toHaveLength(1);
  });

  it('refuses a picture beyond the limits before anything decodes it', async () => {
    const decode = serve(statingSize(solidPng(2, 2, [1, 2, 3, 255]), 30000, 30000));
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
    serve(statingSize(solidPng(2, 2, [1, 2, 3, 255]), 9000, 10));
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
