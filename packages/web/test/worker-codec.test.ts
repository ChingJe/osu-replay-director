// The decoder in a worker, both ends joined by queues of messages: what the player's `TrackDecoder`
// gets of it, and that no frame is left open in between.
import { describe, expect, it, vi } from 'vitest';
import { nextTurn } from '../../../test-support/timing.ts';
import { decoderService } from '../src/render/media/decoder-service.ts';
import type { DecoderNews, DecoderOrder } from '../src/render/media/decoder-service.ts';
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
  /** The most frames open at once. */
  mostOpen = 0;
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
      this.mostOpen = Math.max(this.mostOpen, this.open.size);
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

/** The page's end alone: the test is the worker, and tells the news. */
function pageEnd() {
  const orders: DecoderOrder[] = [];
  const thread: DecoderThread = {
    onmessage: null,
    onerror: null,
    postMessage: (order) => void orders.push(order),
  };
  const output = vi.fn();
  const skipped = vi.fn();
  const error = vi.fn();
  const make = workerCodec(CONFIG, () => thread);
  const codec = make({ output, skipped, error, dequeue: () => {} });
  const tell = (news: Partial<DecoderNews>): void =>
    thread.onmessage?.({
      data: {
        resets: 0,
        taken: 0,
        skipped: [],
        frame: null,
        flushed: false,
        error: null,
        ...news,
      },
    } as MessageEvent<DecoderNews>);
  const frame = () => ({ timestamp: 7, close: vi.fn() }) as unknown as VideoFrame;
  return { codec, thread, orders, output, skipped, error, tell, frame };
}

describe('the end of the worker codec in the page', () => {
  const chunk = { type: 'key', timestamp: 0, data: new Uint8Array(3) } as const;

  it('uses nothing told before the last reset, and closes its frame', () => {
    const { codec, output, skipped, error, tell, frame } = pageEnd();
    codec.decode(chunk);
    codec.reset();
    codec.decode(chunk);
    const stale = frame();
    tell({ resets: 0, taken: 1, skipped: [3], frame: stale, error: 'Damaged.' });
    expect(codec.decodeQueueSize).toBe(1);
    expect(output).not.toHaveBeenCalled();
    expect(skipped).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    expect(stale.close).toHaveBeenCalledOnce();
    tell({ resets: 1, taken: 1 });
    expect(codec.decodeQueueSize).toBe(0);
  });

  it('tells that the worker itself failed, and leaves no flush waiting', async () => {
    const { codec, thread, error } = pageEnd();
    const flushed = codec.flush();
    thread.onerror?.({ message: 'The worker broke.' } as ErrorEvent);
    await expect(flushed).rejects.toThrow('The worker broke.');
    expect(error).toHaveBeenCalledExactlyOnceWith(new Error('The worker broke.'));
  });

  it('leaves no flush waiting when it is closed', async () => {
    const { codec, orders } = pageEnd();
    const flushed = codec.flush();
    codec.close();
    await expect(flushed).rejects.toThrow('The video was closed.');
    expect(orders.at(-1)).toEqual({ kind: 'close' });
  });
});

describe('the end of the worker codec in the worker', () => {
  it('answers a window with the frames that came out and were closed before it', () => {
    let init!: VideoDecoderInit;
    const news: DecoderNews[] = [];
    const follow = decoderService(
      (given) => {
        init = given;
        return new FakeDecoder(given, new Set()) as unknown as VideoDecoder;
      },
      (told) => news.push(told),
      () => {},
    );
    init.output({ timestamp: 4, close: () => {} } as unknown as VideoFrame);
    expect(news).toEqual([]);
    follow({ kind: 'window', start: 4, length: 1 });
    expect(news.map(({ skipped }) => skipped)).toEqual([[4]]);
  });
});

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

  it('hands over nothing more of a decode that was stopped', async () => {
    const { track, got, open, news, decoder } = setUp();
    const stop = new AbortController();
    const stopped = track.decode(5, 8, stop.signal);
    // Stopped when the first frames are on their way to the page.
    await vi.waitUntil(() => news.some(({ frame }) => frame !== null), { interval: 0 });
    stop.abort(new Error('Moved.'));
    await expect(stopped).rejects.toThrow('Moved.');
    await vi.waitUntil(() => decoder.decodeQueueSize === 0 && open.size === 0);
    expect(got).toEqual([]);
  });

  it('holds no frame open in the worker but those of the window', async () => {
    const { track, decoder } = setUp();
    await track.decode(80, 1);
    await track.decode(150, 1);
    await track.decode(20, 1);
    // The frame of the window, and the one that has just come out.
    expect(decoder.mostOpen).toBeLessThanOrEqual(2);
  });

  it('rejects when the decoder fails', async () => {
    const { track, decoder } = setUp();
    decoder.failOn = 5;
    await expect(track.decode(20, 1)).rejects.toThrow('The frame is damaged.');
  });

  it('closes the frames still on their way when it is closed, and ends the worker', async () => {
    const { track, got, open, news, ended, decoder } = setUp();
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
    expect(decoder.state).toBe('closed');
  });
});
