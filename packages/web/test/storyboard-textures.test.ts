/**
 * The storyboard's pictures: what they hold is reported to the media memory, and letting them go
 * gives every texture and the reservation back, also for a picture still loading at that moment;
 * a frame known not to fit is refused before anything is loaded, the latest frame's pictures stay
 * while another frame's load, and one file named in two ways is held once.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  made: [] as { url: string; destroyed: boolean }[],
  waiting: new Map<string, () => void>(),
}));

vi.mock('../src/render/skin-textures.ts', () => ({
  // A 16 x 16 picture (1 KiB); a URL that ends in "slow" waits until it is let through.
  loadImageTexture: async (url: string) => {
    if (url.endsWith('slow'))
      await new Promise<void>((resolve) => hoisted.waiting.set(url, resolve));
    const entry = { url, destroyed: false };
    hoisted.made.push(entry);
    return { entry, source: { pixelWidth: 16, pixelHeight: 16 } };
  },
  destroyImageTexture: (texture: { entry: { destroyed: boolean } }) => {
    texture.entry.destroyed = true;
  },
}));

const { mediaMemory } = await import('../src/render/media/media-memory.ts');
const { StoryboardMemoryError, StoryboardTextures } =
  await import('../src/render/storyboard/storyboard-textures.ts');

beforeEach(() => {
  hoisted.made.length = 0;
  hoisted.waiting.clear();
});

describe('StoryboardTextures', () => {
  it('reports what it holds and gives it all back when it is let go of', async () => {
    const before = mediaMemory.reserved;
    const textures = new StoryboardTextures((path) => `set/${path}`);
    await textures.prepare(new Set(['a.png', 'b.png']));
    expect(mediaMemory.reserved - before).toBe(2 * 16 * 16 * 4);
    textures.destroy();
    expect(mediaMemory.reserved).toBe(before);
    expect(hoisted.made.every((entry) => entry.destroyed)).toBe(true);
  });

  it('lets go of a picture that comes after it was let go of, and reserves nothing for it', async () => {
    const before = mediaMemory.reserved;
    const textures = new StoryboardTextures((path) => `set/${path}`);
    const preparing = textures.prepare(new Set(['slow']));
    textures.destroy();
    hoisted.waiting.get('set/slow')!();
    await preparing;
    expect(hoisted.made).toMatchObject([{ url: 'set/slow', destroyed: true }]);
    expect(textures.texture('slow')).toBeNull();
    expect(mediaMemory.reserved).toBe(before);
  });

  it('refuses a frame whose pictures do not fit half of the memory limit, and says so', async () => {
    const limit = mediaMemory.limit;
    // Room for one 1 KiB picture: a frame of two does not fit.
    mediaMemory.setLimit(2 * 16 * 16 * 4 + 1);
    const textures = new StoryboardTextures((path) => `set/${path}`);
    try {
      await expect(textures.prepare(new Set(['a.png', 'b.png']))).rejects.toBeInstanceOf(
        StoryboardMemoryError,
      );
      expect(textures.problem).toMatch(/memory limit/);
      await textures.prepare(new Set(['a.png']));
      expect(textures.problem).toBeNull();
    } finally {
      textures.destroy();
      mediaMemory.setLimit(limit);
    }
  });

  it('refuses a frame known not to fit before loading any of it again', async () => {
    const limit = mediaMemory.limit;
    mediaMemory.setLimit(2 * 16 * 16 * 4 + 1);
    const textures = new StoryboardTextures((path) => `set/${path}`);
    try {
      await textures.prepare(new Set(['a.png']));
      // Room is made for b by letting a go: both sizes are known now.
      await textures.prepare(new Set(['b.png']));
      expect(textures.texture('a.png')).toBeNull();
      const loaded = hoisted.made.length;
      await expect(textures.prepare(new Set(['a.png', 'b.png']))).rejects.toBeInstanceOf(
        StoryboardMemoryError,
      );
      expect(hoisted.made.length).toBe(loaded);
    } finally {
      textures.destroy();
      mediaMemory.setLimit(limit);
    }
  });

  it('keeps the latest frame’s pictures while an earlier frame’s picture is still loading', async () => {
    const limit = mediaMemory.limit;
    mediaMemory.setLimit(2 * 16 * 16 * 4 + 1);
    const textures = new StoryboardTextures((path) => `set/${path}`);
    try {
      const earlier = textures.prepare(new Set(['slow']));
      await textures.prepare(new Set(['b.png']));
      hoisted.waiting.get('set/slow')!();
      await earlier;
      expect(textures.texture('b.png')).not.toBeNull();
      expect(textures.texture('slow')).not.toBeNull();
    } finally {
      textures.destroy();
      mediaMemory.setLimit(limit);
    }
  });

  it('holds one file named in two ways once', async () => {
    const textures = new StoryboardTextures((path) => `set/${path}`);
    await textures.prepare(new Set(['SB/Star.png', 'sb\\star.PNG']));
    expect(hoisted.made).toHaveLength(1);
    expect(textures.texture('sb/star.png')).not.toBeNull();
    expect(textures.bytes).toBe(16 * 16 * 4);
    textures.destroy();
  });
});
