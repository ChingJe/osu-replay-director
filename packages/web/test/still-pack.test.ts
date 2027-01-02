/**
 * `StillPack` without a GPU: the size limit, a renderer that fails to start or loses its
 * context, a draw that fails not stalling the next ones, what is released after a draw, and a
 * request that is no longer wanted when its turn comes. Pixi and the pack renderer are fakes
 * that count what is made and let go of; that real pixels are right is checked on a real
 * renderer (`scene-packs.e2e.ts`).
 */
import { mediaMemory } from '../src/render/media/media-memory.ts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fakes = vi.hoisted(() => ({
  renderers: [] as { destroyed: boolean; lost: boolean }[],
  textures: [] as { destroyed: boolean }[],
  painters: [] as { destroyed: boolean }[],
  /** What the painters were told of the frame they draw in. */
  layouts: [] as number[],
  /** How many renderers' `init` still fails. */
  initFailures: 0,
  inits: 0,
  /** How many textures `create` still fails to make. */
  textureFailures: 0,
  /** Why the painters' frame shows nothing of the pack; null: it draws. */
  painterFailure: null as { styleId: string; reason: string } | null,
}));

vi.mock('pixi.js', () => {
  class Container {
    scale = { set: () => {} };
    addChild(): void {}
    removeChildren(): void {}
    destroy(): void {}
  }
  class WebGLRenderer {
    readonly state = { destroyed: false, lost: false };
    readonly gl = { isContextLost: () => this.state.lost };
    constructor() {
      fakes.renderers.push(this.state);
    }
    init(): Promise<void> {
      fakes.inits++;
      if (fakes.initFailures > 0) {
        fakes.initFailures--;
        return Promise.reject(new Error('no WebGL'));
      }
      return Promise.resolve();
    }
    render(): void {}
    destroy(): void {
      this.state.destroyed = true;
    }
  }
  const RenderTexture = {
    create: () => {
      if (fakes.textureFailures > 0) {
        fakes.textureFailures--;
        throw new Error('no texture');
      }
      const texture = { destroyed: false, destroy: () => (texture.destroyed = true) };
      fakes.textures.push(texture);
      return texture;
    },
  };
  return { Container, WebGLRenderer, RenderTexture };
});

vi.mock('../src/render/text-canvas.ts', () => ({ useSoftwareTextCanvases: () => {} }));
vi.mock('../src/render/straight-canvas.ts', () => ({ straightCanvas: () => ({}) }));

vi.mock('../src/render/pack/pack-renderer.ts', () => ({
  PackRenderer: class {
    readonly state = { destroyed: false };
    readonly ready = Promise.resolve();
    readonly display = {};
    constructor() {
      fakes.painters.push(this.state);
    }
    resize(): void {}
    layout(resolution: number): void {
      fakes.layouts.push(resolution);
    }
    frame(): void {}
    get failure() {
      return fakes.painterFailure;
    }
    destroy(): void {
      this.state.destroyed = true;
    }
  },
}));

const { STILL_MAX, StillPack } = await import('../src/render/pack/still-pack.ts');
type Request = Parameters<InstanceType<typeof StillPack>['paint']>[0];

const target = { drawImage: vi.fn() } as unknown as CanvasRenderingContext2D;

function request(change: Partial<Request> = {}): Request {
  return {
    pack: {
      manifest: { id: 'example:results.plain', box: { width: 1920, height: 1080 } },
      sha256: 'a'.repeat(64),
    },
    options: {},
    theme: {},
    pictures: { identity: 'none', of: () => null },
    fill: () => {},
    inputs: { time: 0 },
    size: { width: 320, height: 180 },
    ...change,
  } as unknown as Request;
}

let bitmaps: { closed: boolean; close: () => void; width: number; height: number }[] = [];
/** The size of the bitmaps the fake makes. */
let bitmapSize = { width: 320, height: 180 };
let bitmapFailures = 0;

beforeEach(() => {
  vi.mocked(target.drawImage).mockClear();
  fakes.renderers.length = 0;
  fakes.textures.length = 0;
  fakes.painters.length = 0;
  fakes.layouts.length = 0;
  fakes.initFailures = 0;
  fakes.inits = 0;
  fakes.textureFailures = 0;
  fakes.painterFailure = null;
  bitmaps = [];
  bitmapFailures = 0;
  bitmapSize = { width: 320, height: 180 };
  vi.stubGlobal('createImageBitmap', () => {
    if (bitmapFailures > 0) {
      bitmapFailures--;
      return Promise.reject(new Error('no bitmap'));
    }
    const bitmap = { ...bitmapSize, closed: false, close: () => (bitmap.closed = true) };
    bitmaps.push(bitmap);
    return Promise.resolve(bitmap);
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the size of a still picture', () => {
  it('is refused outside 1×1 to the largest, before anything is made', async () => {
    const still = new StillPack();
    const sizes = [
      { width: 0, height: 180 },
      { width: 0.5, height: 180 },
      { width: Number.NaN, height: 180 },
      { width: 320, height: Number.NaN },
      { width: STILL_MAX.width + 1, height: 180 },
      { width: 320, height: STILL_MAX.height + 1 },
      { width: Number.POSITIVE_INFINITY, height: 180 },
    ];
    for (const size of sizes) {
      await expect(still.paint(request({ size }), target)).rejects.toBeInstanceOf(RangeError);
    }
    expect(fakes.inits).toBe(0);
    await still.paint(request({ size: { ...STILL_MAX } }), target);
    expect(fakes.textures).toHaveLength(1);
  });
});

describe('the scale of a still picture', () => {
  const sized = (box: { width: number; height: number }, size: Request['size']): Request => {
    const base = request();
    return {
      ...base,
      pack: { ...base.pack, manifest: { ...base.pack.manifest, box } },
      size,
    } as unknown as Request;
  };

  it('tells the painter how many pixels a pixel of the pack is, whatever the pack’s box is', async () => {
    const still = new StillPack();
    // A pack made for 1920 × 1080 drawn at 320 × 180 is at a sixth of the reference frame.
    await still.paint(sized({ width: 1920, height: 1080 }, { width: 320, height: 180 }), target);
    // A thumbnail's pack is 1280 × 720: drawn at its own size a pixel of it is one pixel.
    await still.paint(sized({ width: 1280, height: 720 }, { width: 1280, height: 720 }), target);
    // And at three times its size, three.
    await still.paint(sized({ width: 1280, height: 720 }, { width: 3840, height: 2160 }), target);
    // The scale is the picture's width over the box's: a taller picture is not a larger scale.
    await still.paint(sized({ width: 1280, height: 720 }, { width: 2560, height: 1000 }), target);
    expect(fakes.layouts).toEqual([1 / 6, 1, 3, 2]);
  });
});

describe('the renderer of the pictures', () => {
  it('is made again for the next request when it could not start, warning once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    fakes.initFailures = 2;
    const still = new StillPack();
    await expect(still.paint(request({ inputs: { time: 1 } }), target)).rejects.toThrow('no WebGL');
    await expect(still.paint(request({ inputs: { time: 2 } }), target)).rejects.toThrow('no WebGL');
    expect(warn).toHaveBeenCalledTimes(1);
    await still.paint(request({ inputs: { time: 3 } }), target);
    expect(fakes.inits).toBe(3);
    expect(target.drawImage).toHaveBeenCalledTimes(1);
    // Started: a later failure is warned about again.
    fakes.renderers[2]!.lost = true;
    fakes.initFailures = 1;
    await expect(still.paint(request({ inputs: { time: 4 } }), target)).rejects.toThrow();
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('is made again when its context is lost, and the lost one is let go of', async () => {
    const still = new StillPack();
    await still.paint(request({ inputs: { time: 1 } }), target);
    await still.paint(request({ inputs: { time: 2 } }), target);
    expect(fakes.renderers).toHaveLength(1);
    fakes.renderers[0]!.lost = true;
    await still.paint(request({ inputs: { time: 3 } }), target);
    expect(fakes.renderers).toHaveLength(2);
    expect(fakes.renderers[0]!.destroyed).toBe(true);
    expect(fakes.renderers[1]!.destroyed).toBe(false);
  });
});

describe('drawing one after another', () => {
  it('goes on after a draw that failed, and lets go of what the failed draw made', async () => {
    const still = new StillPack();
    bitmapFailures = 1;
    const failing = still.paint(request({ inputs: { time: 1 } }), target);
    const next = still.paint(request({ inputs: { time: 2 } }), target);
    await expect(failing).rejects.toThrow('no bitmap');
    await next;
    expect(fakes.textures).toHaveLength(2);
    expect(fakes.textures.every((texture) => texture.destroyed)).toBe(true);
    expect(fakes.painters.every((painter) => painter.destroyed)).toBe(true);
    expect(bitmaps).toHaveLength(1);
  });

  it('lets go of the painter when its texture cannot be made', async () => {
    const still = new StillPack();
    fakes.textureFailures = 1;
    await expect(still.paint(request({ inputs: { time: 1 } }), target)).rejects.toThrow(
      'no texture',
    );
    await still.paint(request({ inputs: { time: 2 } }), target);
    expect(fakes.painters).toHaveLength(2);
    expect(fakes.painters.every((painter) => painter.destroyed)).toBe(true);
  });

  it('lets go of the texture and the painter of every draw, and of the pictures it no longer keeps', async () => {
    const still = new StillPack();
    for (let i = 0; i < 70; i++) await still.paint(request({ inputs: { time: i } }), target);
    expect(fakes.textures).toHaveLength(70);
    expect(fakes.textures.every((texture) => texture.destroyed)).toBe(true);
    expect(fakes.painters.every((painter) => painter.destroyed)).toBe(true);
    // 64 are kept: the 6 oldest were closed.
    expect(bitmaps.filter((bitmap) => bitmap.closed)).toHaveLength(6);
    expect(bitmaps.slice(0, 6).every((bitmap) => bitmap.closed)).toBe(true);
  });

  it('keeps pictures within a number of bytes: a run of large ones is not all kept', async () => {
    const still = new StillPack();
    bitmapSize = { ...STILL_MAX };
    for (let i = 0; i < 10; i++) {
      await still.paint(request({ inputs: { time: i }, size: { ...STILL_MAX } }), target);
    }
    // The budget is 1/16 of the media memory (96 MiB) and holds 3 of 31.6 MiB: the 7 oldest were
    // closed, and the newest is open.
    expect(bitmaps.filter((bitmap) => bitmap.closed)).toHaveLength(7);
    expect(bitmaps[9]!.closed).toBe(false);
  });

  it('lets go of pictures at once when the media memory limit is lowered', async () => {
    const before = mediaMemory.limit;
    try {
      const still = new StillPack();
      bitmapSize = { ...STILL_MAX };
      for (let i = 0; i < 3; i++) {
        await still.paint(request({ inputs: { time: i }, size: { ...STILL_MAX } }), target);
      }
      expect(bitmaps.filter((bitmap) => bitmap.closed)).toHaveLength(0);
      mediaMemory.setLimit(before / 2);
      // 48 MiB holds 1: the two oldest went with no further draw.
      expect(bitmaps.filter((bitmap) => bitmap.closed)).toHaveLength(2);
      expect(bitmaps[0]!.closed).toBe(true);
      expect(bitmaps[1]!.closed).toBe(true);
      expect(bitmaps[2]!.closed).toBe(false);
    } finally {
      mediaMemory.setLimit(before);
    }
  });

  it('draws a picture it has from its cache, without drawing it again', async () => {
    const still = new StillPack();
    await still.paint(request(), target);
    await still.paint(request(), target);
    expect(fakes.textures).toHaveLength(1);
  });

  it('draws nothing for a request that is not wanted when its turn comes', async () => {
    const still = new StillPack();
    let wanted = true;
    const first = still.paint(request({ inputs: { time: 1 } }), target);
    const stale = still.paint(request({ inputs: { time: 2 } }), target, () => wanted);
    const last = still.paint(request({ inputs: { time: 3 } }), target);
    // The second is dropped when its turn comes: it is no longer wanted.
    wanted = false;
    await Promise.all([first, stale, last]);
    expect(fakes.textures).toHaveLength(2);
    expect(target.drawImage).toHaveBeenCalledTimes(2);
  });

  it('paints nothing when the request is superseded while its picture is cached or being drawn', async () => {
    const still = new StillPack();
    await still.paint(request(), target);
    vi.mocked(target.drawImage).mockClear();
    // A cache hit comes back at once, but the caller no longer wants it by the time it does.
    let wanted = true;
    const hit = still.paint(request(), target, () => wanted);
    wanted = false;
    await hit;
    expect(target.drawImage).not.toHaveBeenCalled();
    // A picture drawn for a request that was wanted at its turn and was superseded meanwhile.
    let turn = 0;
    await still.paint(request({ inputs: { time: 9 } }), target, () => turn++ === 0);
    expect(fakes.textures).toHaveLength(2);
    expect(target.drawImage).not.toHaveBeenCalled();
  });
});

describe('a picture whose pack could not be drawn', () => {
  it('says why, also when it comes from the cache', async () => {
    const stills = new StillPack();
    const sound = (await stills.picture(request()))!;
    expect(stills.failureOf(sound)).toBeNull();
    fakes.painterFailure = { styleId: 'example:results.plain', reason: 'it is too much' };
    const heavy = request({ inputs: { time: 1 } } as never);
    const picture = (await stills.picture(heavy))!;
    fakes.painterFailure = null;
    expect(await stills.picture(heavy)).toBe(picture);
    expect(stills.failureOf(picture)).toEqual({
      styleId: 'example:results.plain',
      reason: 'it is too much',
    });
  });
});
