/**
 * The frames of animated pictures when the ones on screen fill the budget: a frame with no room is
 * not asked for again and again (the preview would redraw for ever, even paused).
 */
import { Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { makeGif } from '../../../test-support/images.ts';
import { nextTurn, quietFor } from '../../../test-support/timing.ts';
import { makeMp4 } from '../../../test-support/videos.ts';
import { AssetMedia } from '../src/render/media/asset-media.ts';
import type { MediaNeed, PictureDecoder } from '../src/render/media/asset-media.ts';
import type { VideoBackend } from '../src/render/media/video-clip.ts';
import { fakeCodec } from './fake-video-codec.ts';
import { openMemoryFile } from './media-memory.ts';

const FILE = 'a'.repeat(64);
const OTHER_FILE = 'b'.repeat(64);
const VIDEO = 'c'.repeat(64);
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

/** Twelve key frames of 40 ms, each as many bytes decoded as a frame of the picture. */
const MP4 = makeMp4({
  samples: Array.from({ length: 12 }, () => ({ size: 8, duration: 40, key: true })),
  width: 4,
  height: 2,
});

const VIDEO_BACKEND: VideoBackend = {
  open: async (sha256) => (sha256 === VIDEO ? await openMemoryFile(MP4) : null),
  unsupported: async () => null,
  codec: () => fakeCodec().factory,
  texture: async (frame) => {
    const texture = new Texture();
    Object.defineProperty(texture, 'label', { value: `video ${frame.timestamp}` });
    frame.close();
    return texture;
  },
};

const NO_VIDEO: VideoBackend = {
  open: async () => null,
  unsupported: async () => null,
  codec: () => {
    throw new Error('no video is decoded');
  },
  texture: async () => new Texture(),
};

/** Media that keeps two frames, or `budget` bytes of them, and the frames it decoded, in order. */
function twoFrameMedia(
  budget = () => 2 * FRAME_BYTES,
  videos = NO_VIDEO,
): { media: AssetMedia; decoded: number[] } {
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
  return { media: new AssetMedia(decoder, budget, videos), decoded };
}

/**
 * Clip a of one picture and clip b of another show a frame each, filling the budget, and clip a
 * has asked for a frame with no room; each redraw asks for it again.
 */
async function waitingForRoom(budget?: () => number) {
  const { media, decoded } = twoFrameMedia(budget);
  const picture = media.use(FILE);
  const other = media.use(OTHER_FILE);
  await Promise.all([picture.loaded, other.loaded]);
  picture.textureAt(0, 'a');
  other.textureAt(0, 'b');
  await nextTurn();
  expect([picture.textureAt(0, 'a')?.label, other.textureAt(0, 'b')?.label]).toEqual([
    'frame 0',
    'frame 0',
  ]);
  let redraws = 0;
  media.subscribe(() => {
    redraws++;
    if (redraws < 20) picture.textureAt(200, 'a');
  });
  decoded.length = 0;
  picture.textureAt(200, 'a');
  await nextTurn();
  expect(decoded).toEqual([2]);
  expect(redraws).toBe(0);
  return { media, decoded, picture, other, redraws: () => redraws };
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

  it('ask again when a picture that held frames is closed', async () => {
    const { media, decoded, picture, other, redraws } = await waitingForRoom();
    media.release(other);
    await nextTurn();
    expect(decoded).toEqual([2, 2]);
    expect(redraws()).toBe(2);
    expect(picture.textureAt(200, 'a')?.label).toBe('frame 2');
    media.release(picture);
  });

  it('ask again once when a video is closed, and wait again when it made no room', async () => {
    const { media, decoded, picture, redraws } = await waitingForRoom();
    media.releaseVideo(media.useVideo(VIDEO, true), true);
    await nextTurn();
    expect(decoded).toEqual([2, 2]);
    expect(redraws()).toBe(1);
    expect(picture.textureAt(200, 'a')?.label).toBe('frame 0');
  });

  it('ask again when the budget grows', async () => {
    let budget = 2 * FRAME_BYTES;
    const { media, decoded, picture, redraws } = await waitingForRoom(() => budget);
    budget = 3 * FRAME_BYTES;
    media.trim();
    await nextTurn();
    expect(decoded).toEqual([2, 2]);
    expect(redraws()).toBe(2);
    expect(picture.textureAt(200, 'a')?.label).toBe('frame 2');
  });

  it('ask again when a clip comes to a frame another clip shows, leaving its own', async () => {
    const { media, decoded } = twoFrameMedia(() => 3 * FRAME_BYTES);
    const picture = media.use(FILE);
    const other = media.use(OTHER_FILE);
    await Promise.all([picture.loaded, other.loaded]);
    // Clips a and b show frames 0 and 1 of one picture, clip c frame 0 of the other.
    for (const [shown, time, clip] of [
      [picture, 0, 'a'],
      [picture, 100, 'b'],
      [other, 0, 'c'],
    ] as const) {
      shown.textureAt(time, clip);
      await nextTurn();
      expect(shown.textureAt(time, clip)?.label).toBe(`frame ${time / 100}`);
    }
    let time = 0;
    const redraw = () => {
      picture.textureAt(time, 'a');
      picture.textureAt(100, 'b');
      return other.textureAt(200, 'c');
    };
    let redraws = 0;
    media.subscribe(() => {
      redraws++;
      if (redraws < 20) redraw();
    });
    decoded.length = 0;
    redraw();
    await nextTurn();
    expect(decoded).toEqual([2]);
    expect(redraws).toBe(0);
    time = 100;
    expect(redraw()?.label).toBe('frame 0');
    await quietFor(20);
    expect(decoded).toEqual([2, 2]);
    expect(redraw()?.label).toBe('frame 2');
    expect(redraws).toBeLessThan(5);
  });

  it('redraw once for a change from outside while paused, with the redraws coming later', async () => {
    const { media, decoded } = twoFrameMedia();
    const picture = media.use(FILE);
    const other = media.use(OTHER_FILE);
    await Promise.all([picture.loaded, other.loaded]);
    // Clip a shows frame 0 of one picture, clip c frame 0 of the other, filling the budget.
    picture.textureAt(0, 'a');
    other.textureAt(0, 'c');
    await nextTurn();
    expect([picture.textureAt(0, 'a')?.label, other.textureAt(0, 'c')?.label]).toEqual([
      'frame 0',
      'frame 0',
    ]);
    // Clip c asks for its frame 2, which has no room: it stays on frame 0.
    const redraw = () => [picture.textureAt(0, 'a')?.label, other.textureAt(200, 'c')?.label];
    expect(redraw()).toEqual(['frame 0', 'frame 0']);
    await nextTurn();
    expect(decoded).toEqual([0, 0, 2]);
    expect(redraw()).toEqual(['frame 0', 'frame 0']);
    let redraws = 0;
    media.subscribe(() => {
      redraws++;
      if (redraws < 20) setTimeout(redraw, 0);
    });
    decoded.length = 0;
    media.announce();
    await quietFor(50);
    expect([redraws, decoded.length]).toEqual([1, 0]);
  });

  describe('beside a video', () => {
    const at = (clip: string, time: number): MediaNeed => ({
      clip,
      file: VIDEO,
      loop: false,
      time,
    });

    /**
     * Clip a of the picture shows its frame 0 and clips v1 and v2 of the video frames 0 and 8,
     * with room for `frames` frames in all, and clip a has asked for its frame 2 with no room.
     * `places` is where the video's clips are on each redraw.
     */
    async function beside(places: () => MediaNeed[], frames: number, later = false) {
      const { media, decoded } = twoFrameMedia(() => frames * FRAME_BYTES, VIDEO_BACKEND);
      const picture = media.use(FILE);
      const video = media.useVideo(VIDEO, false);
      await Promise.all([picture.loaded, video.loaded]);
      let time = 0;
      const redraw = () => {
        const shown = places();
        media.onScreen([{ clip: 'a', file: FILE, loop: true, time }, ...shown]);
        for (const place of shown) video.textureAt(place.time, false, place.clip);
        return picture.textureAt(time, 'a');
      };
      for (let tries = 0; tries < 20; tries++) {
        redraw();
        await quietFor(5);
      }
      const label = (clip: string, when: number) => video.textureAt(when, false, clip)?.label;
      expect([redraw()?.label, label('v1', 0), label('v2', 320)]).toEqual([
        'frame 0',
        'video 0',
        'video 8',
      ]);
      expect(media.frameBytes).toBe(frames * FRAME_BYTES);
      let redraws = 0;
      media.subscribe(() => {
        redraws++;
        if (redraws >= 20) return;
        if (later) setTimeout(redraw, 0);
        else redraw();
      });
      decoded.length = 0;
      time = 200;
      redraw();
      await quietFor(20);
      expect(decoded).toEqual([2]);
      expect(redraws).toBe(0);
      return { media, decoded, redraw, redraws: () => redraws };
    }

    it('ask again when a clip of the video leaves the screen', async () => {
      let places = [at('v1', 0), at('v2', 320)];
      const { decoded, redraw, redraws } = await beside(() => places, 3);
      places = [at('v1', 0)];
      redraw();
      await quietFor(20);
      expect(decoded).toEqual([2, 2]);
      expect(redraw()?.label).toBe('frame 2');
      expect(redraws()).toBeLessThan(5);
    });

    it('ask again when a clip of the video comes to a frame it kept, leaving its own', async () => {
      // The fourth frame the budget holds is frame 11, decoded ahead for clip v2.
      let second = 320;
      const { decoded, redraw, redraws } = await beside(() => [at('v1', 0), at('v2', second)], 4);
      second = 440;
      redraw();
      await quietFor(20);
      expect(decoded).toEqual([2, 2]);
      expect(redraw()?.label).toBe('frame 2');
      expect(redraws()).toBeLessThan(5);
    });

    it('redraw once for a change from outside while paused, with the redraws coming later', async () => {
      const { media, decoded, redraws } = await beside(() => [at('v1', 0), at('v2', 320)], 3, true);
      decoded.length = 0;
      media.announce();
      await quietFor(50);
      expect([redraws(), decoded.length]).toEqual([1, 0]);
    });
  });

  it('ask again when an export lets go of the frames it drew', async () => {
    const { media, decoded } = twoFrameMedia();
    const picture = media.use(FILE);
    await picture.loaded;
    picture.textureAt(0, 'a');
    await nextTurn();
    expect(picture.textureAt(0, 'a')?.label).toBe('frame 0');
    const release = await media.load([{ sha256: FILE, type: 'gif', name: 'Spinner.gif' }]);
    await media.prepare([{ clip: '', file: FILE, loop: true, time: 100 }]);
    let redraws = 0;
    media.subscribe(() => {
      redraws++;
      if (redraws < 20) picture.textureAt(200, 'a');
    });
    decoded.length = 0;
    expect(picture.textureAt(200, 'a')?.label).toBe('frame 0');
    await nextTurn();
    expect(decoded).toEqual([2]);
    release();
    await quietFor(20);
    expect(decoded).toEqual([2, 2]);
    expect(picture.textureAt(200, 'a')?.label).toBe('frame 2');
    expect(redraws).toBeLessThan(5);
  });
});
