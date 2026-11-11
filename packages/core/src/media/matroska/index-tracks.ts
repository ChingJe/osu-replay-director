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
import { videoSource } from '../index-file/video-track.ts';
import { walkCluster } from './clusters.ts';
import type { BlockFrame, Frames } from './clusters.ts';
import { ID, element } from './elements.ts';
import { openMatroska, readInfo } from './open.ts';
import type { MatroskaFile } from './open.ts';
import { demuxedVideo } from './read.ts';
import { describeSound } from './tracks.ts';
import type { Track } from './tracks.ts';
import { readVorbisLayout, vorbisPacketStarts } from '../vorbis.ts';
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
  // Vorbis packets come in two sizes that only the headers and the packets themselves tell.
  const vorbis = codec === 'vorbis' && config !== null ? readVorbisLayout(config) : null;
  const starts =
    vorbis === null
      ? startFrames(codec, track, sampleRate, config, pcm, channels, frames, scaleUs, discardNs)
      : vorbisPacketStarts(vorbis, frames.sizes.length, (i) => reader.u8(frames.offsets[i]!));
  const first = frames.times[0] === undefined ? 0 : Math.round(frames.times[0] * scaleUs);
  return {
    codec,
    codecString,
    description: description === null ? null : toBase64(description),
    sampleRate,
    channels,
    primingFrames,
    // The first block's time: what the file says plays then is the first sample kept, after the
    // codec's delay (an Opus decoder's first samples are before it).
    startUs: first,
    outputFrames: starts.total,
    prerollUs,
    pcm,
    index,
    table: {
      offsets: Float64Array.from(frames.offsets),
      sizes,
      times: starts.starts,
      flags: new Uint8Array(sizes.length).fill(FLAG_KEY),
    },
  };
}

/** The bytes of a sample frame of each PCM format. */
const PCM_BYTES = { u8: 1, s16: 2, s24: 3, s32: 4, f32: 4, f64: 8 } as const;

/** How many samples each packet of a track gives, for the codecs whose packets all give the same. */
function constantSamples(
  codec: SoundSource['codec'],
  config: Uint8Array | null,
  sampleRate: number,
): number | null {
  switch (codec) {
    case 'aac': {
      const type = config === null ? null : parseAudioConfig(config)?.objectType;
      return type === 5 || type === 29 ? 2048 : 1024;
    }
    case 'mp3':
      return sampleRate >= 32000 ? 1152 : 576;
    case 'flac': {
      // 'fLaC', a metadata block header, then STREAMINFO: the smallest and largest block size.
      if (config === null || config.length < 12) return null;
      const min = (config[8]! << 8) | config[9]!;
      const max = (config[10]! << 8) | config[11]!;
      return min === max && min > 0 ? min : null;
    }
    default:
      return null;
  }
}

/** The samples of the frames an Opus packet may hold (2.5, 5, 10, 20, 40 and 60 ms at 48 kHz). */
const OPUS_FRAME_SAMPLES = [120, 240, 480, 960, 1920, 2880] as const;

/**
 * The samples of each packet of an Opus track whose blocks come without a duration: the usual
 * frame size nearest to the time between most of its blocks (an encoder makes its packets one
 * size; the times are in milliseconds, so the sum of the sizes is more exact than the times).
 * Null when the track has too few blocks to tell.
 */
function opusStep(frames: Frames, scaleUs: number): number | null {
  const steps: number[] = [];
  for (let i = 1; i < Math.min(frames.times.length, 200); i++) {
    steps.push(((frames.times[i]! - frames.times[i - 1]!) * scaleUs * 48000) / 1e6);
  }
  if (steps.length < 3) return null;
  steps.sort((a, b) => a - b);
  const median = steps[steps.length >> 1]!;
  let best: number = OPUS_FRAME_SAMPLES[0];
  for (const size of OPUS_FRAME_SAMPLES)
    if (Math.abs(size - median) < Math.abs(best - median)) best = size;
  // Only when the blocks agree with it to a few milliseconds.
  return Math.abs(best - median) <= 144 ? best : null;
}

/**
 * The number of the decoded sample each packet starts at, and how many samples all give: by the
 * codec's own packet size when it has one, else by the track's default duration, else by the
 * blocks' times (rounded to a sample: the times are in milliseconds, so this may be off by a few
 * samples at a block). The last packet of the second and third kind ends where its block's
 * duration says, else as long as the one before it; the end of the sound is cut by the padding
 * the last block says to discard (an Opus encoder pads its last packet).
 */
function startFrames(
  codec: SoundSource['codec'],
  track: Track,
  sampleRate: number,
  config: Uint8Array | null,
  pcm: PcmLayout | null,
  channels: number,
  frames: Frames,
  scaleUs: number,
  discardNs: number,
): { starts: Float64Array; total: number } {
  const count = frames.sizes.length;
  const starts = new Float64Array(count);
  let each: number | null = constantSamples(codec, config, sampleRate);
  if (each === null && track.defaultDuration > 0) {
    each = Math.round((track.defaultDuration * sampleRate) / 1e9);
  }
  if (each === null && codec === 'opus') each = opusStep(frames, scaleUs);
  let total = 0;
  for (let i = 0; i < count; i++) {
    starts[i] = total;
    if (pcm !== null) total += Math.floor(frames.sizes[i]! / (PCM_BYTES[pcm.format] * channels));
    else if (each !== null) total += each;
    else if (i + 1 < count) {
      total = Math.round(((frames.times[i + 1]! - frames.times[0]!) * scaleUs * sampleRate) / 1e6);
    } else {
      const own = Math.round((frames.durations[i]! * scaleUs * sampleRate) / 1e6);
      total += own > 0 ? own : i > 0 ? starts[i]! - starts[i - 1]! : 0;
    }
  }
  const padding = Math.round((discardNs * sampleRate) / 1e9);
  return { starts, total: count === 0 ? 0 : Math.max(starts[count - 1]!, total - padding) };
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
    videoSourceOut = videoSource(demuxed, orientationOfRoll(video.roll) ?? 0, reader);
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
