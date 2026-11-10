/**
 * What an MP4 or QuickTime sound sample entry says about the track: its codec, channels, sample
 * rate and bit depth. The entry is an ISO/IEC 14496-12 `AudioSampleEntry` (version 0), or a
 * QuickTime sound description of version 1 (16 more bytes of fields) or 2 (the layout of
 * linear PCM files, with a floating-point sample rate); AAC keeps its settings in an `esds` box.
 */

import { damaged } from '../reader.ts';
import type { VideoReader } from '../reader.ts';
import { mp4SoundCodec, parseAudioConfig } from '../sound-codecs.ts';
import type { SoundCodecInfo } from '../sound-codecs.ts';
import { child } from './boxes.ts';
import type { Box } from './boxes.ts';

export interface Mp4Sound {
  /** The name the file gives the track; null for none. */
  name: string | null;
  /** The sample entry's type (`mp4a`, `Opus`, `sowt`). */
  entry: string;
  info: SoundCodecInfo;
  channels: number | null;
  sampleRate: number | null;
  bitDepth: number | null;
  /** Whether the track is encrypted (`enca`). */
  encrypted: boolean;
}

/** The bit depths of the PCM entries that say it by their type. */
const PCM_DEPTHS: Readonly<Record<string, number>> = {
  sowt: 16,
  twos: 16,
  in24: 24,
  in32: 32,
  fl32: 32,
  fl64: 64,
};

/** What `esds` holds: the object type indication and the decoder's configuration. */
function readEsds(bytes: Uint8Array): { objectType: number; config: Uint8Array | null } | null {
  let at = 4; // version and flags
  /** The tag and length of the descriptor at `at`; moves `at` to its contents. */
  const descriptor = (): { tag: number; end: number } | null => {
    if (at >= bytes.length) return null;
    const tag = bytes[at++]!;
    let length = 0;
    for (let i = 0; i < 4 && at < bytes.length; i++) {
      const byte = bytes[at++]!;
      length = (length << 7) | (byte & 0x7f);
      if ((byte & 0x80) === 0) break;
    }
    return { tag, end: Math.min(bytes.length, at + length) };
  };
  const es = descriptor();
  if (es === null || es.tag !== 0x03) return null;
  const flags = bytes[at + 2] ?? 0;
  at += 3;
  if (flags & 0x80) at += 2;
  if (flags & 0x40) at += 1 + (bytes[at] ?? 0);
  if (flags & 0x20) at += 2;
  const config = descriptor();
  if (config === null || config.tag !== 0x04) return null;
  const objectType = bytes[at] ?? 0;
  at += 13;
  const specific = descriptor();
  return {
    objectType,
    config: specific !== null && specific.tag === 0x05 ? bytes.subarray(at, specific.end) : null,
  };
}

/** The sound sample entry `entry`, described. */
export function soundEntry(reader: VideoReader, entry: Box, name: string | null): Mp4Sound {
  const type = entry.type;
  if (entry.end - entry.body < 28) throw damaged('a sound entry is too short');
  const version = reader.u16(entry.body + 8);
  let channels: number | null = reader.u16(entry.body + 16);
  let bitDepth: number | null = reader.u16(entry.body + 18);
  let sampleRate: number | null = reader.u32(entry.body + 24) / 65536;
  let childrenAt = entry.body + 28;
  if (version === 1) childrenAt += 16;
  if (version === 2) {
    if (entry.end - entry.body < 64) throw damaged('a sound entry is too short');
    sampleRate = reader.f64(entry.body + 32);
    channels = reader.u32(entry.body + 40);
    bitDepth = reader.u32(entry.body + 48);
    childrenAt = entry.body + 64;
  }
  const inner = { ...entry, body: Math.min(childrenAt, entry.end) };
  let objectType: number | null = null;
  let audioType: number | null = null;
  const esds = child(reader, inner, 'esds');
  if (esds !== null && esds.end - esds.body <= 4096) {
    const parsed = readEsds(reader.slice(esds.body, esds.end - esds.body));
    if (parsed !== null) {
      objectType = parsed.objectType;
      const config = parsed.config === null ? null : parseAudioConfig(parsed.config);
      if (config !== null) {
        audioType = config.objectType;
        channels = config.channels ?? channels;
        sampleRate = config.sampleRate ?? sampleRate;
      }
    }
  }
  const dOps = type === 'Opus' ? child(reader, inner, 'dOps') : null;
  if (dOps !== null && dOps.end - dOps.body >= 2) {
    channels = reader.u8(dOps.body + 1);
    sampleRate = 48000;
  }
  const info = mp4SoundCodec(type, objectType, audioType);
  if (info.codec === 'pcm') bitDepth = PCM_DEPTHS[type] ?? (bitDepth === 0 ? null : bitDepth);
  else bitDepth = null;
  return {
    entry: type,
    name,
    info,
    channels: channels === 0 ? null : channels,
    sampleRate: sampleRate === 0 ? null : sampleRate,
    bitDepth,
    encrypted: type === 'enca',
  };
}
