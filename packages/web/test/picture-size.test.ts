// The size of an avatar's or a cover's picture: one that could not be read is read again a while
// later but not at every draw, and one whose linked file changed is read again.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pictureSizeOf } from '../src/assets/picture-size.ts';
import { assetContentChanged } from '../src/render/media/asset-content.ts';

/** The pictures asked for, in order: the test loads or fails each. */
let images: FakeImage[] = [];

class FakeImage {
  naturalWidth = 0;
  naturalHeight = 0;
  src = '';
  private readonly listeners = new Map<string, () => void>();
  constructor() {
    images.push(this);
  }
  addEventListener(type: string, listener: () => void): void {
    this.listeners.set(type, listener);
  }
  load(width: number, height: number): void {
    this.naturalWidth = width;
    this.naturalHeight = height;
    this.listeners.get('load')!();
  }
  fail(): void {
    this.listeners.get('error')!();
  }
}

beforeEach(() => {
  images = [];
  vi.stubGlobal('Image', FakeImage);
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the size of a picture', () => {
  it('tells everyone who asked while it loaded, and loads it once', () => {
    const first = vi.fn();
    const second = vi.fn();
    expect(pictureSizeOf('made-up-one', first)).toBeUndefined();
    expect(pictureSizeOf('made-up-one', second)).toBeUndefined();
    expect(images).toHaveLength(1);
    images[0]!.load(120, 80);
    expect([first.mock.calls.length, second.mock.calls.length]).toEqual([1, 1]);
    expect(pictureSizeOf('made-up-one', vi.fn())).toEqual({ w: 120, h: 80 });
    expect(images).toHaveLength(1);
  });

  it('reads a picture that could not be read again a while later, not at every draw', () => {
    const loaded = vi.fn();
    pictureSizeOf('made-up-offline', loaded);
    images[0]!.fail();
    expect(loaded).toHaveBeenCalledTimes(1);
    for (let draw = 0; draw < 100; draw++) {
      expect(pictureSizeOf('made-up-offline', loaded)).toBeUndefined();
      vi.advanceTimersByTime(16);
    }
    expect(images).toHaveLength(1);
    vi.advanceTimersByTime(5000);
    expect(pictureSizeOf('made-up-offline', loaded)).toBeUndefined();
    expect(images).toHaveLength(2);
    images[1]!.load(300, 300);
    expect(pictureSizeOf('made-up-offline', loaded)).toEqual({ w: 300, h: 300 });
  });

  it('reads a linked picture again at once when what its key names changed', () => {
    pictureSizeOf('made-up-linked', vi.fn());
    images[0]!.load(100, 50);
    expect(pictureSizeOf('made-up-linked', vi.fn())).toEqual({ w: 100, h: 50 });
    assetContentChanged('made-up-linked');
    expect(pictureSizeOf('made-up-linked', vi.fn())).toBeUndefined();
    images[1]!.fail();
    assetContentChanged('made-up-linked');
    pictureSizeOf('made-up-linked', vi.fn());
    images[2]!.load(40, 90);
    expect(pictureSizeOf('made-up-linked', vi.fn())).toEqual({ w: 40, h: 90 });
    expect(images.map((image) => image.src)).toEqual(Array(3).fill('ord://asset/made-up-linked'));
  });

  it('tells who asked of a read whose file changed meanwhile, which then reads the new one', () => {
    const asked = vi.fn();
    pictureSizeOf('made-up-moved', asked);
    assetContentChanged('made-up-moved');
    images[0]!.load(10, 10);
    expect(asked).toHaveBeenCalledTimes(1);
    expect(pictureSizeOf('made-up-moved', vi.fn())).toBeUndefined();
    images[1]!.load(20, 30);
    expect(pictureSizeOf('made-up-moved', vi.fn())).toEqual({ w: 20, h: 30 });
  });
});
