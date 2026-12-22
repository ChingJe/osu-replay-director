/**
 * The sound of a sound track of a media file, decoded a window at a time. A track's decoded
 * sound is cut into windows of {@link WINDOW_FRAMES} samples at fixed places: window `w` is the
 * samples `w * N` to `(w + 1) * N` of the track's clock (the file's clock; sample 0 is time 0 of
 * the file). The preview and the export ask for the same windows and get the same samples: a
 * window is a function of the file, the track and `w` alone, whatever was decoded before it.
 *
 * To make window `w`, a decoder is started at the packet a codec-dependent number of packets
 * (or milliseconds) before the first sample it needs, so that what the codec remembers from the
 * packets before (AAC's overlap, Opus' and Vorbis' windows, MP3's bit reservoir) is there, and
 * what comes out before the window is dropped. The codec's own delay (`primingFrames`) is not
 * part of the sound, and a track that the file starts before time 0 is cut there; one that the
 * file starts after it has silence before it, and so has a hole the file leaves between two packets.
 *
 * The decoder is WebCodecs' `AudioDecoder`; PCM is converted here. The samples are planar
 * floats at the track's own rate, with the channels the file has.
 */

import {
  fromBase64,
  partitionPoint,
  soundEndFrame,
  soundFirstFrame,
  soundWindowCount,
} from '@ord/core';
import type { RecordPage, SoundIndexTrack } from '@ord/core';
import type { MediaFile } from './media-file.ts';
import { WINDOW_FRAMES } from './sparse-pcm.ts';
import { windowCache } from './window-cache.ts';

/** A decoded window: its first sample on the track's clock, and its samples by channel. */
export interface SoundWindow {
  readonly first: number;
  readonly channels: readonly Float32Array[];
}

/** The part of WebCodecs' `AudioDecoder` used. */
export interface SampleCodec {
  decode(chunk: { timestamp: number; data: Uint8Array }): void;
  flush(): Promise<void>;
  close(): void;
}

/** Makes a decoder of `track`'s codec; `output` gets each decoded block as planar samples and their rate. */
export type CodecMaker = (
  track: SoundIndexTrack,
  output: (channels: Float32Array[], sampleRate: number) => void,
  error: (error: unknown) => void,
) => SampleCodec;

/** The decoders of the browser. */
const BROWSER_CODEC_MAKER: CodecMaker = (track, output, error) => {
  const decoder = new AudioDecoder({
    output: (data) => {
      const channels: Float32Array[] = [];
      for (let c = 0; c < data.numberOfChannels; c++) {
        const plane = new Float32Array(data.numberOfFrames);
        data.copyTo(plane, { planeIndex: c, format: 'f32-planar' });
        channels.push(plane);
      }
      const rate = data.sampleRate;
      data.close();
      output(channels, rate);
    },
    error,
  });
  decoder.configure(audioDecoderConfig(track));
  return {
    decode: (chunk) =>
      decoder.decode(
        new EncodedAudioChunk({
          type: 'key',
          timestamp: chunk.timestamp,
          data: chunk.data as Uint8Array<ArrayBuffer>,
        }),
      ),
    flush: () => decoder.flush(),
    close: () => {
      if (decoder.state !== 'closed') decoder.close();
    },
  };
};

/** WebCodecs' `AudioDecoderConfig` of `track`. */
export function audioDecoderConfig(track: SoundIndexTrack): AudioDecoderConfig {
  return {
    codec: track.codecString,
    sampleRate: track.sampleRate,
    numberOfChannels: track.channels,
    ...(track.description === null
      ? {}
      : { description: fromBase64(track.description) as Uint8Array<ArrayBuffer> }),
  };
}

/** Why this computer cannot decode `track`; null when it can (PCM always can). */
export async function soundProblem(track: SoundIndexTrack): Promise<string | null> {
  if (track.codec === 'pcm') return null;
  if (typeof AudioDecoder === 'undefined') return 'Sound cannot be decoded here.';
  try {
    const { supported } = await AudioDecoder.isConfigSupported(audioDecoderConfig(track));
    return supported === true
      ? null
      : `This computer cannot decode the sound's codec (${track.codecString}).`;
  } catch {
    return `This computer cannot decode the sound's codec (${track.codecString}).`;
  }
}

/**
 * The samples Chromium's decoder drops itself from the start of a stream it is given: an Opus
 * stream's pre-skip, which its `OpusHead` (the description) says. Every decoder started for a
 * window is such a stream, so what it gives begins that many samples after its first packet.
 */
function droppedByDecoder(track: SoundIndexTrack): number {
  if (track.codec !== 'opus' || track.description === null) return 0;
  const head = fromBase64(track.description);
  return head.length >= 12 ? head[10]! | (head[11]! << 8) : 0;
}

/**
 * What a decoder started in the middle of a stream needs to have seen before the first sample it
 * is kept for: whole packets (AAC's and Vorbis' overlap with the packet before), bytes of packets
 * (MP3's bit reservoir, which a frame may point 511 bytes back into), and time (Opus' and CELT's
 * state, which only converges: the file's seek pre-roll is the least, and the longer it is the
 * closer the window is to a decode from the start).
 */
function prerollOf(track: SoundIndexTrack): { packets: number; bytes: number; frames: number } {
  switch (track.codec) {
    case 'aac':
    case 'vorbis':
      return { packets: 2, bytes: 0, frames: 0 };
    case 'mp3':
      return { packets: 2, bytes: 511, frames: 0 };
    case 'opus':
      return {
        packets: 0,
        bytes: 0,
        frames: Math.ceil((Math.max(track.prerollUs, OPUS_PREROLL_US) * track.sampleRate) / 1e6),
      };
    default:
      return { packets: 0, bytes: 0, frames: 0 };
  }
}

/** How much sound an Opus decoder hears before the first sample it is kept for (see {@link prerollOf}). */
const OPUS_PREROLL_US = 1_000_000;

/** The bytes of one sample of a PCM format. */
const PCM_WIDTH = { u8: 1, s16: 2, s24: 3, s32: 4, f32: 4, f64: 8 } as const;

/** The samples of PCM `bytes` (whole sample frames), planar floats. */
export function pcmSamples(
  bytes: Uint8Array,
  layout: NonNullable<SoundIndexTrack['pcm']>,
  channels: number,
): Float32Array[] {
  const width = PCM_WIDTH[layout.format];
  const frames = Math.floor(bytes.length / (width * channels));
  const out = Array.from({ length: channels }, () => new Float32Array(frames));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const little = !layout.bigEndian;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < channels; c++) {
      const at = (i * channels + c) * width;
      let value: number;
      switch (layout.format) {
        case 'u8':
          value = (view.getUint8(at) - 128) / 128;
          break;
        case 's16':
          value = view.getInt16(at, little) / 32768;
          break;
        case 's24': {
          const b0 = view.getUint8(at);
          const b1 = view.getUint8(at + 1);
          const b2 = view.getUint8(at + 2);
          const raw = little ? b0 | (b1 << 8) | (b2 << 16) : b2 | (b1 << 8) | (b0 << 16);
          value = ((raw << 8) >> 8) / 8388608;
          break;
        }
        case 's32':
          value = view.getInt32(at, little) / 2147483648;
          break;
        case 'f32':
          value = view.getFloat32(at, little);
          break;
        case 'f64':
          value = view.getFloat64(at, little);
          break;
      }
      out[c]![i] = value;
    }
  }
  return out;
}

/** The packet (decode index) the decoded sample `n` is in: the last whose first sample is at or before it. */
async function packetOf(file: MediaFile, track: number, n: number): Promise<number> {
  const { pages } = file.header.sounds[track]!;
  const pageNumber = Math.max(
    0,
    partitionPoint(pages.length, (index) => pages[index]!.minUs <= n) - 1,
  );
  const page: RecordPage = await file.soundPage(track, pageNumber);
  const within = Math.max(0, partitionPoint(page.count, (index) => page.times[index]! <= n) - 1);
  return page.first + within;
}

/** The bytes of a decoded window. */
function windowBytes(window: SoundWindow | null): number {
  return window === null
    ? 0
    : window.channels.reduce((sum, channel) => sum + channel.byteLength, 0);
}

/**
 * One sound track's windows. The decoded ones are kept for the next time within the media
 * memory limit, shared by every track of the window (`window-cache.ts`): the window asked for
 * last is never let go of, and what is farthest from it goes first.
 */
export class SoundWindows {
  readonly track: SoundIndexTrack;
  private readonly file: MediaFile;
  private readonly index: number;
  private readonly make: CodecMaker;
  private readonly kept = new Map<number, Promise<SoundWindow | null>>();
  private closed = false;

  constructor(file: MediaFile, index: number, make: CodecMaker = BROWSER_CODEC_MAKER) {
    this.file = file;
    this.index = index;
    this.track = file.header.sounds[index]!;
    this.make = make;
  }

  /** The track's clock at which its first kept sample plays: samples before it are silence. */
  get firstFrame(): number {
    return soundFirstFrame(this.track);
  }

  /** How many samples the track has on its clock: where its last kept sample ends. */
  get endFrame(): number {
    return soundEndFrame(this.track);
  }

  /** The number of windows that hold sound. */
  get windows(): number {
    return soundWindowCount(this.track);
  }

  /** Window `w` (null when the track has no sound in it); kept for the next time while the media memory allows. */
  window(w: number): Promise<SoundWindow | null> {
    this.note(w);
    let pending = this.kept.get(w);
    if (pending !== undefined) return pending;
    pending = this.decode(w);
    const decoding = pending;
    pending.then(
      (decoded) => {
        // Counted once it is there; a window let go of or a track closed meanwhile is not.
        if (!this.closed && this.kept.get(w) === decoding) {
          windowCache.add(this, w, windowBytes(decoded));
        }
      },
      () => this.kept.delete(w),
    );
    this.kept.set(w, pending);
    return pending;
  }

  /**
   * Notes that the track is read at window `w` now, though it may be read from a copy held
   * elsewhere: what is farthest from it is let go of first when the memory is short.
   */
  note(w: number): void {
    if (!this.closed) windowCache.focus(this, w);
  }

  /** Lets go of the decoded window `w` (the cache's choice); it is decoded again if asked for. */
  forget(w: number): void {
    this.kept.delete(w);
  }

  /** Lets go of the decoded windows and of the file: nothing is asked of it again. */
  close(): void {
    this.closed = true;
    windowCache.drop(this);
    this.kept.clear();
    this.file.close();
  }

  /** Whether window `w` is kept already. */
  has(w: number): boolean {
    return this.kept.has(w);
  }

  private async decode(w: number): Promise<SoundWindow | null> {
    const start = Math.max(w * WINDOW_FRAMES, this.firstFrame);
    const end = Math.min((w + 1) * WINDOW_FRAMES, this.endFrame);
    if (end <= start) return null;
    return this.range(w * WINDOW_FRAMES, start, end);
  }

  /**
   * The samples `start` to `end` of the track's clock, as a window that begins at `first` (at or
   * before `start`; silence between them). A window is this over its own span; a test asks for
   * the whole track in one go to compare the windows with.
   */
  async range(first: number, start: number, end: number): Promise<SoundWindow> {
    const { track } = this;
    // The decoded samples (the decoder's own numbering) the range keeps.
    const n0 = start - this.firstFrame + track.primingFrames;
    const n1 = end - this.firstFrame + track.primingFrames;
    const kept = track.codec === 'pcm' ? await this.pcm(n0, n1) : await this.codec(n0, n1);
    // The range's own samples, with silence where the track has none yet.
    const length = end - first;
    const channels = kept.map((samples) => {
      const out = new Float32Array(length);
      out.set(samples.subarray(0, Math.min(samples.length, end - start)), start - first);
      return out;
    });
    return { first, channels };
  }

  /** PCM's samples `n0` to `n1` of the track. */
  private async pcm(n0: number, n1: number): Promise<Float32Array[]> {
    const { track } = this;
    const layout = track.pcm!;
    const frameBytes = PCM_WIDTH[layout.format] * track.channels;
    const out = silence(track.channels, n1 - n0);
    const packet = await packetOf(this.file, this.index, n0);
    for (let at = packet; at < track.packets; at++) {
      const page = await this.file.soundPage(this.index, this.pageOf(at));
      const i = at - page.first;
      const first = page.times[i]!;
      if (first >= n1) break;
      const from = Math.max(n0, first);
      const to = Math.min(n1, first + Math.floor(page.sizes[i]! / frameBytes));
      if (to <= from) continue;
      const bytes = await this.file.read(
        page.offsets[i]! + (from - first) * frameBytes,
        (to - from) * frameBytes,
      );
      for (const [c, samples] of pcmSamples(bytes, layout, track.channels).entries()) {
        out[c]!.set(samples, from - n0);
      }
    }
    return out;
  }

  /** The packet that packets with `amount` of `what` before `packet` begin at (`packet` itself for none). */
  private async packetBefore(
    packet: number,
    amount: number,
    what: 'sizes' | 'samples',
  ): Promise<number> {
    let found = packet;
    for (let have = 0; found > 0 && have < amount;) {
      found--;
      const page = await this.file.soundPage(this.index, this.pageOf(found));
      have += page[what][found - page.first]!;
    }
    return found;
  }

  private pageOf(packet: number): number {
    const { pages } = this.track;
    return Math.max(0, partitionPoint(pages.length, (index) => pages[index]!.first <= packet) - 1);
  }

  /** The packet to start the decoder at for the sample `n` (see {@link prerollOf}). */
  private async startOf(n: number): Promise<number> {
    const preroll = prerollOf(this.track);
    let packet = await packetOf(this.file, this.index, n);
    packet = await this.packetBefore(packet, preroll.frames, 'samples');
    packet = await this.packetBefore(packet, preroll.bytes, 'sizes');
    return Math.max(0, packet - preroll.packets);
  }

  /**
   * The samples `n0` to `n1` of the track, by decoding from a few packets before. A decoder gives
   * the samples of its packets one after the other, whatever their times: each packet's are put
   * where the index says it starts, which leaves the holes silent, and the later of two packets
   * that overlap is the one heard.
   */
  private async codec(n0: number, n1: number): Promise<Float32Array[]> {
    const { track } = this;
    const blocks: Float32Array[][] = [];
    let failure: unknown = null;
    const codec = this.make(
      track,
      (channels, rate) => {
        // The window code counts samples at the track's rate in the track's channels; a decoder
        // that gives anything else (a core rate for an HE-AAC stream, say) would play it wrong.
        if (rate !== track.sampleRate || channels.length !== track.channels) {
          failure ??= new Error(
            `The sound decodes to ${channels.length} channels at ${rate} Hz, not the ${track.channels} channels at ${track.sampleRate} Hz the file says.`,
          );
        }
        blocks.push(channels);
      },
      (error) => {
        failure ??= error;
      },
    );
    // Where each packet fed starts on the track, and how many samples it gives.
    const starts: number[] = [];
    const samples: number[] = [];
    try {
      for (let fed = await this.startOf(n0); fed < track.packets;) {
        const page = await this.file.soundPage(this.index, this.pageOf(fed));
        const last = Math.min(page.first + page.count, track.packets);
        const lastIndex = last - 1 - page.first;
        if (page.times[fed - page.first]! >= n1) break;
        const low = page.offsets[fed - page.first]!;
        const high = page.offsets[lastIndex]! + page.sizes[lastIndex]!;
        if (high > low && high - low <= 16 * 1024 * 1024) await this.file.prepare(low, high - low);
        for (; fed < last; fed++) {
          const i = fed - page.first;
          const start = page.times[i]!;
          if (start >= n1) {
            fed = track.packets;
            break;
          }
          if (failure !== null) throw failure;
          codec.decode({
            timestamp: Math.round((start * 1e6) / track.sampleRate),
            data: await this.file.read(page.offsets[i]!, page.sizes[i]!),
          });
          // A Vorbis decoder gives nothing for the packet it starts at.
          const silent = track.codec === 'vorbis' && starts.length === 0;
          starts.push(start);
          samples.push(silent ? 0 : page.samples[i]!);
        }
      }
      await codec.flush();
      if (failure !== null) throw failure;
    } finally {
      codec.close();
    }
    const all = join(blocks, track.channels);
    const out = silence(track.channels, n1 - n0);
    // Where the packet's samples are among those the decoder gave.
    let at = -droppedByDecoder(track);
    for (const [i, start] of starts.entries()) {
      const from = Math.max(n0, start, start - at);
      const to = Math.min(n1, start + samples[i]!);
      if (to > from) {
        // Less than the window needs would play as silence; say so instead.
        const given = all[0]?.length ?? 0;
        const needed = at + (to - start);
        if (given < needed) {
          throw new Error(
            `The sound decodes to ${given} samples where the file says ${needed} are there.`,
          );
        }
        for (const [c, channel] of out.entries()) {
          channel.set(all[c]!.subarray(at + (from - start), needed), from - n0);
        }
      }
      at += samples[i]!;
    }
    return out;
  }
}

/** `length` samples of silence in each of `channels` channels. */
function silence(channels: number, length: number): Float32Array[] {
  return Array.from({ length: channels }, () => new Float32Array(length));
}

/** Planar blocks joined, channel by channel. */
function join(blocks: readonly Float32Array[][], channels: number): Float32Array[] {
  return Array.from({ length: channels }, (_, c) => {
    const total = blocks.reduce((sum, block) => sum + (block[c]?.length ?? 0), 0);
    const out = new Float32Array(total);
    let at = 0;
    for (const block of blocks) {
      const part = block[c];
      if (part === undefined) continue;
      out.set(part, at);
      at += part.length;
    }
    return out;
  });
}
