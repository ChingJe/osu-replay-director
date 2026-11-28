/**
 * The frames the studio looks at outside the player (`SourceFrames`): the key frame before a time
 * for thumbnails, the frame of a time, one decoder per lane, a request that replaces the one
 * before it, and a cache of bitmaps that lets the oldest go. A fake decoder stands for WebCodecs.
 */
import { describe, expect, it } from 'vitest';
import { makeMp4 } from '../../../test-support/videos.ts';
import type { Mp4Sample } from '../../../test-support/videos.ts';
import { SourceFrameCancelled, SourceFrames } from '../src/render/media/source-frames.ts';
import type { MakeBitmap } from '../src/render/media/source-frames.ts';
import type { VideoBackend } from '../src/render/media/video-clip.ts';
import { nextTurn, until, untilTurns } from '../../../test-support/timing.ts';
import { fakeCodec } from './fake-video-codec.ts';
import { openMemoryFile } from './media-memory.ts';

/** Twelve frames of 40 ms in groups of four (I P B B in decode order), keys at frames 0, 4 and 8. */
function samples(): Mp4Sample[] {
  const out: Mp4Sample[] = [];
  for (let group = 0; group < 3; group++) {
    out.push({ size: 8, duration: 40, offset: 40, key: true });
    out.push({ size: 8, duration: 40, offset: 120, key: false });
    out.push({ size: 8, duration: 40, offset: 0, key: false });
    out.push({ size: 8, duration: 40, offset: 0, key: false });
  }
  return out;
}

const FILE = makeMp4({ samples: samples(), edit: { start: 40 }, width: 16, height: 8 });
const HASH = 'e'.repeat(64);

interface FakeBitmap {
  readonly label: number;
  readonly width: number;
  readonly height: number;
  closed: boolean;
  close(): void;
}

/** A `SourceFrames` over the fake decoder, whose bitmaps say which frame they are and how they were asked for. */
async function open(
  options: {
    budget?: number;
    unsupported?: string | null;
    /** Making a bitmap takes a turn of the event loop, so that others can run meanwhile. */
    slowBitmap?: boolean;
    onBitmap?: () => void;
  } = {},
) {
  const codec = fakeCodec();
  const made: { bitmap: FakeBitmap; resize: unknown }[] = [];
  const backend: VideoBackend = {
    open: async (sha256) => (sha256 === HASH ? await openMemoryFile(FILE) : null),
    unsupported: async () => options.unsupported ?? null,
    codec: () => codec.factory,
    texture: async () => {
      throw new Error('Not used.');
    },
  };
  const makeBitmap: MakeBitmap = async (frame, resize) => {
    options.onBitmap?.();
    if (options.slowBitmap) await nextTurn();
    const bitmap: FakeBitmap = {
      label: frame.timestamp,
      width: 16,
      height: 8,
      closed: false,
      close() {
        this.closed = true;
      },
    };
    made.push({ bitmap, resize });
    return bitmap as unknown as ImageBitmap;
  };
  const frames = await SourceFrames.open(HASH, {
    backend,
    makeBitmap,
    ...(options.budget === undefined ? {} : { budget: options.budget }),
  });
  if (typeof frames === 'string') throw new Error(frames);
  return { frames, codec, made };
}

describe('SourceFrames', () => {
  it('says why a video cannot be opened', async () => {
    const backend: VideoBackend = {
      open: async () => null,
      unsupported: async () => null,
      codec: () => fakeCodec().factory,
      texture: async () => {
        throw new Error('Not used.');
      },
    };
    expect(await SourceFrames.open('0'.repeat(64), { backend })).toBe(
      'The video is not in the library.',
    );
    const { frames } = await open();
    frames.close();
    const refused = await open({ unsupported: 'This computer cannot decode the video.' }).catch(
      (error: Error) => error.message,
    );
    expect(refused).toBe('This computer cannot decode the video.');
  });

  it('gives the key frame before a time, scaled to the height asked for', async () => {
    const { frames, made } = await open();
    // 200 ms is frame 5, in the group whose key frame is frame 4.
    const frame = await frames.keyFrameAt(200, 48);
    expect(frame).toMatchObject({ index: 4, exact: false });
    expect((frame.bitmap as unknown as FakeBitmap).label).toBe(4);
    expect(made[0]!.resize).toEqual({ height: 48 });
    // A time inside the same group is the same key frame, from the cache.
    expect((await frames.keyFrameAt(180, 48)).bitmap).toBe(frame.bitmap);
    expect(made).toHaveLength(1);
    // Another height is another picture.
    expect((await frames.keyFrameAt(200, 24)).bitmap).not.toBe(frame.bitmap);
    // Before the start and past the end: the first and the last group.
    expect((await frames.keyFrameAt(-50, 48)).index).toBe(0);
    expect((await frames.keyFrameAt(99_000, 48)).index).toBe(8);
    frames.close();
  });

  it('gives the frame a time falls in, decoding it once', async () => {
    const { frames, codec, made } = await open();
    const frame = await frames.exactAt(200);
    expect(frame).toMatchObject({ index: 5, exact: true, width: 16, height: 8 });
    expect((frame.bitmap as unknown as FakeBitmap).label).toBe(5);
    expect(made[0]!.resize).toBeNull();
    const fed = codec.fed.length;
    expect((await frames.exactAt(210)).bitmap).toBe(frame.bitmap);
    expect(codec.fed.length).toBe(fed);
    // Stepping on to the next frame goes on feeding where the last stopped.
    expect(await frames.exactAt(240)).toMatchObject({ index: 6 });
    expect(codec.open).toBe(0);
    frames.close();
  });

  it('keeps a lane’s decoder apart from the other’s', async () => {
    const { frames } = await open();
    const exact = await frames.exactAt(200);
    // Asking for a thumbnail does not take the exact lane's frame away or make it decode again.
    await frames.keyFrameAt(400, 32);
    expect((await frames.exactAt(200)).bitmap).toBe(exact.bitmap);
    frames.close();
  });

  it('stops the request an exact request replaces', async () => {
    const { frames } = await open();
    const first = frames.exactAt(0);
    const second = frames.exactAt(400);
    const [one, two] = await Promise.allSettled([first, second]);
    expect(one.status).toBe('rejected');
    expect((one as PromiseRejectedResult).reason).toBeInstanceOf(SourceFrameCancelled);
    expect(two.status).toBe('fulfilled');
    expect((two as PromiseFulfilledResult<{ index: number }>).value.index).toBe(10);
    frames.close();
  });

  it('stops a decode that is under way when a later request replaces it', async () => {
    const { frames, codec } = await open();
    // Frame 11 is fed after seven others and held back by the decoder for a few turns.
    const first = frames.exactAt(11 * 40 + 20);
    await untilTurns(() => codec.fed.length > 0, { what: 'the decoder to be fed' });
    expect(codec.fed.length).toBeGreaterThan(0);
    const second = frames.exactAt(0);
    await expect(first).rejects.toBeInstanceOf(SourceFrameCancelled);
    expect((await second).index).toBe(0);
    expect(codec.open).toBe(0);
    frames.close();
  });

  it('answers thumbnail requests in order, and stops one whose signal aborts', async () => {
    const { frames } = await open();
    const stop = new AbortController();
    const wanted = frames.keyFrameAt(0, 32);
    const dropped = frames.keyFrameAt(200, 32, { signal: stop.signal });
    const last = frames.keyFrameAt(400, 32);
    stop.abort(new SourceFrameCancelled());
    const settled = await Promise.allSettled([wanted, dropped, last]);
    expect(settled.map((s) => s.status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);
    expect((settled[2] as PromiseFulfilledResult<{ index: number }>).value.index).toBe(8);
    frames.close();
  });

  it('lets the oldest bitmaps go past its budget, but not the one it handed out last', async () => {
    // Each bitmap is 16 × 8 × 4 = 512 bytes: room for two.
    const { frames, made } = await open({ budget: 1024 });
    await frames.exactAt(0);
    await frames.exactAt(40);
    await frames.exactAt(80);
    await frames.exactAt(120);
    const open_ = made.filter(({ bitmap }) => !bitmap.closed);
    expect(open_.length).toBeLessThanOrEqual(2);
    expect(made[3]!.bitmap.closed).toBe(false);
    expect(made[0]!.bitmap.closed).toBe(true);
    frames.close();
    expect(made.every(({ bitmap }) => bitmap.closed)).toBe(true);
  });

  it('stops every request that is waiting when it is closed, not only the last', async () => {
    const { frames } = await open();
    const asked = [
      frames.keyFrameAt(0, 32),
      frames.keyFrameAt(200, 32),
      frames.keyFrameAt(400, 32),
    ];
    frames.close();
    const settled = await Promise.allSettled(asked);
    expect(settled.map((s) => s.status)).toEqual(['rejected', 'rejected', 'rejected']);
    for (const one of settled) {
      expect((one as PromiseRejectedResult).reason).toBeInstanceOf(SourceFrameCancelled);
    }
  });

  it('closes a bitmap that was made for a decode that then threw', async () => {
    let replace: (() => void) | null = null;
    const { frames, made } = await open({
      slowBitmap: true,
      onBitmap: () => {
        // The frame has just come out of the decoder: the request is replaced while it is made
        // into a bitmap, so the decode ends by throwing after the bitmap was started.
        replace?.();
        replace = null;
      },
    });
    let second: Promise<unknown> = Promise.resolve();
    replace = () => {
      second = frames.exactAt(400);
    };
    // The last frame of a group comes out of the decoder only when it is flushed.
    const first = frames.exactAt(3 * 40 + 1);
    await expect(first).rejects.toBeInstanceOf(SourceFrameCancelled);
    await second;
    await until(() => made[0]?.bitmap.closed === true, { what: 'the unused bitmap to be closed' });
    expect(made[0]!.bitmap.closed).toBe(true);
    frames.close();
  });

  it('refuses what is asked after it is closed', async () => {
    const { frames } = await open();
    frames.close();
    await expect(frames.exactAt(0)).rejects.toBeInstanceOf(Error);
  });
});
