/**
 * Sound files made at test time (no recordings of anyone else's): a sine tone as a WAV file made
 * in code, and the same tone in the other kinds of sound file converted by ffmpeg, plus the
 * kinds of file that must be refused (a file with only a header, a file named as what it is not).
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { FFMPEG } from './ffmpeg.ts';

/** The kinds of sound file the tests convert to, with the ffmpeg arguments that make each. */
export const CONVERSIONS = {
  mp3: ['-c:a', 'libmp3lame', '-b:a', '128k', '-f', 'mp3'],
  vorbis: ['-c:a', 'libvorbis', '-f', 'ogg'],
  opus: ['-c:a', 'libopus', '-f', 'ogg'],
  flac: ['-c:a', 'flac', '-f', 'flac'],
} as const;
export type Conversion = keyof typeof CONVERSIONS;

export interface ToneOptions {
  /** Default: 440. */
  readonly frequency?: number;
  /** Peak amplitude, 0–1. Default: 0.5. */
  readonly amplitude?: number;
  /** Default: 48000. */
  readonly sampleRate?: number;
  /** Default: 1 (mono). */
  readonly channels?: 1 | 2;
}

/** A 16-bit PCM WAV file of a sine tone, `durationMs` long. */
export function toneWav(durationMs: number, options: ToneOptions = {}): Buffer {
  const { frequency = 440, amplitude = 0.5, sampleRate = 48_000, channels = 1 } = options;
  const frames = Math.round((sampleRate * durationMs) / 1000);
  const dataBytes = frames * channels * 2;
  const wav = Buffer.alloc(44 + dataBytes);
  wav.write('RIFF', 0, 'ascii');
  wav.writeUInt32LE(36 + dataBytes, 4);
  wav.write('WAVEfmt ', 8, 'ascii');
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(channels, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * channels * 2, 28);
  wav.writeUInt16LE(channels * 2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36, 'ascii');
  wav.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < frames; i++) {
    const value = Math.round(
      Math.sin((2 * Math.PI * frequency * i) / sampleRate) * amplitude * 32767,
    );
    for (let c = 0; c < channels; c++) wav.writeInt16LE(value, 44 + (i * channels + c) * 2);
  }
  return wav;
}

/** `wav` converted by ffmpeg to the kind `to`; throws when ffmpeg fails. */
export function convertSound(wav: Buffer, to: Conversion): Buffer {
  const folder = mkdtempSync(path.join(tmpdir(), 'ord-sound-'));
  try {
    const input = path.join(folder, 'in.wav');
    const output = path.join(folder, 'out.bin');
    writeFileSync(input, wav);
    const result = spawnSync(
      FFMPEG,
      ['-hide_banner', '-loglevel', 'error', '-y', '-i', input, ...CONVERSIONS[to], output],
      { encoding: 'utf8', timeout: 60_000, windowsHide: true },
    );
    if (result.status !== 0) throw new Error(`ffmpeg failed: ${result.stderr}`);
    return readFileSync(output);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

const ascii = (text: string): Buffer => Buffer.from(text, 'ascii');

/** Files that start as a sound file and hold none: each must be refused. */
export function headerOnlyFiles(): Record<string, Buffer> {
  const streamInfo = Buffer.alloc(38);
  streamInfo.writeUInt8(0x80, 0); // last metadata block, type 0
  streamInfo.writeUIntBE(34, 1, 3);
  streamInfo.writeUInt16BE(4096, 4);
  streamInfo.writeUInt16BE(4096, 6);
  streamInfo.writeUInt32BE((44_100 << 12) | (1 << 9) | (15 << 4), 18);
  streamInfo.writeUInt32BE(44_100, 22);
  const vorbisId = Buffer.concat([
    Buffer.from([1]),
    ascii('vorbis'),
    Buffer.alloc(4),
    Buffer.from([2]),
    Buffer.from(new Uint8Array(new Uint32Array([44_100]).buffer)),
    Buffer.alloc(12),
  ]);
  const page = Buffer.concat([
    ascii('OggS'),
    Buffer.from([0, 2]),
    Buffer.alloc(8),
    Buffer.alloc(8),
    Buffer.from([1, vorbisId.length]),
    vorbisId,
  ]);
  const fmt = Buffer.alloc(24);
  fmt.write('fmt ', 0, 'ascii');
  fmt.writeUInt32LE(16, 4);
  fmt.writeUInt16LE(1, 8);
  fmt.writeUInt16LE(1, 10);
  fmt.writeUInt32LE(8000, 12);
  fmt.writeUInt32LE(16_000, 16);
  fmt.writeUInt16LE(2, 20);
  fmt.writeUInt16LE(16, 22);
  const riff = (body: Buffer): Buffer => {
    const head = Buffer.alloc(12);
    head.write('RIFF', 0, 'ascii');
    head.writeUInt32LE(4 + body.length, 4);
    head.write('WAVE', 8, 'ascii');
    return Buffer.concat([head, body]);
  };
  return {
    'MP3 tag alone': Buffer.concat([
      ascii('ID3'),
      Buffer.from([4, 0, 0, 0, 0, 0, 0]),
      Buffer.alloc(64),
    ]),
    'MP3 frame header alone': Buffer.from([0xff, 0xfb, 0x90, 0x00]),
    'Ogg header page alone': page,
    'WAV without data': riff(fmt),
    'WAV without format': riff(Buffer.alloc(0)),
    'FLAC stream information alone': Buffer.concat([ascii('fLaC'), streamInfo]),
  };
}
