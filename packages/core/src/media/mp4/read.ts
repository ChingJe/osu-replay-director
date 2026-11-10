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
import { damaged } from '../reader.ts';
import type { VideoReader } from '../reader.ts';
import type { DemuxedVideo } from '../track.ts';
import { VideoProblem } from '../video-info.ts';
import type { VideoTrack } from '../video-info.ts';
import { boxes } from './boxes.ts';
import { trackHead, videoCodec } from './describe.ts';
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

/** The video track of the MP4 file of `reader` (see the module's notes). */
export function readMp4(reader: VideoReader): DemuxedVideo {
  const top = boxes(reader, 0, reader.length);
  if (top[0]?.type !== 'ftyp') throw damaged('it does not start with ftyp');
  if (top.some((box) => box.type === 'moof')) {
    throw new VideoProblem(
      'Fragmented MP4 files are not supported: save the video as a plain MP4.',
    );
  }
  const moovs = top.filter((box) => box.type === 'moov');
  if (moovs.length !== 1)
    throw damaged(moovs.length === 0 ? 'it has no moov box' : 'it has two moov boxes');
  const moov = moovs[0]!;
  const inMoov = boxes(reader, moov.body, moov.end);
  if (inMoov.some((box) => box.type === 'mvex')) {
    throw new VideoProblem(
      'Fragmented MP4 files are not supported: save the video as a plain MP4.',
    );
  }
  const mvhd = inMoov.find((box) => box.type === 'mvhd');
  const movieTimescale =
    mvhd === undefined ? 0 : reader.u32(mvhd.body + (reader.u8(mvhd.body) === 1 ? 20 : 12));
  const heads = inMoov
    .filter((box) => box.type === 'trak')
    .map((trak) => trackHead(reader, trak, movieTimescale));
  const video = heads.find((head) => head.handler === 'vide' && head.entry !== null);
  if (video === undefined) throw new VideoProblem('The file has no video track.');
  const audio = heads.find((head) => head.handler === 'soun' && head.entry !== null);
  const entry = video.entry!;
  reader.need(entry.body, 28);
  const width = reader.u16(entry.body + 24);
  const height = reader.u16(entry.body + 26);
  const codec = videoCodec(reader, entry, width, height);

  const { stbl, timescale } = video;
  const sizes = sampleSizes(reader, stbl);
  const offsets = sampleOffsets(reader, stbl, sizes);
  const { times, durations } = decodeTimes(reader, stbl, sizes.length);
  addOffsets(reader, stbl, times);
  const keys = keyFrames(reader, stbl, sizes.length);
  const toUs = 1e6 / timescale;
  const delayUs = video.delay * 1e6;
  let endUs = 0;
  for (let i = 0; i < times.length; i++) {
    times[i] = Math.round((times[i]! - video.start) * toUs + delayUs);
    endUs = Math.max(endUs, times[i]! + Math.round(durations[i]! * toUs));
  }
  return {
    type: 'mp4',
    ...codec,
    width,
    height,
    audio: audio === undefined ? null : audio.entry!.type.trim(),
    offsets,
    sizes,
    times,
    keys,
    durationUs: endUs,
  };
}
