/** How videos were read before the media index, for the tests of the decoder's feeding: the table of a whole video in memory. */

import { decodeStartsFrom } from '../../core/src/media/h264.ts';
import type { VideoTrack } from '../../core/src/media/video-info.ts';
import type { FrameSource } from '../src/render/media/track-decoder.ts';

/**
 * The table of a whole video in memory (`readVideo`) as the decoder's source: how every video
 * was read before the index.
 *
 */
export function wholeFileSource(track: VideoTrack, bytes: Uint8Array): FrameSource {
  const starts = decodeStartsFrom(track, (at, count) => bytes.subarray(at, at + count));
  const presentationOf = new Uint32Array(track.order.length);
  track.order.forEach((sample, index) => {
    presentationOf[sample] = index;
  });
  const count = starts.length;
  return {
    frames: count,
    decodeIndexOf: async (presentation) => track.order[presentation]!,
    startsAround: async (sample) => {
      let before = sample;
      while (before > 0 && starts[before] !== 1) before--;
      let after = sample + 1;
      while (after < count && starts[after] !== 1) after++;
      return { before, after };
    },
    samples: async (from, to) =>
      Array.from({ length: to - from }, (_, i) => {
        const sample = from + i;
        const at = track.offsets[sample]!;
        return {
          start: starts[sample] === 1,
          presentation: presentationOf[sample]!,
          data: bytes.subarray(at, at + track.sizes[sample]!),
        };
      }),
  };
}
