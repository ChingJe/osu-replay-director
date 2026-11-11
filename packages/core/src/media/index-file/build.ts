/**
 * Making the media index of a file: the container reader of its kind finds the video track and
 * the sound tracks that are read as they are, and `writeMediaIndex` writes them (see
 * `format.ts`). A file is read in one pass, a part at a time, so a file of any size is indexed
 * in the memory its tables need.
 */

import { assetTypeOfBytes } from '../../asset-magic.ts';
import { MEDIA_LIMITS } from '../limits.ts';
import { checkMp4Start, readMp4Video } from '../mp4/read.ts';
import { isMp4Family, openMp4 } from '../mp4/movie.ts';
import { mp4SoundSources } from '../mp4/sound-track.ts';
import { orientationOf } from '../mp4/video-facts.ts';
import { matroskaSources } from '../matroska/index-tracks.ts';
import { VideoReader } from '../reader.ts';
import type { VideoBytes } from '../reader.ts';
import { finishTrack } from '../track.ts';
import { VideoProblem } from '../video-info.ts';
import { writeMediaIndex } from './file.ts';
import type { IndexSource } from './file.ts';
import { videoSource } from './video-track.ts';

/** What tells a file apart from another of the same size: its size and the start, middle and end of its bytes (FNV-1a). */
export function fingerprintOf(file: VideoBytes): string {
  const size = file.length;
  const probe = 64 * 1024;
  let hash = 0x811c9dc5 ^ size;
  const add = (bytes: Uint8Array): void => {
    for (const byte of bytes) hash = Math.imul(hash ^ byte, 0x01000193);
  };
  for (const at of [0, Math.max(0, Math.floor(size / 2) - probe / 2), Math.max(0, size - probe)]) {
    add(file.read(at, Math.min(probe, size - at)));
  }
  return `${size.toString(16)}-${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * The tracks of the MP4 family file of `reader` as index sources. A file with neither a video
 * track nor a sound track that is read as it is has nothing to index.
 */
function mp4Sources(reader: VideoReader): Pick<IndexSource, 'video' | 'sounds'> {
  const movie = openMp4(reader, true);
  let video: IndexSource['video'] = null;
  if (movie.video !== null) {
    const demuxed = readMp4Video(reader, movie);
    // The first frame must be one a decoder can start from, as for any video the application reads.
    checkMp4Start(
      reader,
      finishTrack(demuxed, reader.length, { frames: reader.maxFrames, limits: false }),
    );
    video = videoSource(demuxed, orientationOf(reader, movie, movie.video.trak) ?? 0, reader);
  }
  return { video, sounds: mp4SoundSources(reader, movie) };
}

/**
 * The bytes of the media index of `file`, in parts to be written one after the other. `key` is
 * the file's name in the library. Throws a `VideoProblem` (a sentence for the user) when the file
 * is not a container read directly, or is damaged.
 */
export function buildMediaIndex(file: VideoBytes, key: string): Uint8Array[] {
  const reader = new VideoReader(file, MEDIA_LIMITS.parts, MEDIA_LIMITS.frames);
  const head =
    reader.length === 0 ? new Uint8Array(0) : reader.slice(0, Math.min(400, reader.length));
  let tracks: Pick<IndexSource, 'video' | 'sounds'>;
  if (isMp4Family(head)) tracks = mp4Sources(reader);
  else if (assetTypeOfBytes(head) === 'webm') tracks = matroskaSources(reader);
  else throw new VideoProblem('The file is not an MP4, MOV or Matroska file.');
  if (tracks.video === null && tracks.sounds.length === 0) {
    throw new VideoProblem('The file has no video or sound that can be read.');
  }
  return writeMediaIndex({
    key,
    fileBytes: reader.length,
    fingerprint: fingerprintOf(file),
    ...tracks,
  });
}
