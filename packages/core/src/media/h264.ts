/**
 * Where an H.264 stream can be decoded from. An MP4 file's sync samples (`stss`) include the
 * I-frames of an open group of pictures, which are not IDR pictures: the B-frames that follow one
 * in decode order but are shown before it refer to pictures of the group before. Decoding from
 * such a frame gives those B-frames without their references, so a decoder must start at an IDR
 * picture (NAL unit type 5, ITU-T H.264 §7.4.1.2), where nothing after refers to anything before.
 * A sample is a list of NAL units, each preceded by its length in `lengthSize` bytes (ISO/IEC
 * 14496-15).
 */

import type { VideoTrack } from './video-info.ts';

/** The NAL unit types of a coded slice: of an IDR picture, and of any other picture. */
const IDR_SLICE = 5;
const NON_IDR_SLICE = 1;

/** The bytes of a NAL unit's length in the samples of `avcC` (its `lengthSizeMinusOne` + 1). */
export function avcLengthSize(avcC: Uint8Array): number {
  return ((avcC[4] ?? 3) & 3) + 1;
}

/** Whether the sample `sample` holds an IDR picture (its first slice says so). */
export function isIdrSample(sample: Uint8Array, lengthSize: number): boolean {
  let at = 0;
  while (at + lengthSize < sample.length) {
    let length = 0;
    for (let i = 0; i < lengthSize; i++) length = length * 256 + sample[at + i]!;
    const type = sample[at + lengthSize]! & 0x1f;
    if (type === IDR_SLICE) return true;
    if (type === NON_IDR_SLICE) return false;
    if (length === 0) return false;
    at += lengthSize + length;
  }
  return false;
}

/**
 * The samples of `track` (of the file `bytes`) a decoder can start from: its key frames, but for
 * H.264 only those that are IDR pictures (see the module's notes).
 * @internal Read only by the tests: the reference the media index is compared with.
 */
export function decodeStarts(track: Readonly<VideoTrack>, bytes: Uint8Array): Uint8Array {
  return decodeStartsFrom(track, (at, count) => bytes.subarray(at, at + count));
}

/** {@link decodeStarts} for a file read a part at a time: `read` gives `count` bytes of it from `at`. */
export function decodeStartsFrom(
  track: Readonly<VideoTrack>,
  read: (at: number, count: number) => Uint8Array,
): Uint8Array {
  const starts = track.keys.slice();
  if (track.info.codec !== 'h264' || track.description === null) return starts;
  const lengthSize = avcLengthSize(track.description);
  for (let sample = 0; sample < starts.length; sample++) {
    if (starts[sample] !== 1) continue;
    if (!isIdrSample(read(track.offsets[sample]!, track.sizes[sample]!), lengthSize)) {
      starts[sample] = 0;
    }
  }
  return starts;
}
