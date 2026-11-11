import { describe, expect, it } from 'vitest';
import { aacConfig, box, makeMp4 } from '../../../test-support/videos.ts';
import type { Mp4Options, Mp4Sample } from '../../../test-support/videos.ts';
import { readVideo } from '../src/media/probe.ts';
import { VideoReader } from '../src/media/reader.ts';
import { openMp4 } from '../src/media/mp4/movie.ts';
import { mp4Sounds } from '../src/media/mp4/movie.ts';
import { readMp4 } from '../src/media/mp4/read.ts';
import { VideoProblem } from '../src/media/video-info.ts';

const samples = (count: number): Mp4Sample[] =>
  Array.from({ length: count }, (_, index) => ({ size: 12, duration: 40, key: index % 4 === 0 }));

/** The movie of `options` as the extended reader opens it. */
function open(options: Partial<Mp4Options>) {
  const reader = new VideoReader(makeMp4({ samples: samples(4), ...options }));
  return { reader, movie: openMp4(reader, true) };
}

describe('MP4 family: brands and the start of a file', () => {
  it('tells MP4, M4V, QuickTime and sound files apart by the brand and the tracks', () => {
    expect(open({}).movie.family).toBe('mp4');
    expect(open({ brand: 'qt  ' }).movie.family).toBe('mov');
    expect(open({ brand: 'M4V ' }).movie.family).toBe('m4v');
    expect(open({ brand: 'M4VH' }).movie.family).toBe('m4v');
    // A sound file is M4A whatever its brand.
    for (const brand of ['M4A ', 'isom', 'qt  ']) {
      const { movie } = open({ brand, videoless: true, sounds: [{ entry: 'mp4a' }] });
      expect(movie.family).toBe('m4a');
      expect(movie.video).toBeNull();
    }
  });

  it('reads a QuickTime file as the application reads an MP4', () => {
    const mov = makeMp4({ samples: samples(5), brand: 'qt  ', audio: 'sowt' });
    expect(readVideo(mov).info).toMatchObject({
      type: 'mp4',
      codec: 'h264',
      frames: 5,
      audio: 'sowt',
    });
  });

  it('reads QuickTime files that have no ftyp box and start with moov, wide, free or mdat', () => {
    for (const options of [
      { noFtyp: true },
      { noFtyp: true, leading: [{ type: 'wide', size: 0 }] },
      { noFtyp: true, leading: [{ type: 'free', size: 40 }], moovLast: true },
      { noFtyp: true, leading: [{ type: 'skip', size: 3 }], moovLast: true },
    ] satisfies Partial<Mp4Options>[]) {
      const file = makeMp4({ samples: samples(6), ...options });
      const track = readMp4(new VideoReader(file), true);
      expect(track.sizes.length).toBe(6);
      expect(open(options).movie.family).toBe('mov');
      // The application's own video elements still take only files that start with ftyp.
      expect(() => readMp4(new VideoReader(file))).toThrow(/does not start with ftyp/);
      expect(() => readVideo(file)).toThrow(VideoProblem);
    }
  });

  it('refuses pictures of the HEIF family and files that start with anything else', () => {
    expect(() => open({ brand: 'heic' })).toThrow(/picture/);
    expect(() => open({ brand: 'avif' })).toThrow(/picture/);
    const other = new VideoReader(box('meta', new Uint8Array(8)));
    expect(() => openMp4(other, true)).toThrow(/does not start with ftyp/);
  });

  it('takes the last box of a file cut short as far as it goes, but only when asked to', () => {
    const file = makeMp4({ samples: samples(8), moovLast: true });
    const cut = file.subarray(0, file.length - 30);
    // The moov box is last and cut: the file has no usable movie either way.
    expect(() => openMp4(new VideoReader(cut), true)).toThrow(VideoProblem);
    const early = makeMp4({ samples: samples(8) });
    const trimmed = early.subarray(0, early.length - 20);
    expect(() => openMp4(new VideoReader(trimmed), false)).toThrow(/does not fit/);
    expect(openMp4(new VideoReader(trimmed), true).video).not.toBeNull();
  });
});

describe('MP4 family: tracks', () => {
  it('lists every sound track with its codec, channels, rate and name, and passes other tracks over', () => {
    const { reader, movie } = open({
      audio: 'mp4a',
      sounds: [
        {
          entry: 'mp4a',
          channels: 2,
          sampleRate: 48000,
          esds: { objectType: 0x40, config: aacConfig(2, 48000, 2) },
          name: 'Desktop Audio',
        },
        {
          entry: 'mp4a',
          channels: 1,
          sampleRate: 44100,
          esds: { objectType: 0x40, config: aacConfig(2, 44100, 1) },
          name: 'Mic',
          udtaName: true,
        },
      ],
      otherTracks: [
        { handler: 'tmcd', entry: 'tmcd' },
        { handler: 'text', entry: 'text' },
      ],
    });
    expect(movie.sounds.length).toBe(3);
    const sounds = mp4Sounds(reader, movie);
    expect(sounds[1]).toMatchObject({
      entry: 'mp4a',
      channels: 2,
      sampleRate: 48000,
      name: 'Desktop Audio',
      info: { codec: 'aac', name: 'AAC LC', direct: true },
    });
    expect(sounds[2]).toMatchObject({ channels: 1, sampleRate: 44100, name: 'Mic' });
    // The sound track written before had no description at all.
    expect(sounds[0]?.name).toBeNull();
  });

  it('names a track by its handler unless that is the default of a program', () => {
    const { reader, movie } = open({
      sounds: [
        { entry: 'Opus', channels: 6, name: 'SoundHandler' },
        { entry: 'Opus', channels: 2, name: 'Game' },
      ],
    });
    const sounds = mp4Sounds(reader, movie);
    expect(sounds[0]).toMatchObject({ name: null, channels: 6, sampleRate: 48000 });
    expect(sounds[1]?.name).toBe('Game');
  });

  it('keeps a name that only ends like a default one, and drops the defaults of programs', () => {
    const names = [
      'SoundHandler',
      'Core Media Audio',
      'Apple Sound Media Handler',
      'GPAC ISO Audio Handler',
      'Chandler',
      'Desktop Audio',
    ];
    const { reader, movie } = open({ sounds: names.map((name) => ({ entry: 'Opus', name })) });
    expect(mp4Sounds(reader, movie).map((sound) => sound.name)).toEqual([
      null,
      null,
      null,
      null,
      'Chandler',
      'Desktop Audio',
    ]);
  });

  it('tells the audio object type of AAC: LC, HE-AAC, HE-AAC v2 and others', () => {
    const entry = (objectType: number, config: Uint8Array) => ({
      entry: 'mp4a',
      esds: { objectType: 0x40, config },
      channels: objectType === 29 ? 2 : 1,
    });
    const { reader, movie } = open({
      sounds: [
        entry(2, aacConfig(2, 44100, 2)),
        entry(5, aacConfig(5, 48000, 2)),
        entry(1, aacConfig(1, 48000, 2)),
        { entry: 'mp4a', esds: { objectType: 0x6b } },
        { entry: 'mp4a', esds: { objectType: 0x40 } },
      ],
    });
    const sounds = mp4Sounds(reader, movie);
    expect(sounds.map((sound) => sound.info.name)).toEqual([
      'AAC LC',
      'HE-AAC',
      'AAC Main',
      'MP3',
      'AAC',
    ]);
    // Only LC is read as it is: HE-AAC is converted (a decoder may give its core rate).
    expect(sounds.map((sound) => sound.info.direct)).toEqual([true, false, false, true, true]);
    // HE-AAC gives the rate of its output.
    expect(sounds[1]?.sampleRate).toBe(48000);
  });

  it('tells the HE-AAC an LC configuration signals in its extension, and is not misled by one that has none', () => {
    // Bits to bytes: LC, 24 kHz, stereo, no core coder, then the SBR extension (sync 0x2b7,
    // object type 5, SBR present, output rate index 3) or nothing.
    const bytes = (bits: string): Uint8Array => {
      const padded = bits.padEnd(Math.ceil(bits.length / 8) * 8, '0');
      return Uint8Array.from({ length: padded.length / 8 }, (_, i) =>
        Number.parseInt(padded.slice(i * 8, i * 8 + 8), 2),
      );
    };
    const lc = '00010' + '0110' + '0010' + '000';
    const signalled = bytes(`${lc}01010110111` + '00101' + '1' + '0011');
    const notPresent = bytes(`${lc}01010110111` + '00101' + '0' + '0011');
    const { reader, movie } = open({
      sounds: [
        { entry: 'mp4a', esds: { objectType: 0x40, config: signalled } },
        { entry: 'mp4a', esds: { objectType: 0x40, config: notPresent } },
        { entry: 'mp4a', esds: { objectType: 0x40, config: bytes(lc) } },
      ],
    });
    const sounds = mp4Sounds(reader, movie);
    expect(sounds.map((sound) => sound.info.name)).toEqual(['HE-AAC', 'AAC LC', 'AAC LC']);
    expect(sounds.map((sound) => sound.info.direct)).toEqual([false, true, true]);
  });

  it('tells PCM, and the codecs that are converted', () => {
    const { reader, movie } = open({
      sounds: [
        { entry: 'sowt', channels: 2, sampleRate: 44100 },
        { entry: 'in24', channels: 2, sampleRate: 48000, bits: 24 },
        { entry: 'lpcm', channels: 2, sampleRate: 96000, bits: 24, version: 2 },
        { entry: 'twos', channels: 2, sampleRate: 48000, version: 1 },
        { entry: 'ac-3', channels: 6 },
        { entry: 'ec-3', channels: 6 },
        { entry: 'alac', channels: 2 },
        { entry: 'fLaC', channels: 2, sampleRate: 44100 },
        { entry: 'enca', channels: 2 },
      ],
    });
    const sounds = mp4Sounds(reader, movie);
    expect(sounds.map((sound) => sound.info.codec)).toEqual([
      'pcm',
      'pcm',
      'pcm',
      'pcm',
      'ac3',
      'eac3',
      'alac',
      'flac',
      'other',
    ]);
    expect(sounds.map((sound) => sound.bitDepth)).toEqual([
      16,
      24,
      24,
      16,
      null,
      null,
      null,
      null,
      null,
    ]);
    expect(sounds[2]).toMatchObject({ sampleRate: 96000, channels: 2 });
    expect(sounds[3]).toMatchObject({ sampleRate: 48000, channels: 2 });
    expect(sounds.map((sound) => sound.info.direct)).toEqual([
      true,
      true,
      true,
      true,
      false,
      false,
      false,
      true,
      false,
    ]);
    expect(sounds[8]?.encrypted).toBe(true);
  });

  it('refuses a sound file as a video, and a file with no tracks at all', () => {
    const sound = makeMp4({ samples: [], videoless: true, sounds: [{ entry: 'mp4a' }] });
    expect(() => readMp4(new VideoReader(sound), true)).toThrow(/no video track/);
    expect(() => readVideo(sound)).toThrow(/no video track/);
  });
});
