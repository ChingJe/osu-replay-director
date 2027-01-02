// The pictures of a pack as textures: those of a character without their transparent border, any
// other exactly as they are in the pack; and when they are freed.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  packResources,
  preparePacks,
  retainPackResources,
} from '../src/render/pack/pack-resources.ts';
import type { PackResources, PackSource } from '../src/render/pack/pack-resources.ts';
import { keptPart } from '../src/render/pack/pack-images.ts';

const SIZE = { width: 400, height: 300 };
/** The only opaque pixels of every picture here. */
const PAINTED = { x: 100, y: 120, width: 40, height: 30 };

class FakeBitmap {
  closed = false;
  readonly from: readonly number[];
  readonly width: number;
  readonly height: number;
  constructor(from: readonly number[]) {
    this.from = from;
    this.width = from[2]!;
    this.height = from[3]!;
  }
  close(): void {
    this.closed = true;
  }
}

class FakeCanvas {
  getContext(): unknown {
    return {
      drawImage: () => {},
      getImageData: (_x: number, _y: number, width: number, height: number) => {
        const data = new Uint8ClampedArray(width * height * 4);
        for (let y = PAINTED.y; y < PAINTED.y + PAINTED.height; y++) {
          for (let x = PAINTED.x; x < PAINTED.x + PAINTED.width; x++) {
            data[(y * width + x) * 4 + 3] = 255;
          }
        }
        return { data };
      },
    };
  }
}

let bitmaps: FakeBitmap[] = [];

beforeEach(() => {
  bitmaps = [];
  vi.stubGlobal('OffscreenCanvas', FakeCanvas);
  vi.stubGlobal('fetch', () =>
    Promise.resolve({ ok: true, status: 200, blob: () => Promise.resolve(new Blob()) }),
  );
  vi.stubGlobal('createImageBitmap', (_from: unknown, ...part: number[]) => {
    const made = new FakeBitmap(part.length > 0 ? part : [0, 0, SIZE.width, SIZE.height]);
    bitmaps.push(made);
    return Promise.resolve(made);
  });
  retainPackResources(new Set());
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

let packs = 0;
function pack(type: string, asset: object = {}): PackSource {
  const sha256 = String(packs++).padStart(64, '0');
  const assets = { face: { file: 'images/face.png', ...asset } };
  return {
    sha256,
    manifest: { id: `test:${type}.made-up`, type, assets },
  } as unknown as PackSource;
}

async function pictureOf(source: PackSource) {
  const resources = packResources(source);
  await resources.ready;
  expect(resources.problems).toEqual([]);
  const { texture } = resources.images.get('face')!;
  const { x, y, width, height } = texture.frame;
  return {
    resources,
    size: [texture.width, texture.height],
    frame: [x, y, width, height],
    trim: texture.trim === undefined ? null : [texture.trim.x, texture.trim.y],
    pixels: [texture.source.pixelWidth, texture.source.pixelHeight],
    mipmaps: texture.source.autoGenerateMipmaps,
  };
}

describe('the textures of a pack', () => {
  const WHOLE = { size: [400, 300], frame: [0, 0, 400, 300], trim: null, pixels: [400, 300] };

  it('are the pictures as they are, for every element but a character', async () => {
    for (const type of ['combo', 'score', 'keys', 'results', 'thumbnail']) {
      const { resources, ...picture } = await pictureOf(pack(type));
      expect(picture, type).toEqual({ ...WHOLE, mipmaps: false });
      resources.dispose();
    }
    expect(bitmaps.map(({ from }) => from)).toEqual(Array(5).fill([0, 0, 400, 300]));
  });

  it('are as large for a character, and keep only the painted part, with smaller copies', async () => {
    const { resources, ...picture } = await pictureOf(pack('character'));
    expect(picture).toEqual({
      size: [400, 300],
      frame: [0, 0, 80, 80],
      trim: [80, 96],
      pixels: [80, 80],
      mipmaps: true,
    });
    expect(bitmaps.map(({ closed }) => closed)).toEqual([true, false]);
    resources.dispose();
    expect(bitmaps.map(({ closed }) => closed)).toEqual([true, true]);
  });

  it('are whole for a picture of a character that is drawn in nine parts', async () => {
    const { resources, ...picture } = await pictureOf(pack('character', { slice: [8, 8, 8, 8] }));
    expect(picture).toEqual({ ...WHOLE, mipmaps: false });
    resources.dispose();
  });
});

describe('the part of a picture that is kept', () => {
  it('starts and ends in steps, a step further out, inside the picture', () => {
    const bounds = { x: 37, y: 20, width: 10, height: 30 };
    expect(keptPart(bounds, { width: 100, height: 60 })).toEqual({
      x: 16,
      y: 0,
      width: 48,
      height: 60,
    });
  });
});

describe('the pictures of a style that is not installed', () => {
  const freed = (resources: PackResources): boolean => resources.images.size === 0;
  const LONG = 60_000;

  it('stay when the style is changed and changed back soon, and load again when it is later', async () => {
    vi.useFakeTimers();
    const source = pack('character');
    const first = packResources(source);
    await first.ready;
    first.acquire();
    first.release();
    await vi.advanceTimersByTimeAsync(5000);
    expect(packResources(source)).toBe(first);
    first.acquire();
    await vi.advanceTimersByTimeAsync(LONG);
    expect(freed(first)).toBe(false);

    first.release();
    await vi.advanceTimersByTimeAsync(LONG);
    expect(freed(first)).toBe(true);
    const again = packResources(source);
    expect(again).not.toBe(first);
    await again.ready;
    expect(again.images.get('face')!.texture.destroyed).toBe(false);
    again.dispose();
  });

  it('stay for a clip when another clip that shared them is deleted', async () => {
    vi.useFakeTimers();
    const source = pack('character');
    const shared = packResources(source);
    await shared.ready;
    shared.acquire();
    packResources(source).acquire();
    shared.release();
    await vi.advanceTimersByTimeAsync(LONG);
    expect(freed(shared)).toBe(false);
    shared.release();
    await vi.advanceTimersByTimeAsync(LONG);
    expect(freed(shared)).toBe(true);
  });

  it('stay through an export, also while none of its elements draws from them', async () => {
    vi.useFakeTimers();
    const source = pack('character');
    const held = await preparePacks([source]);
    const resources = packResources(source);
    // The clip of the first part of the video ends, and the next comes a long time after it.
    resources.acquire();
    resources.release();
    retainPackResources(new Set());
    await vi.advanceTimersByTimeAsync(LONG);
    expect(packResources(source)).toBe(resources);
    expect(freed(resources)).toBe(false);
    resources.acquire();
    held.release();
    await vi.advanceTimersByTimeAsync(LONG);
    expect(freed(resources)).toBe(false);
    resources.release();
    await vi.advanceTimersByTimeAsync(LONG);
    expect(freed(resources)).toBe(true);
  });
});
