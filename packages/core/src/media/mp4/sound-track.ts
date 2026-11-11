/**
 * The sound tracks of an MP4 family file as the records of a media index: the packets of each
 * (their places and times on the file's clock, the track's edit list applied as it is for video)
 * and what a decoder needs (the codec, its configuration, the rate and channels, the samples the
 * codec's delay puts first).
 *
 * PCM tracks keep one sample table entry for each sample frame, so a file of hours would have
 * hundreds of millions of them: the chunks of the file are the records of a PCM track instead,
 * each as many frames as the chunk holds.
 */

import type { IndexSource } from '../index-file/file.ts';
import { FLAG_KEY } from '../index-file/format.ts';
import { toBase64 } from '../index-file/base64.ts';
import { MEDIA_LIMITS } from '../limits.ts';
import { damaged } from '../reader.ts';
import type { VideoReader } from '../reader.ts';
import { VideoProblem } from '../video-info.ts';
import { child, entries, head, required, u64 } from './boxes.ts';
import type { Box } from './boxes.ts';
import type { Mp4Movie, Mp4Track } from './movie.ts';
import { mp4TrackSamples } from './read.ts';
import { soundEntry } from './sound.ts';
import type { Mp4Sound } from './sound.ts';

type SoundSource = IndexSource['sounds'][number];

/** The bytes of a sample frame (all channels) of a PCM layout. */
const PCM_BYTES = { u8: 1, s16: 2, s24: 3, s32: 4, f32: 4, f64: 8 } as const;

/** The WebCodecs name of the codec of `sound`, and whether the file's sound can be given to a decoder at all. */
function codecString(sound: Mp4Sound): string {
  switch (sound.info.codec) {
    case 'aac':
      return `mp4a.40.${sound.audioType ?? 2}`;
    case 'pcm':
      return 'pcm';
    default:
      return sound.info.codec;
  }
}

/**
 * The chunks of a PCM track: where each starts, how many sample table entries it holds. Needs a
 * table of one size for every entry (the size of a sample frame), which PCM tracks have.
 */
function pcmChunks(
  reader: VideoReader,
  stbl: Box,
): { offsets: number[]; counts: number[]; entryBytes: number } {
  const stsz = required(reader, stbl, 'stsz');
  const fields = head(reader, stsz, 12);
  const entryBytes = fields.getUint32(4);
  const total = fields.getUint32(8);
  if (entryBytes === 0) throw new VideoProblem('This PCM sound has no fixed sample size.');
  const stco = child(reader, stbl, 'stco');
  const co64 = stco === null ? child(reader, stbl, 'co64') : null;
  const box = stco ?? co64;
  if (box === null) throw damaged('it has no chunk offsets');
  const chunks = head(reader, box, 8).getUint32(4);
  const wide = co64 !== null;
  const chunkTable = entries(reader, box, box.body + 8, chunks, wide ? 8 : 4);
  const stsc = required(reader, stbl, 'stsc');
  const runs = head(reader, stsc, 8).getUint32(4);
  const runTable = entries(reader, stsc, stsc.body + 8, runs, 12);
  const offsets: number[] = [];
  const counts: number[] = [];
  let left = total;
  for (let run = 0; run < runs && left > 0; run++) {
    const first = runTable.getUint32(run * 12) - 1;
    const perChunk = runTable.getUint32(run * 12 + 4);
    const next = run + 1 < runs ? runTable.getUint32(run * 12 + 12) - 1 : chunks;
    if (first < 0 || next <= first || next > chunks)
      throw damaged('its chunk table is out of order');
    for (let chunk = first; chunk < next && left > 0; chunk++) {
      const count = Math.min(perChunk, left);
      offsets.push(wide ? u64(chunkTable, chunk * 8) : chunkTable.getUint32(chunk * 4));
      counts.push(count);
      left -= count;
    }
  }
  return { offsets, counts, entryBytes };
}

/** The index's sound tracks of the opened MP4 `movie`, in the order of the file. */
export function mp4SoundSources(reader: VideoReader, movie: Mp4Movie): SoundSource[] {
  const sources: SoundSource[] = [];
  for (const [index, track] of movie.sounds.entries()) {
    if (sources.length >= MEDIA_LIMITS.soundTracks) break;
    const sound = soundEntry(reader, track.head.entry!, track.head.name);
    if (!sound.info.direct || sound.encrypted) continue;
    const source = soundSource(reader, movie, track, sound, index);
    if (source !== null) sources.push(source);
  }
  return sources;
}

/** One sound track as a source; null when the track holds no sound that is read as it is. */
function soundSource(
  reader: VideoReader,
  movie: Mp4Movie,
  track: Mp4Track,
  sound: Mp4Sound,
  index: number,
): SoundSource | null {
  const { head: info } = track;
  const channels = sound.channels ?? 0;
  const sampleRate = sound.sampleRate ?? 0;
  if (!(channels > 0 && sampleRate > 0)) return null;
  // The edit list's start is decoder output that is not played (a codec's priming); its delay is
  // when the first sample that is played does.
  const editStart = Math.max(0, Math.round((info.start * sampleRate) / info.timescale));
  const common = {
    codec: sound.info.codec as SoundSource['codec'],
    codecString: codecString(sound),
    description: sound.description === null ? null : toBase64(sound.description),
    sampleRate,
    channels,
    primingFrames: editStart > 0 ? editStart : sound.preSkip,
    startUs: Math.round(info.delay * 1e6),
    prerollUs: 0,
    pcm: sound.pcm,
    index,
  };
  if (sound.info.codec === 'pcm') {
    if (sound.pcm === null) return null;
    const { offsets, counts, entryBytes } = pcmChunks(reader, info.stbl);
    const frameBytes = PCM_BYTES[sound.pcm.format] * channels;
    const sizes = Uint32Array.from(counts, (count) => count * entryBytes);
    const starts = new Float64Array(sizes.length);
    let frames = 0;
    for (let i = 0; i < sizes.length; i++) {
      starts[i] = frames;
      frames += Math.floor(sizes[i]! / frameBytes);
    }
    return {
      ...common,
      outputFrames: frames,
      table: { offsets, sizes, times: starts, flags: new Uint8Array(sizes.length).fill(FLAG_KEY) },
    };
  }
  const samples = mp4TrackSamples(reader, movie, track);
  const starts = new Float64Array(samples.times.length);
  let frames = 0;
  for (let i = 0; i < starts.length; i++) {
    starts[i] = frames;
    frames += Math.round((samples.durations[i]! * sampleRate) / info.timescale);
  }
  return {
    ...common,
    outputFrames: frames,
    table: {
      offsets: samples.offsets,
      sizes: samples.sizes,
      times: starts,
      flags: new Uint8Array(starts.length).fill(FLAG_KEY),
    },
  };
}
