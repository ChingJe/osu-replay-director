/**
 * What an MP4 or QuickTime sound sample entry says about the track: its codec, channels, sample
 * rate and bit depth. The entry is an ISO/IEC 14496-12 `AudioSampleEntry` (version 0), or a
 * QuickTime sound description of version 1 (16 more bytes of fields) or 2 (the layout of
 * linear PCM files, with a floating-point sample rate); AAC keeps its settings in an `esds` box.
 */

import { damaged } from '../reader.ts';
import type { VideoReader } from '../reader.ts';
import { aacJudgedType, mp4SoundCodec, parseAudioConfig } from '../sound-codecs.ts';
import type { PcmLayout, SoundCodecInfo } from '../sound-codecs.ts';
import { readVorbisLayout } from '../vorbis.ts';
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
  /**
   * What the decoder is given besides the packets: AAC's `AudioSpecificConfig`, Opus' `OpusHead`
   * (made from `dOps`), FLAC's header (`fLaC` and the metadata blocks of `dfLa`); null for none.
   */
  description: Uint8Array | null;
  /** The audio object type of an AAC configuration; null when it has none. */
  audioType: number | null;
  /** Opus: the samples its delay puts in front of the sound. */
  preSkip: number;
  /** PCM: how its samples are stored; null for the other codecs. */
  pcm: PcmLayout | null;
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

/** The PCM layouts of the sample entries that say it by their type: [format, big-endian by default]. */
const PCM_LAYOUTS: Readonly<Record<string, readonly [PcmLayout['format'], boolean]>> = {
  sowt: ['s16', false],
  twos: ['s16', true],
  in24: ['s24', true],
  in32: ['s32', true],
  fl32: ['f32', true],
  fl64: ['f64', true],
  'raw ': ['u8', false],
};

/** The `OpusHead` (RFC 7845 section 5.1) for the `dOps` box `dops` (ISO/IEC 14496-12 amendment, Opus in ISO BMFF). */
function opusHead(dops: Uint8Array): Uint8Array {
  const head = new Uint8Array(8 + (dops.length - 1) + 1);
  head.set(Uint8Array.from('OpusHead', (c) => c.charCodeAt(0)));
  const view = new DataView(head.buffer);
  head[8] = 1;
  head[9] = dops[1] ?? 2;
  // The box keeps the numbers big-endian, the header little-endian.
  view.setUint16(10, ((dops[2] ?? 0) << 8) | (dops[3] ?? 0), true);
  view.setUint32(
    12,
    new DataView(dops.buffer, dops.byteOffset, dops.byteLength).getUint32(4),
    true,
  );
  view.setInt16(16, new DataView(dops.buffer, dops.byteOffset, dops.byteLength).getInt16(8), true);
  head.set(dops.subarray(10), 18);
  return head;
}

/** The largest `esds` box read. */
const ESDS_BYTES = 65_536;
/** The object type of an `esds` that is too large to read: no codec's. */
const UNREAD_OBJECT_TYPE = 0;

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
  // Vorbis keeps its three headers there, which may take several kilobytes.
  const large = esds !== null && esds.end - esds.body > ESDS_BYTES;
  const fields =
    esds === null || large ? null : readEsds(reader.slice(esds.body, esds.end - esds.body));
  if (large) objectType = UNREAD_OBJECT_TYPE;
  else if (fields !== null) objectType = fields.objectType;
  const aac = mp4SoundCodec(type, objectType, null).codec === 'aac';
  const config = !aac || fields?.config == null ? null : parseAudioConfig(fields.config);
  if (config !== null) {
    audioType = aacJudgedType(config);
    channels = config.channels ?? channels;
    sampleRate = config.sampleRate ?? sampleRate;
  }
  const dOps = type === 'Opus' ? child(reader, inner, 'dOps') : null;
  let description: Uint8Array | null = null;
  let preSkip = 0;
  if (dOps !== null && dOps.end - dOps.body >= 11 && dOps.end - dOps.body <= 1024) {
    const bytes = reader.slice(dOps.body, dOps.end - dOps.body);
    channels = bytes[1]!;
    sampleRate = 48000;
    preSkip = (bytes[2]! << 8) | bytes[3]!;
    description = opusHead(bytes);
  } else if (dOps !== null && dOps.end - dOps.body >= 2) {
    channels = reader.u8(dOps.body + 1);
    sampleRate = 48000;
  }
  const dfLa = type === 'fLaC' ? child(reader, inner, 'dfLa') : null;
  if (dfLa !== null && dfLa.end - dfLa.body > 4 && dfLa.end - dfLa.body <= 65536) {
    const blocks = reader.slice(dfLa.body + 4, dfLa.end - dfLa.body - 4);
    description = new Uint8Array(4 + blocks.length);
    description.set(Uint8Array.from('fLaC', (c) => c.charCodeAt(0)));
    description.set(blocks, 4);
  }
  const info = mp4SoundCodec(type, objectType, audioType);
  if (info.codec === 'aac' || info.codec === 'vorbis') description = fields?.config ?? null;
  const vorbis =
    info.codec === 'vorbis' && description !== null ? readVorbisLayout(description) : null;
  if (vorbis !== null) ({ channels, sampleRate } = vorbis);
  let pcm: PcmLayout | null = null;
  if (info.codec === 'pcm') {
    bitDepth = PCM_DEPTHS[type] ?? (bitDepth === 0 ? null : bitDepth);
    pcm = pcmLayout(reader, inner, type, version, entry, bitDepth);
  } else bitDepth = null;
  return {
    entry: type,
    name,
    info,
    channels: channels === 0 ? null : channels,
    sampleRate: sampleRate === 0 ? null : sampleRate,
    bitDepth,
    encrypted: type === 'enca',
    description,
    audioType,
    preSkip,
    pcm,
  };
}

/** How a PCM sample entry stores its samples; null for a layout that is not one of those read. */
function pcmLayout(
  reader: VideoReader,
  inner: Box,
  type: string,
  version: number,
  entry: Box,
  bitDepth: number | null,
): PcmLayout | null {
  if (type === 'lpcm' || type === 'ipcm') {
    // Version 2 holds the format flags: floating point, big-endian, signed integers.
    if (version !== 2 || entry.end - entry.body < 60) return null;
    const flags = reader.u32(entry.body + 56);
    const float = (flags & 1) !== 0;
    const bigEndian = (flags & 2) !== 0;
    const signed = (flags & 4) !== 0;
    if (float)
      return bitDepth === 32
        ? { format: 'f32', bigEndian }
        : bitDepth === 64
          ? { format: 'f64', bigEndian }
          : null;
    if (bitDepth === 8) return signed ? null : { format: 'u8', bigEndian: false };
    if (!signed) return null;
    return bitDepth === 16
      ? { format: 's16', bigEndian }
      : bitDepth === 24
        ? { format: 's24', bigEndian }
        : bitDepth === 32
          ? { format: 's32', bigEndian }
          : null;
  }
  const known = PCM_LAYOUTS[type];
  if (known === undefined) return null;
  // QuickTime's `enda` says whether the samples are little-endian.
  const enda = child(reader, inner, 'enda');
  const bigEndian =
    enda !== null && enda.end - enda.body >= 2 ? reader.u16(enda.body) === 0 : known[1];
  return { format: known[0], bigEndian: known[0] === 'u8' ? false : bigEndian };
}
