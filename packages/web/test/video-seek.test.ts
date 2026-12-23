// What a video shows in the player around a seek, frame by frame: the decoder works only when a
// test lets it, so that the clock can be anywhere while a frame is on its way.
import { Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { nextTurn } from '../../../test-support/timing.ts';
import { makeMp4 } from '../../../test-support/videos.ts';
import { AssetMedia } from '../src/render/media/asset-media.ts';
import type { PictureDecoder } from '../src/render/media/asset-media.ts';
import type { VideoClip } from '../src/render/media/video-clip.ts';
import { handCodec } from './hand-video-codec.ts';
import { openMemoryFile } from './media-memory.ts';
import { needs } from './media-needs.ts';

const FRAME_MS = 20;
const FRAMES = 1000;
/** A key frame every four seconds. */
const GROUP = 200;
/** How many frames the decoder gives while a picture is made of one. */
const PICTURE_TURNS = 3;
const HASH = 'e'.repeat(64);

const FILE = makeMp4({
  samples: Array.from({ length: FRAMES }, (_, i) => ({
    size: 8,
    duration: FRAME_MS,
    offset: 0,
    key: i % GROUP === 0,
  })),
  width: 16,
  height: 8,
});

const NO_PICTURES: PictureDecoder = {
  fetch: async () => null,
  still: async () => Texture.EMPTY,
  animation: async () => ({ count: 0, frame: async () => Texture.EMPTY, close: () => {} }),
};

const timeOf = (frame: number): number => frame * FRAME_MS + 5;

async function openPlayer() {
  const codec = handCodec();
  const media = new AssetMedia(NO_PICTURES, 1024 * 1024, {
    open: () => openMemoryFile(FILE),
    unsupported: async () => null,
    codec: () => codec.factory,
    texture: async (frame) => {
      const texture = new Texture({ label: String(frame.timestamp) });
      frame.close();
      for (let turn = 0; turn < PICTURE_TURNS; turn++) await nextTurn();
      return texture;
    },
  });
  const video: VideoClip = media.useVideo(HASH, false);
  await video.loaded;
  await video.warm([0], false);
  /** The frame shown with the clock at `frame`; null for none. */
  const ask = (frame: number): number | null => {
    const texture = video.textureAt(timeOf(frame), false);
    return texture === null ? null : Number(texture.label);
  };
  /** The clock plays on from `from` to `to` while nothing is decoded. */
  const playOn = (from: number, to: number): void => {
    for (let frame = from; frame < to; frame += 50) ask(frame);
    ask(to);
  };
  /** Decodes chunks with the clock at `clock` until `done`; how many were decoded, and what was shown. */
  const decodeUntil = async (clock: () => number, done: (shown: number | null) => boolean) => {
    const seen: (number | null)[] = [];
    const before = codec.decoded.length;
    for (let turn = 0; turn < 3000; turn++) {
      const shown = ask(clock());
      if (seen.at(-1) !== shown) seen.push(shown);
      if (done(shown)) return { seen, decoded: codec.decoded.length - before };
      codec.step();
      await nextTurn();
    }
    throw new Error(`Not there after 3000 turns; shown: ${seen.join(', ')}`);
  };
  const close = async (): Promise<void> => {
    media.releaseVideo(video, false);
    while (codec.step()) await nextTurn();
    await nextTurn();
  };
  return { codec, media, ask, playOn, decodeUntil, close };
}

describe('a video in the player after a seek', () => {
  it('shows the first frame of the new time although the clock has passed the frame it stood on', async () => {
    const { ask, decodeUntil, close } = await openPlayer();
    await decodeUntil(
      () => 450,
      (shown) => shown === 450,
    );
    expect(ask(390)).toBe(450);
    await nextTurn();
    // The clock is past frame 450, and the few decoded after it, by the time frame 390 is.
    const { seen } = await decodeUntil(
      () => 480,
      (shown) => shown !== 450,
    );
    expect(seen).toEqual([450, 390]);
    await close();
  });

  it('stops the decode of the time before, whose frames are never shown', async () => {
    const { codec, ask, decodeUntil, close } = await openPlayer();
    // Frame 190 is far from its key frame; the seek comes when a few frames are decoded.
    ask(190);
    for (let i = 0; i < 10; i++) {
      codec.step();
      await nextTurn();
    }
    const { seen, decoded } = await decodeUntil(
      () => 410,
      (shown) => shown === 410,
    );
    expect(seen).toEqual([null, 410]);
    // Frames 400 to 410, and none of those left before 190.
    expect(decoded).toBeLessThanOrEqual(12 + PICTURE_TURNS);
    await close();
    expect(codec.open.size).toBe(0);
  });

  it('goes on with the run under way when the new time is further on in it', async () => {
    const { codec, ask, decodeUntil, close } = await openPlayer();
    ask(190);
    for (let i = 0; i < 50; i++) {
      codec.step();
      await nextTurn();
    }
    await decodeUntil(
      () => 150,
      (shown) => shown === 150,
    );
    expect(codec.resets).toBe(0);
    expect(new Set(codec.decoded).size).toBe(codec.decoded.length);
    await close();
  });

  it('keeps no queue of decodes through a drag of the playhead', async () => {
    const { ask, decodeUntil, close } = await openPlayer();
    for (const frame of [950, 820, 700, 530, 390, 250]) {
      ask(frame);
      await nextTurn();
    }
    const { decoded } = await decodeUntil(
      () => 20,
      (shown) => shown === 20,
    );
    expect(decoded).toBeLessThanOrEqual(22 + PICTURE_TURNS);
    await close();
  });

  it('goes to the last key frame before the clock when it is far behind, not through every frame', async () => {
    const { codec, playOn, decodeUntil, close } = await openPlayer();
    // The clock is far on by the time the frame of the seek is there.
    playOn(150, 390);
    const first = await decodeUntil(
      () => 390,
      (shown) => shown !== null,
    );
    expect(first.seen).toEqual([null, 150]);
    const { decoded } = await decodeUntil(
      () => 405,
      (shown) => shown === 400,
    );
    expect(decoded).toBeLessThanOrEqual(12 + PICTURE_TURNS);
    expect(codec.decoded).not.toContain(300);
    await close();
  });

  it('shows frames on the way when it is far behind with no key frame before the clock', async () => {
    const { codec, playOn, decodeUntil, close } = await openPlayer();
    playOn(10, 150);
    // The decoder gives four frames in the time the clock goes one on.
    let clock = 150;
    const { seen } = await decodeUntil(
      () => {
        clock += 0.25;
        return Math.floor(clock);
      },
      (shown) => shown === Math.floor(clock),
    );
    expect(seen.slice(0, 2)).toEqual([null, 10]);
    // No picture stands for more than a step's frames, and no frame is decoded twice.
    const gaps = seen.slice(2).map((shown, i) => shown! - seen[i + 1]!);
    expect(Math.min(...gaps)).toBeGreaterThan(0);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(10);
    expect(new Set(codec.decoded).size).toBe(codec.decoded.length);
    await close();
  });

  it('decodes the frames of two clips that show the file at once, neither stopping the other', async () => {
    const { ask, codec, close } = await openPlayer();
    const shown = new Set<number | null>();
    for (let turn = 0; turn < 600 && !(shown.has(100) && shown.has(900)); turn++) {
      shown.add(ask(100));
      shown.add(ask(900));
      codec.step();
      await nextTurn();
    }
    expect([...shown]).toEqual(expect.arrayContaining([100, 900]));
    await close();
  });

  it('gives way to an exact frame asked for elsewhere, and still gets its own', async () => {
    const { media, codec, ask, decodeUntil, close } = await openPlayer();
    ask(190);
    codec.step();
    await nextTurn();
    let ready = false;
    const exact = media.prepare(needs(HASH, [timeOf(405)])).then(() => {
      ready = true;
    });
    const before = codec.decoded.length;
    while (!ready && codec.decoded.length - before < 300) {
      codec.step();
      await nextTurn();
    }
    await exact;
    expect(codec.decoded.length - before).toBeLessThanOrEqual(8 + PICTURE_TURNS);
    await decodeUntil(
      () => 190,
      (shown) => shown === 190,
    );
    await close();
    expect(codec.open.size).toBe(0);
  });

  it('holds no more decoded frames open than one at a time', async () => {
    const { codec, ask, close } = await openPlayer();
    for (const frame of [100, 700, 300, 310, 5]) {
      for (let i = 0; i < 20; i++) {
        ask(frame + i);
        codec.step();
        expect(codec.open.size).toBeLessThanOrEqual(1);
        await nextTurn();
      }
    }
    await close();
    expect(codec.open.size).toBe(0);
  });
});
