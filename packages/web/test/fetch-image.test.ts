import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchImageBitmap } from '../src/fetch-image.ts';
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
});
