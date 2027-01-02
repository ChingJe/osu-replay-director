/**
 * The frames of animated pictures when the ones on screen fill the budget: a frame with no room is
 * not asked for again and again (the preview would redraw for ever, even paused).
 */
import { Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { makeGif } from '../../../test-support/images.ts';
import { nextTurn } from '../../../test-support/timing.ts';
import { AssetMedia } from '../src/render/media/asset-media.ts';
import type { PictureDecoder } from '../src/render/media/asset-media.ts';

const FILE = 'a'.repeat(64);
const RED = [255, 0, 0, 255] as const;
/** Five frames of 100 ms, for ever; a decoded frame is 4 × 2 × 4 bytes. */
const GIF = makeGif(
  4,
  2,
  [RED, RED, RED, RED],
  [0, 1, 2, 3, 4].map((colour) => ({ pixels: () => colour, delayMs: 100 })),
  0,
);
const FRAME_BYTES = 4 * 2 * 4;

/** Media that keeps two frames, and the frames it decoded, in order. */
function twoFrameMedia(): { media: AssetMedia; decoded: number[] } {
  const decoded: number[] = [];
  const decoder: PictureDecoder = {
    fetch: async () => GIF,
    still: async () => new Texture(),
    animation: async (_bytes, info) => ({
      count: info.frames,
      frame: async (index) => {
        decoded.push(index);
        const texture = new Texture();
        Object.defineProperty(texture, 'label', { value: `frame ${index}` });
        return texture;
      },
      close: () => {},
    }),
  };
  return { media: new AssetMedia(decoder, () => 2 * FRAME_BYTES), decoded };
}

describe('animated pictures whose frames on screen fill the budget', () => {
  it('ask for a frame with no room once, and again when the time changes or room is made', async () => {
    const { media, decoded } = twoFrameMedia();
    const picture = media.use(FILE);
    await picture.loaded;
    // Two clips show frames 0 and 1: the budget is full of frames on screen.
    for (const [time, clip] of [
      [0, 'a'],
      [100, 'b'],
    ] as const) {
      picture.textureAt(time, clip);
      await nextTurn();
      expect(picture.textureAt(time, clip)?.label).toBe(`frame ${time / 100}`);
    }
    // A redraw asks again for what it lacks, as the preview does on each change.
    let redraws = 0;
    let time = 200;
    media.subscribe(() => {
      redraws++;
      if (redraws < 20) picture.textureAt(time, 'a');
    });
    decoded.length = 0;
    expect(picture.textureAt(time, 'a')?.label).toBe('frame 0');
    await nextTurn();
    expect(decoded).toEqual([2]);
    expect(redraws).toBe(0);
    // Drawn again at that time: nothing new is asked for.
    picture.textureAt(time, 'a');
    await nextTurn();
    expect(decoded).toEqual([2]);
    // Another time: asked for once more.
    time = 300;
    picture.textureAt(time, 'a');
    await nextTurn();
    expect(decoded).toEqual([2, 3]);
    expect(redraws).toBe(0);
    // Clip b leaves the screen: its frame may go, so clip a is drawn again and gets its own.
    media.onScreen([{ clip: 'a', file: FILE, loop: true, time }]);
    await nextTurn();
    expect(decoded).toEqual([2, 3, 3]);
    expect(redraws).toBe(2);
    expect(picture.textureAt(time, 'a')?.label).toBe('frame 3');
    media.release(picture);
  });
});
