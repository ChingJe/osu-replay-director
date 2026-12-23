// The decoder in a worker, both ends joined by queues of messages: what the player's `TrackDecoder`
// gets of it, and that no frame is left open in between.
import { describe, expect, it, vi } from 'vitest';
import { nextTurn } from '../../../test-support/timing.ts';
import { decoderService } from '../src/render/media/decoder-service.ts';
import type { DecoderNews } from '../src/render/media/decoder-service.ts';
import { TrackDecoder } from '../src/render/media/track-decoder.ts';
import type { FrameSource } from '../src/render/media/track-decoder.ts';
import { workerCodec } from '../src/render/media/worker-codec.ts';
import type { DecoderThread } from '../src/render/media/worker-codec.ts';

const CONFIG: VideoDecoderConfig = { codec: 'vp8' };
const GROUP = 100;
/** The bytes of the block of the file that every sample is a part of. */
const BLOCK = new Uint8Array(1000);

const SOURCE: FrameSource = {
  frames: 300,
  decodeIndexOf: async (index) => index,
  startsAround: async (sample) => {
    const before = Math.floor(sample / GROUP) * GROUP;
    return { before, after: before + GROUP };
  },
  samples: async (from, to) =>
    Array.from({ length: to - from }, (_, i) => ({
      start: (from + i) % GROUP === 0,
      presentation: from + i,
      data: BLOCK.subarray(from + i, from + i + 3),
    })),
};

/** A `VideoDecoder` that decodes its queue in one go, a turn after it was given it. */
class FakeDecoder extends EventTarget {
  state = 'unconfigured';
  readonly open: Set<number>;
  readonly configured: VideoDecoderConfig[] = [];
  failOn = -1;
  private queue: number[] = [];
  private readonly init: VideoDecoderInit;

  constructor(init: VideoDecoderInit, open: Set<number>) {
    super();
    this.init = init;
    this.open = open;
  }

  get decodeQueueSize(): number {
    return this.queue.length;
  }

  configure(config: VideoDecoderConfig): void {
    this.state = 'configured';
    this.configured.push(config);
  }

  decode(chunk: { timestamp: number }): void {
    this.queue.push(chunk.timestamp);
    if (this.queue.length === 1) setTimeout(() => this.work(), 0);
  }

  private work(): void {
    for (const timestamp of this.queue.splice(0)) {
      if (timestamp === this.failOn) {
        this.init.error(new DOMException('The frame is damaged.'));
        return;
      }
      this.open.add(timestamp);
      const frame = { timestamp, close: () => this.open.delete(timestamp) };
      this.init.output(frame as unknown as VideoFrame);
    }
    this.dispatchEvent(new Event('dequeue'));
  }

  async flush(): Promise<void> {
    await nextTurn();
  }

  reset(): void {
    this.queue = [];
    this.state = 'unconfigured';
  }

  close(): void {
    this.queue = [];
    this.state = 'closed';
  }
}

function setUp() {
  vi.stubGlobal(
    'EncodedVideoChunk',
    class {
      readonly timestamp: number;
      constructor({ timestamp }: { timestamp: number }) {
        this.timestamp = timestamp;
      }
    },
  );
  const open = new Set<number>();
  const news: DecoderNews[] = [];
  const sentBytes: number[] = [];
  let decoder!: FakeDecoder;
  let ended = false;
  const thread: DecoderThread = {
    onmessage: null,
    onerror: null,
    postMessage: (order) => {
      if (order.kind === 'decode') sentBytes.push(order.data.buffer.byteLength);
      setTimeout(() => follow(order), 0);
    },
  };
  const follow = decoderService(
    (init) => {
      decoder = new FakeDecoder(init, open);
      return decoder as unknown as VideoDecoder;
    },
    (told) => {
      news.push(told);
      setTimeout(() => thread.onmessage?.({ data: told } as MessageEvent<DecoderNews>), 0);
    },
    () => {
      ended = true;
    },
  );
  const got: number[] = [];
  const track = new TrackDecoder(
    SOURCE,
    null,
    workerCodec(CONFIG, () => thread),
    (index, frame) => {
      got.push(index);
      frame.close();
    },
  );
  return { track, got, open, news, sentBytes, decoder, ended: () => ended };
}

describe('workerCodec', () => {
  it('hands over the frames of the window alone; the others are closed where they are decoded', async () => {
    const { track, got, open, news, sentBytes, decoder } = setUp();
    await track.decode(80, 3);
    await nextTurn();
    expect(got).toEqual([80, 81, 82]);
    expect(news.filter(({ frame }) => frame !== null)).toHaveLength(3);
    expect(open.size).toBe(0);
    expect(decoder.configured).toEqual([CONFIG]);
    // Each chunk goes with its own bytes, not with the block it is a part of.
    expect(new Set(sentBytes)).toEqual(new Set([3]));
  });

  it('gives a frame that had come out, and was closed, before it was asked for', async () => {
    const { track, got } = setUp();
    await track.decode(50, 1);
    // Frames 51 to 54 were fed with frame 50; the page has not heard of all of them.
    await track.decode(52, 1);
    await track.decode(53, 1);
    await track.decode(10, 1);
    expect(got).toEqual([50, 52, 53, 10]);
  });

  it('gives every frame in order through the ends of the groups', async () => {
    const { track, got, open } = setUp();
    for (let index = 0; index < SOURCE.frames; index++) {
      if (!got.includes(index)) await track.decode(index, 8);
    }
    expect([...new Set(got)]).toEqual(Array.from({ length: SOURCE.frames }, (_, i) => i));
    expect(open.size).toBe(0);
  });

  it('gives only the frame asked for after one that was stopped', async () => {
    const { track, got, open } = setUp();
    const stop = new AbortController();
    const stopped = track.decode(90, 1, stop.signal);
    await nextTurn();
    stop.abort(new Error('Moved.'));
    await expect(stopped).rejects.toThrow('Moved.');
    await track.decode(210, 1);
    expect(got).toEqual([210]);
    expect(open.size).toBe(0);
  });

  it('rejects when the decoder fails', async () => {
    const { track, decoder } = setUp();
    decoder.failOn = 5;
    await expect(track.decode(20, 1)).rejects.toThrow('The frame is damaged.');
  });

  it('closes the frames still on their way when it is closed, and ends the worker', async () => {
    const { track, got, open, news, ended } = setUp();
    const decode = track.decode(3, 4);
    const rejected = expect(decode).rejects.toThrow('The video was closed.');
    while (!news.some(({ frame }) => frame !== null)) await nextTurn();
    const before = got.length;
    track.close();
    await rejected;
    await nextTurn();
    await nextTurn();
    expect(got).toHaveLength(before);
    expect(open.size).toBe(0);
    expect(ended()).toBe(true);
  });
});
