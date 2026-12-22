/**
 * Where on its track's clock each packet of a sound starts. A codec's packets say how many
 * samples they decode to, and a container says when each plays, rounded to the steps of its
 * clock. In an ordinary file the two agree and each packet starts where the one before it ends.
 * In a file made of clips joined together, or saved after packets were lost, they do not: the
 * packet after a hole starts at its own time and nothing is heard before it, and a packet that
 * starts before the end of the one before it cuts that one off.
 */

import type { SoundCodec } from './sound-codecs.ts';
import { parseAudioConfig } from './sound-codecs.ts';
import type { VideoReader } from './reader.ts';
import { flacHeaderSamples } from './flac.ts';
import { opusPacketSamples } from './opus.ts';

/**
 * How far the count of the samples may be from the times of the file before the times are
 * followed, ms: a recorder's times shake by a few milliseconds around the sound it saved without
 * a break, and following each would put a click there. A sound this much off its picture is not
 * noticed, and a single lost packet of AAC, MP3 or Opus (20 ms and more) is.
 */
const SLACK_MS = 10;

export interface SoundPackets {
  /** When each packet plays by the file, in samples, from any origin. */
  times: ArrayLike<number>;
  /** How many samples each decodes to; null when only the times tell. */
  samples: Uint32Array | null;
  /** Without `samples`: those of the last packet, 0 for as many as the one before it. */
  lastSamples: number;
  sampleRate: number;
  /** The step of the file's clock, in samples. */
  tick: number;
}

export interface PlacedPackets {
  /** The sample each packet's own first sample is, never before that of the packet before. */
  starts: Float64Array;
  samples: Uint32Array;
}

/** Where the packets start, counted from the first one that gives samples. */
export function placePackets(sound: SoundPackets): PlacedPackets {
  const { times } = sound;
  const count = times.length;
  const slack = (SLACK_MS * sound.sampleRate) / 1000 + sound.tick;
  const samples = sound.samples ?? timedSamples(times, sound.lastSamples);
  const starts = new Float64Array(count);
  // A packet that gives nothing (the first of a Vorbis stream) has a time all the same.
  const first = Math.max(
    0,
    samples.findIndex((given) => given > 0),
  );
  let origin = times[first] ?? 0;
  let next = 0;
  for (let i = 0; i < count; i++) {
    let start = next;
    if (i > first) {
      const step = times[i]! - times[i - 1]!;
      const at = Math.round(times[i]! - origin);
      // Packets of one time have no time of their own (frames in one Matroska block), and times
      // that run back (a stream that began again) say nothing of the sound before them.
      if (step < 0) origin = times[i]! - next;
      else if (step > 0 && Math.abs(at - next) > slack) start = Math.max(starts[i - 1]!, at);
    }
    starts[i] = start;
    next = start + samples[i]!;
  }
  return { starts, samples };
}

/** The samples of packets that last until the next one's time. */
function timedSamples(times: ArrayLike<number>, last: number): Uint32Array {
  const samples = new Uint32Array(times.length);
  const at = (i: number): number => Math.round(times[i]! - times[0]!);
  const end = samples.length - 1;
  for (let i = 0; i < end; i++) samples[i] = Math.max(0, at(i + 1) - at(i));
  if (end >= 0) samples[end] = last > 0 ? last : (samples[end - 1] ?? 0);
  return samples;
}

/** How many samples every packet of a sound decodes to, for the codecs and settings (`config`) that have one size; else null. */
export function constantSamples(
  codec: SoundCodec,
  config: Uint8Array | null,
  sampleRate: number,
): number | null {
  switch (codec) {
    case 'aac': {
      const audio = config === null ? null : parseAudioConfig(config);
      if (audio === null) return 1024;
      return audio.objectType === 5 || audio.objectType === 29
        ? audio.frameSamples * 2
        : audio.frameSamples;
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

/** The samples the Opus packet of `size` bytes at `offset` decodes to at `sampleRate`: its first bytes say. */
export function opusSamples(
  reader: VideoReader,
  offset: number,
  size: number,
  sampleRate: number,
): number {
  const toc = reader.u8(offset);
  const counted = size > 1 && (toc & 3) === 3 ? reader.u8(offset + 1) : 0;
  return Math.round((opusPacketSamples(toc, counted) * sampleRate) / 48000);
}

/** The samples the FLAC frame of `size` bytes at `offset` decodes to; null when it does not start as a frame does. */
export function flacSamples(reader: VideoReader, offset: number, size: number): number | null {
  return flacHeaderSamples(reader.slice(offset, Math.min(size, 16)));
}
