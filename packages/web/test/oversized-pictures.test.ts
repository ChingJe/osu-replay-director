// A skin's picture, its mod icons or a background over the GPU's side (64 here) is scaled down to it,
// drawn at its file's size; one the GPU takes, or one of up to 8192 when the GPU cannot be asked, is
// as decoded.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SCALED_IMAGE_SIDE, defaultSkinIni, fileIndexKey } from '@ord/core';
import type { FileIndex, SkinManifest } from '@ord/core';
import type { Texture, WebGLRenderer } from 'pixi.js';
import { solidPng, statingSize } from '../../../test-support/images.ts';
import { createSkinResolver } from '../src/skin/index.ts';
import type { RendererConfig } from '../src/render/types.ts';

const gpu = vi.hoisted(() => ({ side: 64 as number | null }));
vi.mock('../src/render/gpu-limits.ts', () => ({
  askedTextureSide: () => gpu.side,
  maxTextureSide: () => gpu.side ?? 4096,
}));

const { loadImageTexture, loadSkinTextures } = await import('../src/render/skin-textures.ts');
const { loadRendererParts } = await import('../src/render/renderer-load.ts');
const { loadTexture } = await import('../src/scenes/scene-images.ts');
const { ModIconStore } = await import('../src/render/media/mod-icon-store.ts');
const { PictureCache } = await import('../src/thumbnail/pictures.ts');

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

/** Set to make scaling a decoded picture down fail. */
let scalingFails = false;

beforeEach(() => {
  gpu.side = 64;
  scalingFails = false;
  files.clear();
  decoded = [];
  vi.stubGlobal('ImageBitmap', Bitmap);
  vi.stubGlobal('fetch', async (url: string) => {
    const bytes = files.get(decodeURIComponent(url.split('/').at(-1)!));
    return bytes === undefined
      ? new Response(null, { status: 404 })
      : new Response(new Blob([Uint8Array.from(bytes)]));
  });
  vi.stubGlobal(
    'createImageBitmap',
    async (
      from: Blob | Bitmap,
      options?: { resizeWidth: number; resizeHeight: number } | number,
      ...part: number[]
    ) => {
      if (from instanceof Bitmap) {
        if (typeof options === 'number') return new Bitmap(part[1]!, part[2]!);
        if (scalingFails) throw new Error('out of memory');
        return new Bitmap(options!.resizeWidth, options!.resizeHeight);
      }
      const header = new DataView(await from.arrayBuffer());
      const bitmap = new Bitmap(header.getUint32(16), header.getUint32(20));
      decoded.push(bitmap);
      return bitmap;
    },
  );
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const png = (width: number, height: number): Uint8Array =>
  statingSize(solidPng(1, 1, [255, 255, 255, 255]), width, height);

const pixels = (texture: Texture): number[] => [
  texture.source.pixelWidth,
  texture.source.pixelHeight,
];

function skinOf(names: readonly string[]) {
  const index: FileIndex = {};
  for (const name of names) index[name] = name;
  const manifest: SkinManifest = { id: 'imported:made-up', files: index, ini: defaultSkinIni() };
  return createSkinResolver(manifest, null, null);
}

/** The background picture the renderer would be made with, for the file `name`. */
async function background(name: string): Promise<Texture | null> {
  const config = {
    container: { clientWidth: 1280, clientHeight: 720 },
    frame: { width: 1920, height: 1080 },
    fixedSize: true,
    sharedRenderer: { context: { webGLVersion: 2 } } as unknown as WebGLRenderer,
    skin: skinOf([]),
    backgroundUrl: `ord://beatmap/${name}`,
  } as unknown as RendererConfig;
  return loadRendererParts(config, (_renderer, textures, picture) => {
    textures.destroy();
    return picture;
  });
}

describe('a skin’s pictures', () => {
  it('scales one over the GPU’s side down to it, at the size it is drawn at', async () => {
    files.set('hitcircle@2x.png', png(200, 100));
    files.set('cursor.png', png(30, 90));
    const textures = await loadSkinTextures(skinOf([...files.keys()]));
    const circle = textures.image('hitcircle')!;
    expect(pixels(circle)).toEqual([64, 32]);
    expect([circle.width, circle.height]).toEqual([100, 50]);
    const cursor = textures.image('cursor')!;
    expect(pixels(cursor)).toEqual([21, 64]);
    expect([cursor.width, cursor.height]).toEqual([30, 90]);
    expect(textures.bytes).toBe((64 * 32 + 21 * 64) * 4);
    textures.destroy();
  });

  it('gives one over the side every GPU has as decoded when the GPU cannot be asked', async () => {
    gpu.side = null;
    files.set('hitcircle@2x.png', png(6000, 100));
    const textures = await loadSkinTextures(skinOf([...files.keys()]));
    const circle = textures.image('hitcircle')!;
    expect(circle.source.resource).toBe(decoded[0]);
    expect(pixels(circle)).toEqual([6000, 100]);
    textures.destroy();
  });

  it('lets go of the decoded picture when it cannot be scaled down', async () => {
    scalingFails = true;
    files.set('hitcircle.png', png(200, 100));
    await expect(loadImageTexture('ord://skin/hitcircle.png', 1)).rejects.toThrow(/out of memory/);
    expect(decoded.map((bitmap) => bitmap.closed)).toEqual([true]);
  });

  it('gives one the GPU takes as it was decoded', async () => {
    files.set('hitcircle@2x.png', png(64, 40));
    const textures = await loadSkinTextures(skinOf([...files.keys()]));
    const circle = textures.image('hitcircle')!;
    expect(circle.source.resource).toBe(decoded[0]);
    expect(pixels(circle)).toEqual([64, 40]);
    expect([circle.width, circle.height]).toEqual([32, 20]);
    textures.destroy();
  });
});

describe('a picture over the side every picture was taken to', () => {
  it.each([
    { side: 8192, kept: [8192, 91] },
    { side: 16_384, kept: [9000, 100] },
    { side: null, kept: [8192, 91] },
  ])('of a skin is drawn on a GPU of side $side, at its file’s size', async ({ side, kept }) => {
    gpu.side = side;
    files.set('hitcircle.png', png(9000, 100));
    const textures = await loadSkinTextures(skinOf([...files.keys()]));
    const circle = textures.image('hitcircle')!;
    expect(pixels(circle)).toEqual(kept);
    expect([circle.width, circle.height]).toEqual([9000, 100]);
    textures.destroy();
  });

  it('as a background is drawn too, at its file’s size', async () => {
    gpu.side = 8192;
    files.set('long.png', png(20_000, 1000));
    const picture = (await background('long.png'))!;
    expect(pixels(picture)).toEqual([8192, 410]);
    expect([picture.width, picture.height]).toEqual([20_000, 1000]);
  });

  it('as a scene’s background is drawn too, at its file’s size', async () => {
    gpu.side = 8192;
    files.set('long.png', png(9000, 100));
    const picture = (await loadTexture('ord://beatmap/long.png'))!;
    expect(pixels(picture)).toEqual([8192, 91]);
    expect([picture.width, picture.height]).toEqual([9000, 100]);
  });

  it('as a mod icon of a skin is drawn too, in place of the text badge', async () => {
    gpu.side = 4096;
    files.set('selection-mod-easy.png', png(8400, 4600));
    const manifest: SkinManifest = {
      id: 'imported:made-up',
      files: { [fileIndexKey('selection-mod-easy.png')]: 'selection-mod-easy.png' },
      ini: defaultSkinIni(),
    };
    vi.stubGlobal('window', {
      ord: {
        invoke: async () => ({
          ok: true,
          value: manifest,
        }),
        on: () => () => {},
      },
    });
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        readonly pixels: number;
        constructor(width: number, height: number) {
          this.pixels = width * height;
        }
        getContext = () => ({
          drawImage: () => {},
          getImageData: () => ({ data: new Uint8ClampedArray(this.pixels * 4).fill(255) }),
        });
      },
    );
    const icons = new ModIconStore();
    await icons.ready([manifest.id]);
    expect(icons.lookup(manifest.id)('EZ')).toMatchObject({ aspect: 4096 / 2243 });
  });

  it('as a thumbnail’s background is drawn too', async () => {
    gpu.side = 8192;
    files.set('long.png', png(20_000, 1000));
    const pictures = new PictureCache();
    expect(await pictures.get('ord://beatmap/long.png')).toMatchObject({
      width: 8192,
      height: 410,
    });
    pictures.dispose();
  });

  it('is still not decoded over the pixels or the longest side that are taken', async () => {
    gpu.side = 8192;
    files.set('hitcircle.png', png(10_000, 4001));
    files.set('cursor.png', png(SCALED_IMAGE_SIDE + 1, 1));
    const textures = await loadSkinTextures(skinOf([...files.keys()]));
    expect(textures.image('hitcircle')).toBeNull();
    expect(textures.image('cursor')).toBeNull();
    expect(decoded).toEqual([]);
    textures.destroy();
  });
});

describe('a beatmap’s background', () => {
  it('is scaled down to the GPU’s side when it is over it, at the size it is drawn at', async () => {
    files.set('wide.png', png(300, 100));
    const picture = (await background('wide.png'))!;
    expect(pixels(picture)).toEqual([64, 21]);
    expect([picture.width, picture.height]).toEqual([300, 100]);
  });

  it('is given to the GPU as it was decoded when the GPU cannot be asked', async () => {
    gpu.side = null;
    files.set('wide.png', png(6000, 100));
    const picture = (await background('wide.png'))!;
    expect(picture.source.resource).toBe(decoded[0]);
    expect([picture.width, picture.height]).toEqual([6000, 100]);
  });

  it('is given to the GPU as it was decoded when it takes it', async () => {
    files.set('small.png', png(64, 36));
    const picture = (await background('small.png'))!;
    expect(picture.source.resource).toBe(decoded[0]);
    expect([picture.width, picture.height]).toEqual([64, 36]);
  });
});
