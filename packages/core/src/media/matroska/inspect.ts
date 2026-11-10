/**
 * The facts about a Matroska or WebM file: the video track and every sound track, how long it
 * plays, and the frame rate (see `scanMatroska`).
 */

import type { MediaFacts, SoundFacts } from '../facts.ts';
import type { VideoReader } from '../reader.ts';
import { openMatroska } from './open.ts';
import { scanMatroska } from './scan.ts';
import { describeSound } from './tracks.ts';
import { matroskaVideoFacts } from './video-facts.ts';

/** The facts about the Matroska or WebM file of `reader`; throws a `VideoProblem` when it cannot be read. */
export function inspectMatroska(reader: VideoReader): MediaFacts {
  const file = openMatroska(reader, true);
  const video = file.tracks.find((track) => track.type === 1) ?? null;
  const sounds: SoundFacts[] = file.tracks
    .filter((track) => track.type === 2)
    .map(describeSound)
    .map((sound, index) => ({
      index,
      codec: sound.info.codec,
      codecId: sound.codecId,
      codecName: sound.info.name,
      direct: sound.info.direct,
      channels: sound.channels,
      sampleRate: sound.sampleRate,
      bitDepth: sound.bitDepth,
      name: sound.name,
      language: sound.language,
      encrypted: sound.encrypted,
    }));
  const scan = scanMatroska(reader, file, video);
  const noTracks = !file.tracksRead || (video === null && sounds.length === 0);
  return {
    kind: video === null ? 'audio' : 'video',
    container: file.docType === 'webm' ? 'webm' : video === null ? 'mka' : 'matroska',
    fragmented: false,
    durationMs: scan.durationMs,
    video:
      video === null
        ? null
        : matroskaVideoFacts(video, scan.firstFrame, scan.frames, scan.frameRate),
    sounds,
    image: null,
    problem: noTracks ? 'The file has no video or sound track.' : null,
  };
}
