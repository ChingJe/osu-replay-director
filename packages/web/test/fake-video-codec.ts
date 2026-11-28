/** A fake WebCodecs decoder for the tests of the decoding of frames: it holds frames back as a decoder of B-frames does, and refuses a delta frame that does not follow its key frame. */
import type { CodecFactory, DecodedFrame } from '../src/render/media/track-decoder.ts';
import { until } from '../../../test-support/timing.ts';

/** Frames come out `delay` decodes late; `fed` lists the sample each chunk was made from (its sixth byte). */
export function fakeCodec(delay = 2) {
  const fed: number[] = [];
  let open = 0;
  let failAt: number | null = null;
  const idles: (() => boolean)[] = [];
  const factory: CodecFactory = ({ output, error, dequeue }) => {
    let queue: { type: string; timestamp: number }[] = [];
    let held: number[] = [];
    let needKey = true;
    let busy = false;
    idles.push(() => queue.length === 0 && !busy);
    const emit = (all: boolean) => {
      held.sort((a, b) => a - b);
      while (held.length > (all ? 0 : delay)) {
        open++;
        const frame: DecodedFrame = {
          timestamp: held.shift()!,
          close: () => {
            open--;
          },
        };
        output(frame);
      }
    };
    const work = () => {
      if (busy) return;
      busy = true;
      setTimeout(() => {
        busy = false;
        const chunk = queue.shift();
        if (chunk === undefined) return;
        if (needKey && chunk.type !== 'key') {
          error(new Error('A key frame is needed.'));
          return;
        }
        needKey = false;
        if (failAt === chunk.timestamp) {
          error(new Error('The frame is damaged.'));
          return;
        }
        held.push(chunk.timestamp);
        emit(false);
        dequeue();
        if (queue.length > 0) work();
      }, 0);
    };
    return {
      get decodeQueueSize() {
        return queue.length;
      },
      configure: () => {
        needKey = true;
      },
      decode: (chunk) => {
        // The chunk's bytes are those of its sample: a NAL unit filled with its index.
        fed.push(chunk.data[5]!);
        queue.push({ type: chunk.type, timestamp: chunk.timestamp });
        work();
      },
      flush: async () => {
        await until(() => queue.length === 0 && !busy, {
          intervalMs: 1,
          what: 'the fake decoder to finish its queue',
        });
        emit(true);
        needKey = true;
      },
      reset: () => {
        queue = [];
        held = [];
        needKey = true;
      },
      close: () => {},
    };
  };
  return {
    factory,
    fed,
    get open() {
      return open;
    },
    failOn(index: number) {
      failAt = index;
    },
    /** Whether no decoder made so far has a chunk queued or being worked on. */
    idle: () => idles.every((isIdle) => isIdle()),
  };
}
