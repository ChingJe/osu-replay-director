/**
 * The video decoders within their share of the media memory: the one idle longest is closed
 * first when they are over the share, a decoder that was used a moment ago or is decoding is never
 * closed, and a video whose decoder was closed opens a new one for the next frame asked for and
 * shows the same frames.
 */
import { Sprite, Texture } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeMp4 } from '../../../test-support/videos.ts';
import { until } from '../../../test-support/timing.ts';
import { needs } from './media-needs.ts';
import { AssetMedia } from '../src/render/media/asset-media.ts';
import type { PictureDecoder } from '../src/render/media/asset-media.ts';
import { DECODER_IDLE_MS, DecoderPool } from '../src/render/media/decoder-pool.ts';
import type { PooledDecoder } from '../src/render/media/decoder-pool.ts';
import type { CodecFactory } from '../src/render/media/track-decoder.ts';
import { DECODER_BYTES_PER_PIXEL } from '../src/render/media/video-clip.ts';
import type { VideoBackend } from '../src/render/media/video-clip.ts';
import { fakeCodec } from './fake-video-codec.ts';
import { openMemoryFile } from './media-memory.ts';

afterEach(() => vi.useRealTimers());

/** A video of the pool: `bytes` of decoder, idle for `idleMs`, which may refuse to be closed. */
function member(bytes: number, idleMs: number, refuses = false) {
  const state = { bytes, idleMs, released: 0 };
  const pooled: PooledDecoder = {
    get decoderBytes() {
      return state.bytes;
    },
    get idleMs() {
      return state.idleMs;
    },
    releaseDecoder() {
      if (refuses) return false;
      state.released++;
      state.bytes = 0;
      return true;
    },
  };
  return { pooled, state };
}

describe('the pool of video decoders', () => {
  it('closes the decoder idle longest first, and no more than brings it within the budget', () => {
    const pool = new DecoderPool(() => 250, 1000);
    const a = member(100, 5000);
    const b = member(100, 9000);
    const c = member(100, 2000);
    for (const one of [a, b, c]) pool.add(one.pooled);
    pool.settle();
    expect(b.state.released).toBe(1);
    expect(a.state.released).toBe(0);
    expect(c.state.released).toBe(0);
    expect(pool.bytes).toBe(200);
    // Lower the budget: the next most idle goes, the freshest stays while it is the only one left in use.
    const lower = new DecoderPool(() => 100, 1000);
    for (const one of [a, c]) lower.add(one.pooled);
    lower.settle();
    expect(a.state.released).toBe(1);
    expect(c.state.released).toBe(0);
  });

  it('never closes a decoder that was used a moment ago, whatever the budget', () => {
    const pool = new DecoderPool(() => 0, 3000);
    const used = member(100, 200);
    pool.add(used.pooled);
    pool.settle();
    expect(used.state.released).toBe(0);
    expect(pool.bytes).toBe(100);
  });

  it('skips a decoder that is decoding and closes the next one', () => {
    const pool = new DecoderPool(() => 100, 1000);
    const busy = member(100, 9000, true);
    const idle = member(100, 5000);
    for (const one of [busy, idle]) pool.add(one.pooled);
    pool.settle();
    expect(idle.state.released).toBe(1);
    expect(busy.state.released).toBe(0);
  });

  it('looks again every second while over the budget with every decoder in use, and stops when within it', () => {
    vi.useFakeTimers();
    const pool = new DecoderPool(() => 100, 1000);
    const one = member(100, 0);
    const two = member(100, 0);
    for (const entry of [one, two]) pool.add(entry.pooled);
    pool.settle();
    expect(pool.bytes).toBe(200);
    // They go idle.
    one.state.idleMs = 4000;
    two.state.idleMs = 3000;
    vi.advanceTimersByTime(1000);
    expect(one.state.released).toBe(1);
    expect(two.state.released).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('closes every decoder not decoding when asked, whatever the budget', () => {
    const pool = new DecoderPool(() => 10_000, 3000);
    const a = member(100, 10);
    const b = member(100, 10, true);
    for (const one of [a, b]) pool.add(one.pooled);
    expect(pool.releaseIdle(0)).toBe(1);
    expect(a.state.released).toBe(1);
    expect(b.state.released).toBe(0);
  });

  it('is told by whoever removes a video, and counts what is open', () => {
    const pool = new DecoderPool(() => 1e9);
    const a = member(100, 0);
    const b = member(0, 0);
    pool.add(a.pooled);
    pool.add(b.pooled);
    expect(pool.open).toBe(1);
    pool.remove(a.pooled);
    expect(pool.bytes).toBe(0);
  });
});

const FILE = makeMp4({
  samples: Array.from({ length: 12 }, (_, i) => ({
    size: 8,
    duration: 40,
    offset: 0,
    key: i % 4 === 0,
  })),
  width: 16,
  height: 8,
});
const NO_PICTURES: PictureDecoder = {
  fetch: async () => null,
  still: async () => Texture.EMPTY,
  animation: async () => ({ count: 0, frame: async () => Texture.EMPTY, close: () => {} }),
};
const label = (texture: Texture | null): string =>
  texture === null ? 'none' : (new Sprite(texture).texture as Texture & { label: string }).label;

/** A backend whose decoders are counted: how many were opened and closed. Any hash is the file. */
function countingBackend() {
  const codec = fakeCodec();
  const count = { opened: 0, closed: 0 };
  const factory: CodecFactory = (callbacks) => {
    count.opened++;
    const inner = codec.factory(callbacks);
    return {
      get decodeQueueSize() {
        return inner.decodeQueueSize;
      },
      configure: () => inner.configure(),
      decode: (chunk) => inner.decode(chunk),
      flush: () => inner.flush(),
      reset: () => inner.reset(),
      close: () => {
        count.closed++;
        inner.close();
      },
    };
  };
  const backend: VideoBackend = {
    open: async () => await openMemoryFile(FILE),
    unsupported: async () => null,
    codec: () => factory,
    texture: async (frame) => {
      const texture = new Texture();
      Object.defineProperty(texture, 'label', { value: `frame ${frame.timestamp}` });
      frame.close();
      return texture;
    },
  };
  return { backend, count, codec };
}

const A = 'a'.repeat(64);
const B = 'b'.repeat(64);

describe('videos and their decoders', () => {
  it('decode only the files a frame shows, not every video of the project', async () => {
    const { backend, count } = countingBackend();
    const media = new AssetMedia(NO_PICTURES, 1e6, backend, new DecoderPool(() => 1e9));
    const a = media.useVideo(A, false);
    const b = media.useVideo(B, false);
    await Promise.all([a.loaded, b.loaded]);
    // The frame shows A at 0 ms and nothing of B: B (whose clip is elsewhere on the time line) stays untouched.
    await media.prepare(needs(A, [0]));
    expect(count.opened).toBe(1);
    expect(media.openDecoders).toBe(1);
    // A frame that shows both decodes both.
    await media.prepare([...needs(A, [0]), ...needs(B, [200])]);
    expect(count.opened).toBe(2);
    media.releaseVideo(a, false);
    media.releaseVideo(b, false);
  });

  it('decode and pin every frame asked for in one call, of one file too', async () => {
    const { backend } = countingBackend();
    const media = new AssetMedia(NO_PICTURES, 16 * 8 * 4 * 2, backend, new DecoderPool(() => 1e9));
    const a = media.useVideo(A, false);
    await a.loaded;
    // The two times are two frames of one file (a frame with subframes, or two clips of the file).
    await media.prepare([...needs(A, [0]), ...needs(A, [200])]);
    // Past the budget of two frames nothing was let go: both frames are there.
    expect(a.textureAt(0, false)).not.toBeNull();
    expect(a.textureAt(200, false)).not.toBeNull();
    expect(label(a.textureAt(0, false))).toBe('frame 0');
    expect(label(a.textureAt(200, false))).toBe(`frame ${Math.floor(200 / 40)}`);
    media.releaseVideo(a, false);
  });

  it('open a decoder for the first frame asked for, not when loaded', async () => {
    const { backend, count } = countingBackend();
    const media = new AssetMedia(NO_PICTURES, 1e6, backend, new DecoderPool(() => 1e9));
    const video = media.useVideo(A, false);
    await video.loaded;
    expect(count.opened).toBe(0);
    expect(media.decoderBytes).toBe(0);
    await media.prepare(needs(A, [0]));
    expect(count.opened).toBe(1);
    expect(media.openDecoders).toBe(1);
    expect(media.decoderBytes).toBe(16 * 8 * DECODER_BYTES_PER_PIXEL);
    media.releaseVideo(video, false);
    expect(count.closed).toBe(1);
  });

  it('show the same frames after their decoder was closed and a new one opened', async () => {
    const { backend, count } = countingBackend();
    const media = new AssetMedia(NO_PICTURES, 16 * 8 * 4 * 3, backend, new DecoderPool(() => 1e9));
    const video = media.useVideo(A, false);
    await video.loaded;
    // Frames in an order that makes the player decode them: forward, then a jump back.
    const times = [0, 45, 90, 400, 130, 10, 300];
    const read = async (): Promise<string[]> => {
      const seen: string[] = [];
      for (const time of times) {
        await media.prepare(needs(A, [time]));
        seen.push(label(video.textureAt(time, false)));
      }
      return seen;
    };
    const first = await read();
    expect(first).toEqual(times.map((time) => `frame ${Math.min(11, Math.floor(time / 40))}`));
    // The player's own prefetch goes on in the background for a moment, and a decoder that is
    // decoding is not closed: release it as soon as the prefetch has ended, however long that takes.
    let released = 0;
    await until(() => {
      released += media.releaseDecoders(0);
      return released > 0;
    });
    expect(released).toBe(1);
    expect(count.closed).toBe(1);
    expect(media.decoderBytes).toBe(0);
    expect(await read()).toEqual(first);
    expect(count.opened).toBe(2);
    media.releaseVideo(video, false);
  });

  it('are not closed while an export holds the video, nor while a frame is being decoded', async () => {
    const { backend, count } = countingBackend();
    const media = new AssetMedia(NO_PICTURES, 1e6, backend, new DecoderPool(() => 0, 0));
    const release = await media.load([{ sha256: A, type: 'mp4', name: 'a.mp4' }]);
    const video = media.useVideo(A, false);
    await media.prepare(needs(A, [0, 200]));
    expect(media.releaseDecoders(0)).toBe(0);
    media.trim();
    expect(count.closed).toBe(0);
    release();
    media.releaseVideo(video, false);
  });

  it('close the decoder idle longest when another video opens one over the share', async () => {
    const { backend, count, codec } = countingBackend();
    const one = 16 * 8 * DECODER_BYTES_PER_PIXEL;
    // Room for one decoder; a decoder is idle at once for this pool.
    const media = new AssetMedia(NO_PICTURES, 1e6, backend, new DecoderPool(() => one, 0));
    const a = media.useVideo(A, false);
    await a.loaded;
    await media.prepare(needs(A, [0]));
    expect(media.openDecoders).toBe(1);
    // A's prefetch ends (a decoder that is decoding is not closed), then B opens its decoder.
    await until(() => codec.idle(), { what: "A's prefetch to end" });
    const b = media.useVideo(B, false);
    await expect
      .poll(() => (b.textureAt(0, false) === null ? '' : label(b.textureAt(0, false))), {
        timeout: 10_000,
      })
      .toBe('frame 0');
    // A's decoder made room for B's; A still shows its frame and opens a new decoder for another.
    expect(media.openDecoders).toBe(1);
    expect(count.closed).toBe(1);
    expect(label(a.textureAt(0, false))).toBe('frame 0');
    media.releaseVideo(a, false);
    media.releaseVideo(b, false);
  });

  it('has the idle time a decoder must have had set to a few seconds', () => {
    expect(DECODER_IDLE_MS).toBeGreaterThanOrEqual(2000);
  });
});
