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
import { constantSamples, opusSamples, placePackets } from '../sound-packets.ts';
import { VideoProblem } from '../video-info.ts';
import { child, entries, head, required, u64 } from './boxes.ts';
import type { Box } from './boxes.ts';
import type { Mp4Movie, Mp4Track } from './movie.ts';
import { mp4TrackSamples } from './read.ts';
import type { Samples } from './read.ts';
import { readVorbisLayout, vorbisPacketSamples } from '../vorbis.ts';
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
 * The chunks of a PCM track whose sample frames have `frameBytes` bytes: where each starts, how
 * many sample table entries it holds, and the bytes of an entry. Needs a table of one size for
 * every entry, which PCM tracks have. An entry is a sample frame; the size stated is not that of
 * one in every file (QuickTime files with uncompressed sound may state 1), so it counts only when
 * whole frames have it.
 */
function pcmChunks(
  reader: VideoReader,
  stbl: Box,
  frameBytes: number,
): { offsets: number[]; counts: number[]; entryBytes: number } {
  const stsz = required(reader, stbl, 'stsz');
  const fields = head(reader, stsz, 12);
  const stated = fields.getUint32(4);
  const total = fields.getUint32(8);
  if (stated === 0) throw new VideoProblem('This PCM sound has no fixed sample size.');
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
  return { offsets, counts, entryBytes: stated % frameBytes === 0 ? stated : frameBytes };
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

/**
 * What the decoder gives that is not played, and when the first sample played plays, for sound
 * that starts `later` samples into the media: the edit list starts after a codec's priming, and
 * Opus' pre-skip is never played, also where the edit list starts inside it.
 */
function played(
  info: Mp4Track['head'],
  sound: Mp4Sound,
  sampleRate: number,
  later: number,
): Pick<SoundSource, 'primingFrames' | 'startUs'> {
  const editStart = Math.max(0, Math.round((info.start * sampleRate) / info.timescale));
  const priming = Math.max(0, Math.round(editStart - later), sound.preSkip);
  return {
    primingFrames: priming,
    startUs: Math.round(info.delay * 1e6 + ((later + priming - editStart) * 1e6) / sampleRate),
  };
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
  const common = {
    codec: sound.info.codec as SoundSource['codec'],
    codecString: codecString(sound),
    description: sound.description === null ? null : toBase64(sound.description),
    sampleRate,
    channels,
    prerollUs: 0,
    pcm: sound.pcm,
    index,
  };
  if (sound.info.codec === 'pcm') {
    if (sound.pcm === null) return null;
    const frameBytes = PCM_BYTES[sound.pcm.format] * channels;
    const { offsets, counts, entryBytes } = pcmChunks(reader, info.stbl, frameBytes);
    const sizes = Uint32Array.from(counts, (count) => count * entryBytes);
    const starts = new Float64Array(sizes.length);
    let frames = 0;
    for (let i = 0; i < sizes.length; i++) {
      starts[i] = frames;
      frames += Math.floor(sizes[i]! / frameBytes);
    }
    return {
      ...common,
      ...played(info, sound, sampleRate, 0),
      outputFrames: frames,
      table: { offsets, sizes, times: starts, flags: new Uint8Array(sizes.length).fill(FLAG_KEY) },
    };
  }
  const table = mp4TrackSamples(reader, movie, track);
  const tick = sampleRate / info.timescale;
  const durations = Float64Array.from(table.durations, (duration) => duration * tick);
  const last = durations.length - 1;
  const lengths = packetSamples(reader, sound, sampleRate, table, durations);
  const { starts, samples, later } = placePackets({
    times: Float64Array.from(table.times, (time) => time * tick),
    samples: lengths,
    lastSamples: Math.round(durations[last] ?? 0),
    sampleRate,
    tick,
  });
  return {
    ...common,
    ...played(info, sound, sampleRate, later),
    outputFrames: last < 0 ? 0 : starts[last]! + samples[last]!,
    table: {
      offsets: table.offsets,
      sizes: table.sizes,
      times: starts,
      samples,
      flags: new Uint8Array(starts.length).fill(FLAG_KEY),
    },
  };
}

/**
 * How many samples each packet of a track decodes to; null when only the times tell. The last one
 * is cut where the file says it ends.
 */
function packetSamples(
  reader: VideoReader,
  sound: Mp4Sound,
  sampleRate: number,
  table: Pick<Samples, 'offsets' | 'sizes'>,
  durations: Float64Array,
): Uint32Array | null {
  const { codec } = sound.info;
  if (codec === 'vorbis') {
    const layout = sound.description === null ? null : readVorbisLayout(sound.description);
    if (layout === null) return null;
    const firstByte = (i: number): number => reader.u8(table.offsets[i]!);
    return endingAt(vorbisPacketSamples(layout, durations.length, firstByte), durations);
  }
  const usual = constantSamples(codec, sound.description, sampleRate);
  if (usual === null && codec !== 'opus') return null;
  const samples = new Uint32Array(durations.length).fill(usual ?? 0);
  if (usual === null) {
    // The packets are all over the file: one that lasts as long as the one before it is taken to
    // be of its size, so that the whole file is not read for them.
    for (let i = 0; i < samples.length; i++) {
      samples[i] =
        i > 0 && durations[i] === durations[i - 1]
          ? samples[i - 1]!
          : opusSamples(reader, table.offsets[i]!, table.sizes[i]!, sampleRate);
    }
  }
  return endingAt(samples, durations);
}

/** `samples`, the last packet's cut to where the track ends. */
function endingAt(samples: Uint32Array, durations: Float64Array): Uint32Array {
  const last = samples.length - 1;
  const end = Math.round(durations[last] ?? 0);
  if (end > 0) samples[last] = Math.min(samples[last]!, end);
  return samples;
}
