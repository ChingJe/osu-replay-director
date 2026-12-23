/** A fake WebCodecs decoder that decodes a chunk only when the test says so. */
import type { CodecFactory } from '../src/render/media/track-decoder.ts';

export function handCodec() {
  /** The frames decoded, in order (a chunk dropped by a reset is not). */
  const decoded: number[] = [];
  /** The frames not closed. */
  const open = new Set<object>();
  let resets = 0;
  let step = (): boolean => false;
  const factory: CodecFactory = ({ output, dequeue }) => {
    let queue: { type: string; timestamp: number }[] = [];
    let needKey = true;
    step = () => {
      const chunk = queue.shift();
      if (chunk === undefined) return false;
      if (needKey && chunk.type !== 'key') throw new Error('A key frame is needed.');
      needKey = false;
      decoded.push(chunk.timestamp);
      const frame = { timestamp: chunk.timestamp, close: () => void open.delete(frame) };
      open.add(frame);
      output(frame);
      dequeue();
      return true;
    };
    return {
      get decodeQueueSize() {
        return queue.length;
      },
      configure: () => {
        needKey = true;
      },
      decode: ({ type, timestamp }) => void queue.push({ type, timestamp }),
      flush: async () => {
        needKey = true;
      },
      reset: () => {
        resets++;
        queue = [];
      },
      close: () => {},
    };
  };
  return {
    factory,
    decoded,
    open,
    get resets() {
      return resets;
    },
    /** Decodes the next chunk; false when none is queued. */
    step: () => step(),
  };
}
