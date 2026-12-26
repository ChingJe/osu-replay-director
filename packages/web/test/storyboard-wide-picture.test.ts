// A storyboard picture longer than a texture may be: read, scaled down to what the GPU takes,
// and drawn at the size it has in its file.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { IMAGE_LIMITS, SCALED_IMAGE_SIDE } from '@ord/core';
import { solidPng, statingSize } from '../../../test-support/images.ts';
import { mediaMemory } from '../src/render/media/media-memory.ts';
import { destroyImageTexture, loadImageTexture } from '../src/render/skin-textures.ts';
import { StoryboardTextures } from '../src/render/storyboard/storyboard-textures.ts';

const files = new Map<string, Uint8Array>();
let decoded: Bitmap[] = [];

class Bitmap {
  readonly width: number;
  readonly height: number;
  closed = false;
  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
  }
  close(): void {
    this.closed = true;
  }
}

beforeEach(() => {
  files.clear();
  decoded = [];
  vi.stubGlobal('ImageBitmap', Bitmap);
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(new Blob([Uint8Array.from(files.get(url)!)])),
  );
  vi.stubGlobal(
    'createImageBitmap',
    async (from: Blob | Bitmap, options?: { resizeWidth: number; resizeHeight: number }) => {
      if (from instanceof Bitmap) return new Bitmap(options!.resizeWidth, options!.resizeHeight);
      const header = new DataView(await from.arrayBuffer());
      const bitmap = new Bitmap(header.getUint32(16), header.getUint32(20));
      decoded.push(bitmap);
      return bitmap;
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const png = (width: number, height: number): Uint8Array =>
  statingSize(solidPng(1, 1, [255, 0, 0, 255]), width, height);

it.each([
  { width: 10_000, height: 40, scale: 1, kept: [4096, 16] },
  { width: 40, height: 10_000, scale: 1, kept: [16, 4096] },
  { width: 10_000, height: 40, scale: 2, kept: [4096, 16] },
  { width: 30_000, height: 1, scale: 1, kept: [4096, 1] },
  { width: SCALED_IMAGE_SIDE, height: 7, scale: 1, kept: [4096, 1] },
] as const)(
  'draws a picture of $width x $height at scale $scale at its own size, and counts it as kept',
  async ({ width, height, scale, kept }) => {
    files.set('a.png', png(width, height));
    const before = mediaMemory.reserved;
    const textures = new StoryboardTextures(
      (path) => ({ url: path, scale }),
      () => 4096,
    );
    await textures.prepare(new Set(['a.png']));
    const texture = textures.texture('a.png');
    expect(texture).not.toBeNull();
    expect([texture!.source.pixelWidth, texture!.source.pixelHeight]).toEqual(kept);
    expect(texture!.width).toBeCloseTo(width / scale, 6);
    expect(texture!.height).toBeCloseTo(height / scale, 6);
    expect(texture!.uvs, 'the whole picture').toMatchObject({ x0: 0, y0: 0, x2: 1, y2: 1 });
    expect(mediaMemory.reserved - before).toBe(kept[0] * kept[1] * 4);
    expect(decoded.map((bitmap) => bitmap.closed)).toEqual([true]);
    textures.destroy();
  },
);

it('leaves a wide picture as it is on a GPU that takes it', async () => {
  files.set('a.png', png(10_000, 40));
  const textures = new StoryboardTextures(
    (path) => path,
    () => 16_384,
  );
  await textures.prepare(new Set(['a.png']));
  const texture = textures.texture('a.png')!;
  expect([texture.source.pixelWidth, texture.source.pixelHeight]).toEqual([10_000, 40]);
  expect([texture.width, texture.height]).toEqual([10_000, 40]);
  textures.destroy();
});

it('decodes no storyboard picture over the longest side, the pixels or the bytes, or without a header', async () => {
  files.set('long.png', png(SCALED_IMAGE_SIDE + 1, 1));
  files.set('large.png', png(10_000, 4001));
  files.set('heavy.png', new Uint8Array(IMAGE_LIMITS.bytes + 1));
  files.set('damaged.png', png(10_000, 40).subarray(0, 20));
  const textures = new StoryboardTextures(
    (path) => path,
    () => 4096,
  );
  await textures.prepare(new Set(files.keys()));
  for (const name of files.keys()) expect(textures.texture(name), name).toBeNull();
  expect(decoded).toEqual([]);
  textures.destroy();
});

it('takes a wide picture of a skin or a background as far as a storyboard’s', async () => {
  files.set('a.png', png(10_000, 40));
  const wide = await loadImageTexture('a.png', 1, 4096);
  expect([wide.source.pixelWidth, wide.source.pixelHeight]).toEqual([4096, 16]);
  expect([wide.width, wide.height]).toEqual([10_000, 40]);
  destroyImageTexture(wide);
  files.set('a.png', png(SCALED_IMAGE_SIDE + 1, 40));
  await expect(loadImageTexture('a.png', 1, 4096)).rejects.toThrow(/32767 pixels a side/);
  expect(decoded).toHaveLength(1);
});
