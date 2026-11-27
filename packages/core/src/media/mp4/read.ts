/**
 * The video track of an MP4 file (ISO/IEC 14496-12, the ISO base media file format), read from
 * the boxes that describe it: `moov/trak/mdia` (`mdhd` for the timescale, `hdlr` for the kind of
 * track) and the sample table `minf/stbl`. The track's edit list (`edts/elst`) moves its times as
 * players move them: a leading empty edit delays the track, the first edit's media time is where
 * it starts.
 *
 * Only what is needed is read. Fragmented files (`moof`, `mvex`) and encrypted tracks are
 * refused, and so is any codec but H.264 (`avc1`, `avc3`), VP9 (`vp09`) and AV1 (`av01`). The
 * samples are checked against the frame limit before anything is kept, so that a file claiming
 * huge tables is refused at once.
 */

import { avcLengthSize, isIdrSample } from '../h264.ts';
import type { VideoReader } from '../reader.ts';
import type { DemuxedVideo } from '../track.ts';
import { VideoProblem } from '../video-info.ts';
import type { VideoTrack } from '../video-info.ts';
import { child } from './boxes.ts';
import type { Box } from './boxes.ts';
import { videoCodec } from './describe.ts';
import { walkFragments } from './fragments.ts';
import { openMp4 } from './movie.ts';
import type { Mp4Movie, Mp4Track } from './movie.ts';
import { addOffsets, decodeTimes, keyFrames, sampleOffsets, sampleSizes } from './sample-table.ts';

/** The most bytes of the first sample read to find its first slice. */
const FIRST_SLICE_BYTES = 1024 * 1024;

/**
 * Throws unless the first sample of an H.264 track is an IDR picture, the only kind a decoder can
 * start from (see `h264.ts`); other tracks pass.
 */
export function checkMp4Start(reader: VideoReader, track: Readonly<VideoTrack>): void {
  if (track.info.codec !== 'h264' || track.description === null || track.sizes.length === 0) return;
  const size = Math.min(track.sizes[0]!, FIRST_SLICE_BYTES);
  const sample = reader.slice(track.offsets[0]!, size);
  if (!isIdrSample(sample, avcLengthSize(track.description))) {
    throw new VideoProblem('The video does not start with a picture its decoder can start from.');
  }
}

/** The samples of a track in the track's own timescale, in the order of the file. */
export interface Samples {
  offsets: Float64Array;
  sizes: Uint32Array;
  /** Presentation times: decode times plus composition offsets. */
  times: Float64Array;
  durations: Float64Array;
  keys: Uint8Array;
}

/** The samples of the sample table of a (non-fragmented) track; none when it has no table. */
function tableSamples(reader: VideoReader, stbl: Box, fragmented: boolean): Samples {
  // A fragmented file keeps empty tables in moov, and some writers leave them out.
  if (fragmented && child(reader, stbl, 'stsz') === null && child(reader, stbl, 'stz2') === null) {
    return {
      offsets: new Float64Array(0),
      sizes: new Uint32Array(0),
      times: new Float64Array(0),
      durations: new Float64Array(0),
      keys: new Uint8Array(0),
    };
  }
  const sizes = sampleSizes(reader, stbl);
  const offsets = sampleOffsets(reader, stbl, sizes);
  const { times, durations } = decodeTimes(reader, stbl, sizes.length);
  addOffsets(reader, stbl, times);
  return { offsets, sizes, times, durations, keys: keyFrames(reader, stbl, sizes.length) };
}

/** `first` followed by the samples of the movie fragments of the track `id`. */
function withFragments(reader: VideoReader, movie: Mp4Movie, id: number, first: Samples): Samples {
  const offsets: number[] = [];
  const sizes: number[] = [];
  const times: number[] = [];
  const durations: number[] = [];
  const keys: number[] = [];
  walkFragments(
    reader,
    movie.moov,
    movie.top,
    [id],
    reader.maxFrames - first.sizes.length,
    (_id, s) => {
      offsets.push(s.offset);
      sizes.push(s.size);
      times.push(s.decode + s.composition);
      durations.push(s.duration);
      keys.push(s.key ? 1 : 0);
    },
  );
  const join = <T extends Float64Array | Uint32Array | Uint8Array>(
    head: T,
    tail: readonly number[],
    make: (length: number) => T,
  ): T => {
    const out = make(head.length + tail.length);
    out.set(head);
    out.set(tail, head.length);
    return out;
  };
  return {
    offsets: join(first.offsets, offsets, (n) => new Float64Array(n)),
    sizes: join(first.sizes, sizes, (n) => new Uint32Array(n)),
    times: join(first.times, times, (n) => new Float64Array(n)),
    durations: join(first.durations, durations, (n) => new Float64Array(n)),
    keys: join(first.keys, keys, (n) => new Uint8Array(n)),
  };
}

/**
 * The video track of the MP4 file of `reader` (see the module's notes). `extended` also reads
 * what the application's video elements do not take yet (see `openMp4`).
 * @internal Only `readVideo` (the reference the media index is compared with) calls it.
 */
export function readMp4(reader: VideoReader, extended = false): DemuxedVideo {
  return readMp4Video(reader, openMp4(reader, extended));
}

/** The samples of `track` of `movie`: those of its tables, or when it has none, of its fragments. */
export function mp4TrackSamples(reader: VideoReader, movie: Mp4Movie, track: Mp4Track): Samples {
  const samples = tableSamples(reader, track.head.stbl, movie.fragmented);
  // A file whose tables hold samples is read from them (a hybrid file finalized after its fragments).
  if (movie.fragmented && samples.sizes.length === 0) {
    return withFragments(reader, movie, track.head.id, samples);
  }
  return samples;
}

/** The video track of the opened MP4 `movie`. */
export function readMp4Video(reader: VideoReader, movie: Mp4Movie): DemuxedVideo {
  const video = movie.video?.head;
  if (video === undefined) throw new VideoProblem('The file has no video track.');
  const entry = video.entry!;
  reader.need(entry.body, 28);
  const width = reader.u16(entry.body + 24);
  const height = reader.u16(entry.body + 26);
  const codec = videoCodec(reader, entry, width, height);

  const { timescale } = video;
  const { offsets, sizes, times, durations, keys } = mp4TrackSamples(reader, movie, movie.video!);
  const toUs = 1e6 / timescale;
  const delayUs = video.delay * 1e6;
  let endUs = 0;
  for (let i = 0; i < times.length; i++) {
    times[i] = Math.round((times[i]! - video.start) * toUs + delayUs);
    endUs = Math.max(endUs, times[i]! + Math.round(durations[i]! * toUs));
  }
  const audio = movie.sounds[0]?.head.entry;
  return {
    type: 'mp4',
    ...codec,
    width,
    height,
    audio: audio === undefined || audio === null ? null : audio.type.trim(),
    offsets,
    sizes,
    times,
    keys,
    durationUs: endUs,
  };
}
