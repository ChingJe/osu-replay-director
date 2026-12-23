/** A fake WebCodecs decoder that decodes a chunk only when the test says so. */
import type { CodecFactory } from '../src/render/media/track-decoder.ts';

export function handCodec() {
  /** The frames decoded, in order (a chunk dropped by a reset is not). */
  const decoded: number[] = [];
  /** The frames not closed. */
  const open = new Set<object>();
  /** Each decoder not closed: decodes its next chunk; false when it has none. */
  const decoders = new Set<() => boolean>();
  let resets = 0;
  let made = 0;
  const factory: CodecFactory = ({ output, dequeue }) => {
    made++;
    let queue: { type: string; timestamp: number }[] = [];
    let needKey = true;
    const step = (): boolean => {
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
    decoders.add(step);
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
      close: () => void decoders.delete(step),
    };
  };
  return {
    factory,
    decoded,
    open,
    decoders,
    get resets() {
      return resets;
    },
    /** How many decoders were made. */
    get made() {
      return made;
    },
    /** Decodes the next chunk of each decoder; false when none has one. */
    step: () => [...decoders].map((step) => step()).includes(true),
  };
}
