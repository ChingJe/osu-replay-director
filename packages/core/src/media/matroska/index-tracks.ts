/**
 * The tracks of a Matroska or WebM file as the records of a media index: one pass over the
 * clusters gives the blocks of the video track and of every sound track that is read as it is,
 * as they are in the file (the times are the blocks' own, which already hold what the file's
 * writer put before the start of a sound that has a delay).
 */

import { toBase64 } from '../index-file/base64.ts';
import { MEDIA_LIMITS } from '../limits.ts';
import type { IndexSource } from '../index-file/file.ts';
import { FLAG_KEY } from '../index-file/format.ts';
import type { PcmLayout } from '../sound-codecs.ts';
import { parseAudioConfig } from '../sound-codecs.ts';
import { damaged } from '../reader.ts';
import type { VideoReader } from '../reader.ts';
import { VideoProblem } from '../video-info.ts';
import { finishedVideo, videoSource } from '../index-file/video-track.ts';
import { walkCluster } from './clusters.ts';
import type { BlockFrame, Frames } from './clusters.ts';
import { ID, element } from './elements.ts';
import { openMatroska, readInfo } from './open.ts';
import type { MatroskaFile } from './open.ts';
import { demuxedVideo } from './read.ts';
import { describeSound } from './tracks.ts';
import type { Track } from './tracks.ts';
import { constantSamples, flacSamples, opusSamples, placePackets } from '../sound-packets.ts';
import type { PlacedPackets } from '../sound-packets.ts';
import { readVorbisLayout, vorbisPacketSamples } from '../vorbis.ts';
import { orientationOfRoll } from './video-facts.ts';

type SoundSource = IndexSource['sounds'][number];

/** The layout of a PCM track by its codec id and bit depth; null for one that is not read. */
function pcmLayout(codecId: string, bitDepth: number): PcmLayout | null {
  if (codecId === 'A_PCM/INT/LIT' || codecId === 'A_PCM/INT/BIG') {
    const bigEndian = codecId.endsWith('BIG');
    if (bitDepth === 8) return { format: 'u8', bigEndian: false };
    if (bitDepth === 16) return { format: 's16', bigEndian };
    if (bitDepth === 24) return { format: 's24', bigEndian };
    if (bitDepth === 32) return { format: 's32', bigEndian };
    return null;
  }
  if (codecId === 'A_PCM/FLOAT/IEEE') {
    if (bitDepth === 32) return { format: 'f32', bigEndian: false };
    if (bitDepth === 64) return { format: 'f64', bigEndian: false };
  }
  return null;
}

function newFrames(): Frames {
  return { offsets: [], sizes: [], times: [], keys: [], durations: [] };
}

/** What one sound track of the file is, as a source (the table is filled in by the caller); null for a track not read as it is. */
function soundOf(
  reader: VideoReader,
  track: Track,
  index: number,
  scaleUs: number,
  frames: Frames,
  discardNs: number,
): SoundSource | null {
  const sound = describeSound(track);
  if (!sound.info.direct || sound.encrypted || track.encoded) return null;
  const channels = sound.channels ?? 0;
  const sampleRate = sound.sampleRate ?? 0;
  if (!(channels > 0 && sampleRate > 0)) return null;
  const codec = sound.info.codec as SoundSource['codec'];
  const config = track.codecPrivate;
  let codecString: string = codec;
  let description: Uint8Array | null = null;
  let primingFrames = 0;
  let prerollUs = 0;
  let pcm: PcmLayout | null = null;
  switch (codec) {
    case 'aac':
      codecString = `mp4a.40.${(config === null ? null : parseAudioConfig(config)?.objectType) ?? 2}`;
      description = config;
      break;
    case 'opus':
      description = config;
      // The pre-skip of the header, else the delay the track gives (nanoseconds at 48 kHz).
      primingFrames =
        config !== null && config.length >= 12
          ? config[10]! | (config[11]! << 8)
          : Math.round((track.codecDelay * 48000) / 1e9);
      prerollUs = Math.round(track.seekPreRoll / 1000);
      break;
    case 'vorbis':
    case 'flac':
      description = config;
      break;
    case 'pcm':
      pcm = pcmLayout(track.codecId, track.bitDepth);
      if (pcm === null) return null;
      codecString = 'pcm';
      break;
    default:
      break;
  }
  const sizes = Uint32Array.from(frames.sizes);
  const placed = placedPackets(
    frames,
    packetSamples(reader, codec, track, sampleRate, pcm, channels, frames),
    sampleRate,
    scaleUs,
  );
  const startUs = (frames.times[0] ?? 0) * scaleUs + (placed.later * 1e6) / sampleRate;
  return {
    codec,
    codecString,
    description: description === null ? null : toBase64(description),
    sampleRate,
    channels,
    primingFrames,
    // The first block's time: what the file says plays then is the first sample kept, after the
    // codec's delay (an Opus decoder's first samples are before it).
    startUs: Math.round(startUs),
    outputFrames: outputEnd(placed, Math.round((discardNs * sampleRate) / 1e9)),
    prerollUs,
    pcm,
    index,
    table: {
      offsets: Float64Array.from(frames.offsets),
      sizes,
      times: placed.starts,
      ...(pcm === null ? { samples: placed.samples } : {}),
      flags: new Uint8Array(sizes.length).fill(FLAG_KEY),
    },
  };
}

/** The bytes of a sample frame of each PCM format. */
const PCM_BYTES = { u8: 1, s16: 2, s24: 3, s32: 4, f32: 4, f64: 8 } as const;

/**
 * How many samples each packet of a track decodes to: by its size for PCM, by its first bytes for
 * Opus, FLAC and Vorbis, by the codec for AAC and MP3, else by the track's default duration. Null when only the blocks' times tell.
 */
function packetSamples(
  reader: VideoReader,
  codec: SoundSource['codec'],
  track: Track,
  sampleRate: number,
  pcm: PcmLayout | null,
  channels: number,
  frames: Frames,
): Uint32Array | null {
  const { offsets, sizes } = frames;
  const config = track.codecPrivate;
  const usual =
    constantSamples(codec, config, sampleRate) ??
    (track.defaultDuration > 0 ? Math.round((track.defaultDuration * sampleRate) / 1e9) : null);
  if (pcm !== null) {
    const frameBytes = PCM_BYTES[pcm.format] * channels;
    return Uint32Array.from(sizes, (size) => Math.floor(size / frameBytes));
  }
  if (codec === 'opus') {
    return Uint32Array.from(sizes, (size, i) => opusSamples(reader, offsets[i]!, size, sampleRate));
  }
  if (codec === 'vorbis' && config !== null) {
    const layout = readVorbisLayout(config);
    if (layout !== null) {
      return vorbisPacketSamples(layout, sizes.length, (i) => reader.u8(offsets[i]!));
    }
  }
  if (codec === 'flac') {
    // The last frame is shorter than the others, whatever the settings say.
    const own = sizes.map((size, i) => flacSamples(reader, offsets[i]!, size) ?? usual);
    return own.includes(null) ? null : Uint32Array.from(own as number[]);
  }
  return usual === null ? null : new Uint32Array(sizes.length).fill(usual);
}

/** Where the packets of a track start, by their samples and the blocks' times. */
function placedPackets(
  frames: Frames,
  samples: Uint32Array | null,
  sampleRate: number,
  scaleUs: number,
): PlacedPackets {
  const tick = (scaleUs * sampleRate) / 1e6;
  return placePackets({
    times: Float64Array.from(frames.times, (time) => time * tick),
    samples,
    lastSamples: Math.round((frames.durations.at(-1) ?? 0) * tick),
    sampleRate,
    tick,
  });
}

/** Where the sound of the packets ends, less the `padding` that the last one is to be cut by (an Opus encoder pads it). */
function outputEnd({ starts, samples }: PlacedPackets, padding: number): number {
  const last = starts.length - 1;
  return last < 0 ? 0 : Math.max(starts[last]!, starts[last]! + samples[last]! - padding);
}

/** The index's tracks of the Matroska or WebM file of `reader`. */
export function matroskaSources(
  reader: VideoReader,
): Pick<IndexSource, 'video' | 'sounds'> & { durationUs: number } {
  const file: MatroskaFile = openMatroska(reader, true);
  const video = file.tracks.find((track) => track.type === 1) ?? null;
  const sounds = file.tracks.filter((track) => track.type === 2).slice(0, MEDIA_LIMITS.soundTracks);
  if (file.tracksRead && video === null && sounds.length === 0) {
    throw new VideoProblem('The file has no video or sound track.');
  }
  if (video?.encoded) {
    throw new VideoProblem(
      'The video is compressed or encrypted inside its file, which is not supported.',
    );
  }
  if (file.firstCluster !== null && !file.tracksRead)
    throw damaged('its frames come before its tracks');
  const found = new Map<number, Frames>();
  for (const track of [...(video === null ? [] : [video]), ...sounds])
    found.set(track.number, newFrames());
  // The time between the frames of a laced block is the track's default duration.
  const steps = new Map<number, number>();
  for (const track of sounds) {
    if (track.defaultDuration > 0) steps.set(track.number, track.defaultDuration / file.scale);
  }
  const limit = reader.maxFrames;
  const discards = new Map<number, number>();
  const onFrame = (frame: BlockFrame): void => {
    const frames = found.get(frame.track);
    if (frames === undefined) return;
    if (frame.laced && frame.track === video?.number) {
      throw new VideoProblem('The video uses laced frames, which are not supported.');
    }
    if (frames.sizes.length >= limit)
      throw new VideoProblem(`The file has more than ${limit} frames.`);
    frames.offsets.push(frame.offset);
    frames.sizes.push(frame.size);
    frames.times.push(frame.time);
    frames.keys.push(frame.key ? 1 : 0);
    frames.durations.push(frame.duration);
    // The padding of the last block is the one that counts.
    discards.set(frame.track, frame.discard);
  };
  const { end } = file;
  for (let at = file.firstCluster ?? end; at < end;) {
    const item = element(reader, at, end, true);
    if (item.id === ID.cluster) {
      at = walkCluster(reader, item, end, { tolerant: true, only: null, steps }, onFrame);
      continue;
    }
    if (item.cut) break;
    if (item.end === null) throw damaged('an element of unknown size is where none may be');
    if (item.id === ID.info) readInfo(reader, item, file);
    at = item.end;
  }
  if (file.scale <= 0) throw damaged('it has no timestamp scale');
  const scaleUs = file.scale / 1000;
  let videoSourceOut: IndexSource['video'] = null;
  let durationUs = 0;
  if (video !== null) {
    const demuxed = demuxedVideo(
      reader,
      file,
      video,
      found.get(video.number)!,
      sounds[0] ?? null,
      true,
    );
    durationUs = demuxed.durationUs;
    videoSourceOut = videoSource(
      finishedVideo(demuxed, reader),
      orientationOfRoll(video.roll) ?? 0,
      reader,
    );
  }
  const soundSources: SoundSource[] = [];
  for (const [index, track] of sounds.entries()) {
    const source = soundOf(
      reader,
      track,
      index,
      scaleUs,
      found.get(track.number)!,
      discards.get(track.number) ?? 0,
    );
    if (source !== null) soundSources.push(source);
  }
  return { video: videoSourceOut, sounds: soundSources, durationUs };
}
