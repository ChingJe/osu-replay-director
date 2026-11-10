/**
 * The video track of a WebM file (Matroska, RFC 9559, with WebM's codecs), read from its EBML
 * elements: the header's `DocType` (`webm` or `matroska`), the segment's `Info`
 * (`TimestampScale`, `Duration`), `Tracks` (the first video track and the first sound track) and
 * every `Cluster`'s blocks.
 *
 * Only VP8, VP9 and AV1 are taken. A track whose frames are compressed or encrypted
 * (`ContentEncodings`), and laced video blocks, are refused.
 */

import { damaged } from '../reader.ts';
import type { VideoReader } from '../reader.ts';
import type { DemuxedVideo } from '../track.ts';
import { VideoProblem } from '../video-info.ts';
import { readCluster } from './clusters.ts';
import type { Frames } from './clusters.ts';
import { ID, children, element, float, text, uint } from './elements.ts';
import type { Element } from './elements.ts';
import { readTrack, videoCodec } from './tracks.ts';
import type { Track } from './tracks.ts';

/** The bytes of a VP9 frame its header is read from. */
const FRAME_HEADER_BYTES = 16;

/** The video track of the WebM file of `reader` (see the module's notes). */
export function readWebm(reader: VideoReader): DemuxedVideo {
  const length = reader.length;
  const header = element(reader, 0, length);
  if (header.id !== ID.ebml || header.end === null) throw damaged('it has no EBML header');
  let docType = '';
  children(reader, header, (item) => {
    if (item.id === ID.docType) docType = text(reader, item);
  });
  if (docType !== 'webm' && docType !== 'matroska') {
    throw new VideoProblem('The file is not a WebM video.');
  }
  let at = header.end;
  let segment: (Element & { next: number }) | null = null;
  while (at < length) {
    const item = element(reader, at, length);
    if (item.id === ID.segment) {
      segment = item;
      break;
    }
    if (item.end === null) throw damaged('an element of unknown size is where none may be');
    at = item.end;
  }
  if (segment === null) throw damaged('it has no segment');
  const end = segment.end ?? length;

  let scale = 1_000_000;
  let declared = 0;
  let video: Track | null = null;
  let audio: Track | null = null;
  let tracksRead = false;
  const frames: Frames = { offsets: [], sizes: [], times: [], keys: [], durations: [] };
  for (at = segment.data; at < end;) {
    const item = element(reader, at, end);
    if (item.id === ID.cluster) {
      if (!tracksRead) throw damaged('its frames come before its tracks');
      at = readCluster(reader, item, end, video!.number, frames);
      continue;
    }
    if (item.end === null) throw damaged('an element of unknown size is where none may be');
    if (item.id === ID.info) {
      children(reader, item, (field) => {
        if (field.id === ID.timestampScale) scale = uint(reader, field);
        else if (field.id === ID.duration) declared = float(reader, field);
      });
    } else if (item.id === ID.tracks && !tracksRead) {
      children(reader, item, (entry) => {
        if (entry.id !== ID.trackEntry) return;
        const track = readTrack(reader, entry);
        if (track.type === 1) video ??= track;
        else if (track.type === 2) audio ??= track;
      });
      if (video === null) throw new VideoProblem('The file has no video track.');
      if ((video as Track).encoded) {
        throw new VideoProblem(
          'The video is compressed or encrypted inside its file, which is not supported.',
        );
      }
      tracksRead = true;
    }
    at = item.end;
  }
  if (video === null) throw new VideoProblem('The file has no video track.');
  if (scale <= 0) throw damaged('it has no timestamp scale');
  const track: Track = video;
  const count = frames.sizes.length;
  const first =
    count > 0
      ? reader.slice(frames.offsets[0]!, Math.min(frames.sizes[0]!, FRAME_HEADER_BYTES))
      : null;
  const toUs = scale / 1000;
  const times = Float64Array.from(frames.times, (time) => Math.round(time * toUs));
  // Where the last frame ends: its own duration, the track's, or the step before it.
  let endUs = 0;
  if (count > 0) {
    const sorted = [...times].sort((a, b) => a - b);
    const last = sorted[count - 1]!;
    const step = count > 1 ? last - sorted[count - 2]! : 0;
    const lastIndex = times.indexOf(last);
    const own = frames.durations[lastIndex]! * toUs;
    endUs =
      last +
      (own > 0
        ? Math.round(own)
        : track.defaultDuration > 0
          ? Math.round(track.defaultDuration / 1000)
          : step);
  }
  const declaredUs = Number.isFinite(declared) && declared > 0 ? Math.round(declared * toUs) : 0;
  return {
    type: 'webm',
    ...videoCodec(track, first),
    width: track.width,
    height: track.height,
    audio: audio === null ? null : (audio as Track).codecId || 'unknown',
    offsets: Float64Array.from(frames.offsets),
    sizes: Uint32Array.from(frames.sizes),
    times,
    keys: Uint8Array.from(frames.keys),
    durationUs: Math.max(endUs, declaredUs),
  };
}
