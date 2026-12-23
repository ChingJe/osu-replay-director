/** The other end of `workerCodec`: decodes the chunks it is sent, and closes at once the frames nobody asked for. */

/** What a worker is told. */
export type DecoderOrder =
  | { readonly kind: 'configure'; readonly config: VideoDecoderConfig }
  | { readonly kind: 'window'; readonly start: number; readonly length: number }
  | {
      readonly kind: 'decode';
      readonly type: 'key' | 'delta';
      readonly timestamp: number;
      readonly data: Uint8Array<ArrayBuffer>;
    }
  | { readonly kind: 'flush' | 'reset' | 'close' };

/** What a worker tells. */
export interface DecoderNews {
  /** How many resets it has done: news from before the last one asked for is of no use. */
  readonly resets: number;
  /** How many chunks sent since the last reset the decoder has taken from its queue. */
  readonly taken: number;
  /** The frames that came out and were closed since the last news. */
  readonly skipped: readonly number[];
  readonly frame: VideoFrame | null;
  readonly flushed: boolean;
  readonly error: string | null;
}

type MakeDecoder = (init: VideoDecoderInit) => VideoDecoder;

/** Answers orders with news given to `post` (the frame of the news goes with it); `done` once closed. */
export function decoderService(
  makeDecoder: MakeDecoder,
  post: (news: DecoderNews) => void,
  done: () => void,
): (order: DecoderOrder) => void {
  let resets = 0;
  let received = 0;
  let skipped: number[] = [];
  let start = 0;
  let length = 0;
  const tell = (more: Partial<Pick<DecoderNews, 'frame' | 'flushed' | 'error'>> = {}): void => {
    const taken = received - decoder.decodeQueueSize;
    post({ resets, taken, skipped, frame: null, flushed: false, error: null, ...more });
    skipped = [];
  };
  const fail = (error: unknown): void =>
    tell({ error: error instanceof Error ? error.message : String(error) });
  const decoder = makeDecoder({
    output: (frame) => {
      const offset = frame.timestamp - start;
      if (offset >= 0 && offset < length) {
        tell({ frame });
        return;
      }
      skipped.push(frame.timestamp);
      frame.close();
    },
    error: fail,
  });
  decoder.addEventListener('dequeue', () => {
    if (decoder.decodeQueueSize === 0) tell();
  });
  const follow = (order: DecoderOrder): void => {
    switch (order.kind) {
      case 'configure':
        decoder.configure(order.config);
        break;
      case 'window':
        ({ start, length } = order);
        // One of them may have come out already.
        if (skipped.length > 0) tell();
        break;
      case 'decode': {
        const { type, timestamp, data } = order;
        received++;
        decoder.decode(new EncodedVideoChunk({ type, timestamp, data }));
        break;
      }
      case 'flush':
        decoder.flush().then(() => tell({ flushed: true }), fail);
        break;
      case 'reset':
        resets++;
        received = 0;
        skipped = [];
        decoder.reset();
        break;
      case 'close':
        if (decoder.state !== 'closed') decoder.close();
        done();
        break;
    }
  };
  return (order) => {
    try {
      follow(order);
    } catch (error) {
      fail(error);
    }
  };
}
