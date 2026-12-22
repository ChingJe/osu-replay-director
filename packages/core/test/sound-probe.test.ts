import { describe, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../../../test-support/ffmpeg.ts';
import {
  CONVERSIONS,
  convertSound,
  headerOnlyFiles,
  toneWav,
} from '../../../test-support/sounds.ts';
import type { Conversion } from '../../../test-support/sounds.ts';
import { assetTypeOfBytes } from '../src/asset-magic.ts';
import { AUDIO_LIMITS, AudioProblem, audioBytes } from '../src/sound/audio-info.ts';
import type { AudioBytes } from '../src/sound/audio-info.ts';
import { readFlac } from '../src/sound/flac.ts';
import { countedMp3Ms, readMp3 } from '../src/sound/mp3.ts';
import { longSoundOf, readAudio } from '../src/sound/probe.ts';

/** Why `bytes` are refused; fails when they are taken or anything but a refusal is thrown. */
function problem(bytes: Uint8Array | AudioBytes): string {
  try {
    readAudio(bytes);
  } catch (error) {
    if (error instanceof AudioProblem) return error.message;
    throw error;
  }
  throw new Error('the file was taken');
}

describe('the magic bytes of sound files', () => {
  it('tell each kind, whatever the file is named', () => {
    expect(assetTypeOfBytes(toneWav(10))).toBe('wav');
    expect(assetTypeOfBytes(Buffer.from('OggS\0\x02'))).toBe('ogg');
    expect(assetTypeOfBytes(Buffer.from('fLaC\0\0\0\x22'))).toBe('flac');
    expect(assetTypeOfBytes(Buffer.from('ID3\x04\0\0'))).toBe('mp3');
    expect(assetTypeOfBytes(Buffer.from([0xff, 0xfb, 0x90, 0x00]))).toBe('mp3');
  });

  it('do not take a WebP picture, an AAC stream or a reserved MPEG version for a sound', () => {
    expect(assetTypeOfBytes(Buffer.from('RIFF\0\0\0\0WEBPVP8 '))).toBe('webp');
    expect(assetTypeOfBytes(Buffer.from([0xff, 0xf1, 0x50, 0x80]))).toBeNull(); // ADTS: layer 0
    expect(assetTypeOfBytes(Buffer.from([0xff, 0xeb, 0x90, 0x00]))).toBeNull(); // version 1: reserved
    expect(assetTypeOfBytes(Buffer.from([0xff, 0xfd, 0x90, 0x00]))).toBeNull(); // layer II
  });
});

describe('readAudio of a WAV file', () => {
  it('tells its length, rate and channels', () => {
    const info = readAudio(toneWav(1500, { sampleRate: 44_100, channels: 2 }));
    expect(info).toMatchObject({ type: 'wav', sampleRate: 44_100, channels: 2 });
    expect(info.durationMs).toBeCloseTo(1500, 3);
  });

  it('takes a data size that runs past the end of the file as the rest of it', () => {
    const wav = toneWav(1000, { sampleRate: 8000 });
    wav.writeUInt32LE(0xffffffff, 40);
    expect(readAudio(wav).durationMs).toBeCloseTo(1000, 3);
    expect(readAudio(wav.subarray(0, 44 + 8000)).durationMs).toBeCloseTo(500, 3);
  });

  it('refuses a block size that does not fit its channels and sample size', () => {
    // A block of one byte would make the length eight times the content's.
    const crafted = toneWav(100, { sampleRate: 8000, channels: 2 });
    crafted.writeUInt16LE(1, 32);
    expect(problem(crafted)).toMatch(/damaged format/);
    const zeroRate = toneWav(100);
    zeroRate.writeUInt32LE(0, 28);
    expect(problem(zeroRate)).toMatch(/damaged format/);
  });

  it('refuses compressed WAV sound, an odd sample size and a sound-less file', () => {
    const adpcm = toneWav(100);
    adpcm.writeUInt16LE(2, 20);
    expect(problem(adpcm)).toMatch(/uncompressed/);
    const odd = toneWav(100);
    odd.writeUInt16LE(12, 34);
    expect(problem(odd)).toMatch(/12 bits/);
    expect(problem(toneWav(100).subarray(0, 44))).toMatch(/no sound/);
  });
});

/** A hand-built FLAC file: STREAMINFO (one second of 44.1 kHz stereo) flagged as the last block, then `tail`. */
function flacOf(tail: number[]): Buffer {
  const info = Buffer.alloc(34);
  info.writeUInt32BE(((44_100 << 12) | (1 << 9) | (15 << 4)) >>> 0, 10);
  info.writeUInt32BE(44_100, 14);
  return Buffer.concat([
    Buffer.from('fLaC'),
    Buffer.from([0x80, 0, 0, 34]),
    info,
    Buffer.from(tail),
  ]);
}

describe('readAudio of a FLAC file whose stream information is the last metadata block', () => {
  it('takes it when an audio frame follows', () => {
    const info = readAudio(flacOf([0xff, 0xf8, 0x69, 0x08, 0, 0, 0, 0]));
    expect(info).toMatchObject({ type: 'flac', sampleRate: 44_100, channels: 2 });
    expect(info.durationMs).toBeCloseTo(1000, 3);
  });

  it('still refuses it when no audio frame follows', () => {
    expect(problem(flacOf([]))).toMatch(/no sound/);
    expect(problem(flacOf([0x00, 0x00, 0x00, 0x00]))).toMatch(/no sound/);
  });
});

describe('readAudio of an MP3 file with a VBRI header', () => {
  it('tells its length by the frame count the header holds', () => {
    // One MPEG-1 layer III frame, 128 kbit/s at 44.1 kHz: 417 bytes of 1152 samples.
    const frame = Buffer.alloc(417);
    frame.set([0xff, 0xfb, 0x90, 0x00]);
    frame.write('VBRI', 36, 'ascii');
    frame.writeUInt32BE(100, 36 + 14);
    const info = readAudio(frame);
    expect(info).toMatchObject({ type: 'mp3', sampleRate: 44_100, channels: 2 });
    expect(info.durationMs).toBeCloseTo((100 * 1152 * 1000) / 44_100, 3);
  });
});

describe('readAudio of files that only look like sound', () => {
  for (const [name, bytes] of Object.entries(headerOnlyFiles())) {
    it(`refuses ${name}`, () => {
      expect(problem(bytes)).not.toBe('');
    });
  }

  it('refuses a picture, a text, and random bytes named as sounds', () => {
    expect(problem(Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'))).toMatch(/not an MP3/);
    expect(problem(Buffer.from('just some words, not a sound file'))).toMatch(/not an MP3/);
    expect(problem(new Uint8Array(0))).toMatch(/not an MP3/);
    const noise = Uint8Array.from({ length: 4096 }, (_, i) => (i * 2654435761) >>> 24);
    noise.set([0xff, 0xfb, 0x90, 0x00]);
    expect(problem(noise)).toMatch(/no MP3 sound/);
  });

  it('refuses a sound file cut inside its header', () => {
    const wav = toneWav(100);
    expect(problem(wav.subarray(0, 20))).toMatch(/cut short|format/);
    expect(problem(Buffer.from('OggS\0\x02'))).toMatch(/cut short/);
    expect(problem(Buffer.from('fLaC\0\0'))).toMatch(/cut short/);
  });
});

describe('readAudio limits', () => {
  /** A WAV of `durationMs` made of zeros, read in parts as the main process reads a file. */
  function virtualWav(durationMs: number, sampleRate = 8000): AudioBytes {
    const head = toneWav(1, { sampleRate });
    const dataBytes = Math.round((sampleRate * durationMs) / 1000) * 2;
    head.writeUInt32LE(dataBytes, 40);
    const length = 44 + dataBytes;
    return {
      length,
      read: (at, count) => {
        const part = new Uint8Array(count);
        part.set(head.subarray(at, at + count).subarray(0, Math.max(0, 44 - at)), 0);
        return part;
      },
    };
  }

  it('takes a sound of 60 minutes and refuses one a little longer', () => {
    expect(readAudio(virtualWav(AUDIO_LIMITS.durationMs)).durationMs).toBe(AUDIO_LIMITS.durationMs);
    expect(problem(virtualWav(AUDIO_LIMITS.durationMs + 1000))).toMatch(/longer than 60 minutes/);
  });
});

describeWithFfmpeg('readAudio of converted sound files', () => {
  const wav = toneWav(1200, { sampleRate: 48_000, channels: 2 });
  const expected = { mp3: 'mp3', vorbis: 'ogg', opus: 'ogg', flac: 'flac' } as const;

  for (const to of Object.keys(CONVERSIONS) as Conversion[]) {
    it(`reads ${to}`, () => {
      const bytes = convertSound(wav, to);
      expect(assetTypeOfBytes(bytes)).toBe(expected[to]);
      const info = readAudio(bytes);
      expect(info.type).toBe(expected[to]);
      expect(info.channels).toBe(2);
      // MP3 and Opus pad their ends by a frame or two.
      expect(info.durationMs ?? 0).toBeGreaterThan(1100);
      expect(info.durationMs ?? 0).toBeLessThan(1400);
    });
  }

  it('reads the same file in parts', () => {
    const bytes = convertSound(wav, 'mp3');
    const parts: AudioBytes = {
      length: bytes.length,
      read: (at, count) => bytes.subarray(at, at + count),
    };
    expect(readAudio(parts)).toEqual(readAudio(bytes));
  });

  it('refuses a converted file cut after its header', () => {
    for (const to of ['vorbis', 'opus', 'flac', 'mp3'] as const) {
      const bytes = convertSound(wav, to);
      expect(() => readAudio(bytes.subarray(0, 40))).toThrow(AudioProblem);
    }
  });
});

describe('a sound file longer than a sound that is read whole', () => {
  const HOUR = 3_600_000;
  /** `count` frames of 72 ms at 8 kHz in mono: `index` 1 is 8 kb/s, 8 is 64 kb/s. */
  const frames = (count: number, index: number): Uint8Array => {
    const length = 72 * index;
    const bytes = new Uint8Array(count * length);
    for (let i = 0; i < count; i++) bytes.set([0xff, 0xe3, (index << 4) | 0x08, 0xc0], i * length);
    return bytes;
  };
  /** What is found, and how often the thread was given back on the way. */
  const look = async (bytes: Uint8Array) => {
    let pauses = 0;
    const found = await longSoundOf(bytes, async () => void pauses++);
    return { found, pauses };
  };
  /** An Ogg file of `size` bytes whose last page says that the sound ends at sample `granule` (Vorbis, stereo, 48 kHz). */
  const ogg = (size: number, granule: number): Uint8Array => {
    const bytes = Buffer.alloc(size);
    bytes.write('OggS', 0, 'latin1');
    bytes[5] = 2;
    bytes[26] = 1;
    bytes[27] = 30;
    bytes.write('\x01vorbis', 28, 'latin1');
    bytes[39] = 2;
    bytes.writeUInt32LE(48_000, 40);
    bytes.write('OggS', size - 100, 'latin1');
    bytes.writeBigInt64LE(BigInt(granule), size - 94);
    return bytes;
  };

  it('is told with its length and channels, one that is not with nothing', async () => {
    const long = toneWav(1.5 * HOUR, { sampleRate: 1000, channels: 2 });
    expect(problem(long)).toContain('longer than');
    expect((await look(long)).found).toEqual({ durationMs: 1.5 * HOUR, channels: 2 });
    expect((await look(toneWav(HOUR, { sampleRate: 1000 }))).found).toBeNull();
    expect((await look(Buffer.from('not a sound'))).found).toBeNull();
    expect((await look(new Uint8Array())).found).toBeNull();
  });

  it('has the frames of an MP3 counted, a few thousand at a time', async () => {
    const { found, pauses } = await look(frames(51_000, 1));
    expect(found!.durationMs).toBeCloseTo(51_000 * 72, 3);
    expect(pauses).toBe(6);
    // Ten minutes that start with a frame of the lowest bit rate, which alone would make it 80.
    const mixed = Buffer.concat([frames(1, 1), frames(8333, 8)]);
    expect(readMp3(audioBytes(mixed)).durationMs).toBeGreaterThan(HOUR);
    expect((await look(mixed)).found).toBeNull();
  });

  it('gives up on an MP3 with much in it that is no frame', async () => {
    const start = frames(51_000, 1);
    expect((await look(Buffer.concat([start, Buffer.alloc(1000)]))).found).not.toBeNull();
    const file = Buffer.concat([start, Buffer.alloc(20_000_000)]);
    let furthest = 0;
    const read = (at: number, count: number): Uint8Array => {
      furthest = Math.max(furthest, at);
      return file.subarray(at, at + count);
    };
    expect(await countedMp3Ms({ length: file.length, read }, async () => {})).toBeNull();
    expect(furthest).toBeLessThan(start.length + 70_000);
  });

  it('has the length of an Ogg only when its bytes can last that long', async () => {
    const samples = 5400 * 48_000;
    expect((await look(ogg(80_000_000, samples))).found).toEqual({
      durationMs: 5_400_000,
      channels: 2,
    });
    // 90 minutes in 1 MB, and a damaged position.
    expect((await look(ogg(1_000_000, samples))).found).toBeNull();
    expect((await look(ogg(80_000_000, 2 ** 53 - 1))).found).toBeNull();
  });

  it('has no length by a FLAC header, which a file cut in half keeps', async () => {
    const flac = Buffer.alloc(100_000);
    flac.set([...Buffer.from('fLaC'), 0x80, 0, 0, 34, 0x10, 0, 0x10, 0]);
    // 48 kHz, two channels, 16 bits, and 90 minutes of samples.
    flac.writeBigUInt64BE((48_000n << 44n) | (1n << 41n) | (15n << 36n) | 259_200_000n, 18);
    flac.set([0xff, 0xf8], 42);
    expect(readFlac(audioBytes(flac)).durationMs).toBe(5_400_000);
    expect((await look(flac)).found).toBeNull();
  });
});
