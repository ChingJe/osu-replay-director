/**
 * The facts about an MP4 family file (MP4, M4V, M4A, QuickTime MOV, fragmented or not): which
 * kind it is, how long it plays, its video track and each of its sound tracks. Only the boxes
 * that describe the tracks are read, never the table of every sample (the frame count and rate
 * come from the runs of the decode time table, or from the fragments one by one).
 */

import type { MediaFacts, SoundFacts } from '../facts.ts';
import type { VideoReader } from '../reader.ts';
import { openMp4 } from './movie.ts';
import { mp4Sounds } from './movie.ts';
import { movieTimings } from './timing.ts';
import { mp4VideoFacts } from './video-facts.ts';

/** The facts about the MP4 family file of `reader`; throws a `VideoProblem` when it cannot be read. */
export function inspectMp4(reader: VideoReader): MediaFacts {
  const movie = openMp4(reader, true);
  const tracks = [...(movie.video === null ? [] : [movie.video]), ...movie.sounds];
  // One look at the tables and the fragments for every track.
  const timings = movieTimings(reader, movie, tracks);
  const video =
    movie.video === null ? null : mp4VideoFacts(reader, movie, timings.get(movie.video)!);
  const sounds: SoundFacts[] = mp4Sounds(reader, movie).map((sound, index) => ({
    index,
    codec: sound.info.codec,
    codecId: sound.entry,
    codecName: sound.info.name,
    direct: sound.info.direct,
    channels: sound.channels,
    sampleRate: sound.sampleRate,
    bitDepth: sound.bitDepth,
    name: sound.name,
    language: null,
    encrypted: sound.encrypted,
  }));
  const seconds = Math.max(0, ...[...timings.values()].map((timing) => timing.seconds));
  return {
    kind: video === null ? 'audio' : 'video',
    container: movie.family,
    fragmented: movie.fragmented,
    durationMs: seconds > 0 ? seconds * 1000 : null,
    video,
    sounds,
    image: null,
    problem: video === null && sounds.length === 0 ? 'The file has no video or sound track.' : null,
  };
}
