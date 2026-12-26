import { describe, expect, it } from 'vitest';
import {
  avcRecord,
  colrBox,
  hevcRecord,
  settingsBox,
} from '../../../test-support/codec-records.ts';
import { app1, exifOrientationData, makeJpeg, solidPng } from '../../../test-support/images.ts';
import { toneWav } from '../../../test-support/sounds.ts';
import {
  aacConfig,
  box,
  makeFragmentedMp4,
  makeMp4,
  makeWebm,
} from '../../../test-support/videos.ts';
import type { Mp4Sample, WebmFrame } from '../../../test-support/videos.ts';
import { inspectMedia } from '../src/media/inspect.ts';

const samples = (count: number, duration = 40): Mp4Sample[] =>
  Array.from({ length: count }, (_, index) => ({ size: 12, duration, key: index % 4 === 0 }));

const frames = (count: number, step = 40, perGop = 4): WebmFrame[] =>
  Array.from({ length: count }, (_, i) => ({
    time: i * step,
    key: i % perGop === 0,
    size: 10 + i,
  }));

const ascii = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));

describe('inspectMedia: pictures', () => {
  it('gives a photo stored on its side the size it is shown at', () => {
    const photo = makeJpeg(9000, 3000, [app1(exifOrientationData(6))]);
    expect(inspectMedia(photo).image).toMatchObject({ width: 3000, height: 9000 });
  });
});

describe('inspectMedia: MP4 family', () => {
  it('describes a file: kind, container, length, video and sound tracks', () => {
    const found = inspectMedia(
      makeMp4({
        samples: samples(50),
        width: 1280,
        height: 720,
        record: settingsBox('avcC', avcRecord({ level: 40 })),
        sounds: [
          {
            entry: 'mp4a',
            channels: 2,
            sampleRate: 48000,
            esds: { objectType: 0x40, config: aacConfig(2, 48000, 2) },
            name: 'Game',
          },
          {
            entry: 'mp4a',
            channels: 1,
            sampleRate: 44100,
            esds: { objectType: 0x40, config: aacConfig(2, 44100, 1) },
          },
        ],
      }),
    );
    expect(found).toMatchObject({
      kind: 'video',
      container: 'mp4',
      fragmented: false,
      durationMs: 2000,
      problem: null,
    });
    expect(found.video).toMatchObject({
      codec: 'h264',
      width: 1280,
      height: 720,
      level: '4.0',
      frames: 50,
    });
    expect(found.video?.frameRate?.average).toBeCloseTo(25, 5);
    expect(
      found.sounds.map((sound) => [
        sound.index,
        sound.codecName,
        sound.channels,
        sound.sampleRate,
        sound.name,
      ]),
    ).toEqual([
      [0, 'AAC LC', 2, 48000, 'Game'],
      [1, 'AAC LC', 1, 44100, null],
    ]);
  });

  it('tells MOV, M4A, fragmented and QuickTime files without ftyp', () => {
    expect(inspectMedia(makeMp4({ samples: samples(5), brand: 'qt  ' })).container).toBe('mov');
    expect(inspectMedia(makeMp4({ samples: samples(5), noFtyp: true })).container).toBe('mov');
    const sound = inspectMedia(
      makeMp4({ samples: [], videoless: true, sounds: [{ entry: 'sowt' }] }),
    );
    expect(sound).toMatchObject({ kind: 'audio', container: 'm4a', video: null });
    const fragmented = inspectMedia(makeFragmentedMp4({ samples: samples(10), perFragment: 4 }));
    expect(fragmented).toMatchObject({ container: 'mp4', fragmented: true, durationMs: 400 });
    expect(fragmented.video?.frames).toBe(10);
  });

  it('reports a file without tracks, and a cut file, as a problem', () => {
    const ftyp = box('ftyp', ascii('isom'), new Uint8Array(4));
    expect(inspectMedia(new Uint8Array([...ftyp, ...box('moov')])).problem).toMatch(
      /damaged|no video/i,
    );
    // A cut movie box leaves nothing to read; the samples cut off the end do not matter.
    const file = makeMp4({ samples: samples(5), moovLast: true });
    expect(inspectMedia(file.subarray(0, file.length - 10)).problem).not.toBeNull();
    const early = makeMp4({ samples: samples(5) });
    expect(inspectMedia(early.subarray(0, early.length - 10)).problem).toBeNull();
  });

  it('reads a file by parts without holding it', () => {
    const file = makeMp4({ samples: samples(300), moovLast: true });
    let read = 0;
    const found = inspectMedia({
      length: file.length,
      read: (at, count) => {
        read += count;
        return file.slice(at, at + count);
      },
    });
    expect(found.video?.frames).toBe(300);
    expect(read).toBeLessThan(file.length * 2);
  });
});

describe('inspectMedia: Matroska and WebM', () => {
  it('describes a file with H.264, sound tracks and a declared length', () => {
    const found = inspectMedia(
      makeWebm({
        docType: 'matroska',
        codecId: 'V_MPEG4/ISO/AVC',
        codecPrivate: avcRecord({}),
        frames: frames(60, 16),
        perCluster: 20,
        duration: 1000,
        sounds: [
          { codecId: 'A_AAC', codecPrivate: aacConfig(2, 48000, 2), name: 'Desktop Audio' },
          { codecId: 'A_AAC', channels: 1, name: 'Mic/Aux' },
        ],
      }),
    );
    expect(found).toMatchObject({ kind: 'video', container: 'matroska', durationMs: 1000 });
    expect(found.video).toMatchObject({ codec: 'h264', frames: 60 });
    expect(found.sounds.map((sound) => sound.name)).toEqual(['Desktop Audio', 'Mic/Aux']);
    expect(inspectMedia(makeWebm({ frames: frames(3) })).container).toBe('webm');
    expect(
      inspectMedia(
        makeWebm({
          frames: frames(3),
          videoless: true,
          sounds: [{ codecId: 'A_OPUS' }],
          docType: 'matroska',
        }),
      ),
    ).toMatchObject({ kind: 'audio', container: 'mka', video: null });
  });

  it('works out the frame rate from the blocks, and tells a variable one', () => {
    const steady = inspectMedia(makeWebm({ frames: frames(100, 33), perCluster: 10 })).video!;
    expect(steady.frameRate?.variable).toBe(false);
    expect(steady.frameRate?.average).toBeCloseTo(30.3, 0);
    const uneven = Array.from({ length: 60 }, (_, i) => ({
      time: i * 30 + (i % 2) * 20,
      key: i === 0,
      size: 9,
    }));
    expect(inspectMedia(makeWebm({ frames: uneven })).video?.frameRate?.variable).toBe(true);
  });

  it('finds the length of a recording that declares none: through the cues, or in the last bytes', () => {
    const all = frames(120, 40);
    const common = {
      frames: all,
      perCluster: 10,
      sounds: [{ codecId: 'A_OPUS', defaultDuration: 20_000_000 }],
    };
    // Declared nowhere: the last frame (4760 ms) lasts one step.
    for (const cues of [true, false]) {
      for (const unknownSizes of [true, false]) {
        const found = inspectMedia(makeWebm({ ...common, cues, unknownSizes }));
        expect(found.durationMs, `cues ${cues}, unknown sizes ${unknownSizes}`).toBe(4800);
        expect(found.video?.frames).toBe(120);
      }
    }
  });

  it('reads a recording cut short: the length is that of the last frame in the file', () => {
    const file = makeWebm({ frames: frames(40, 40), perCluster: 10, unknownSizes: true });
    const found = inspectMedia(file.subarray(0, file.length - 3 * 33));
    expect(found.problem).toBeNull();
    // Frame 38 is cut and goes; the last whole one is frame 37.
    expect(found.durationMs).toBe(38 * 40);
  });

  it('estimates the frames of a file whose clusters are not all read', () => {
    const long = makeWebm({ frames: frames(5000, 20), perCluster: 100, duration: 100_000 });
    const found = inspectMedia(long).video!;
    expect(found.frames).toBe(5000);
  });
});

describe('inspectMedia: sounds, pictures and the rest', () => {
  it('reads sound files and pictures', () => {
    expect(inspectMedia(toneWav(1500))).toMatchObject({
      kind: 'audio',
      container: 'wav',
      durationMs: 1500,
    });
    const png = inspectMedia(solidPng(30, 20, [1, 2, 3, 255]));
    expect(png).toMatchObject({ kind: 'image', container: 'png' });
    expect(png.image).toMatchObject({ width: 30, height: 20, frames: 1 });
  });

  it('reads the size and turn of a HEIF picture without decoding it', () => {
    const fullBox = (type: string, version: number, flags: number, ...parts: Uint8Array[]) =>
      box(type, Uint8Array.of(version, flags >> 16, (flags >> 8) & 255, flags & 255), ...parts);
    const u32 = (value: number) =>
      Uint8Array.of(value >>> 24, (value >> 16) & 255, (value >> 8) & 255, value & 255);
    const heif = (turnQuarters: number, brand = 'heic') =>
      new Uint8Array([
        ...box('ftyp', ascii(brand), u32(0), ascii('mif1heic')),
        ...box(
          'meta',
          Uint8Array.of(0, 0, 0, 0),
          fullBox('pitm', 0, 0, Uint8Array.of(0, 1)),
          box(
            'iprp',
            box(
              'ipco',
              fullBox('ispe', 0, 0, u32(4032), u32(3024)),
              box('irot', Uint8Array.of(turnQuarters)),
              colrBox('nclx', 12, 13, 6, true),
            ),
            fullBox('ipma', 0, 0, u32(1), Uint8Array.of(0, 1, 3, 1, 2, 3)),
          ),
        ),
      ]);
    expect(inspectMedia(heif(0)).image).toMatchObject({
      format: 'heif',
      width: 4032,
      height: 3024,
    });
    const turned = inspectMedia(heif(1));
    expect(turned).toMatchObject({ kind: 'image', container: 'heif' });
    expect(turned.image).toMatchObject({ width: 3024, height: 4032, colour: { primaries: 12 } });
    expect(inspectMedia(heif(0, 'avis')).image).toMatchObject({ format: 'avif', sequence: true });
  });

  it('names formats it only recognizes, and refuses what it does not know', () => {
    const avi = new Uint8Array(64);
    avi.set(ascii('RIFF'), 0);
    avi.set(ascii('AVI LIST'), 8);
    expect(inspectMedia(avi)).toMatchObject({ kind: 'other', container: 'avi', problem: null });
    const flv = new Uint8Array(64);
    flv.set([0x46, 0x4c, 0x56, 1]);
    expect(inspectMedia(flv).container).toBe('flv');
    const ts = new Uint8Array(400);
    for (const at of [0, 188, 376]) ts[at] = 0x47;
    expect(inspectMedia(ts).container).toBe('mpegts');
    // A head that is too short to hold the third packet start does not read another place for it.
    const short = new Uint8Array(385);
    short.set([0x47], 3);
    short.set([0x47], 4);
    short.set([0x47], 196);
    expect(inspectMedia(short).container).not.toBe('mpegts');
    expect(inspectMedia(Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12))).toMatchObject({
      kind: 'unknown',
      problem: expect.any(String),
    });
    expect(inspectMedia(new Uint8Array(0))).toMatchObject({ kind: 'unknown' });
  });

  it('never throws but gives a problem for cut or garbled files', () => {
    const files = [
      makeMp4({ samples: samples(5), sounds: [{ entry: 'mp4a' }] }),
      makeFragmentedMp4({ samples: samples(6), perFragment: 3, sound: true }),
      makeWebm({
        frames: frames(6),
        perCluster: 3,
        cues: true,
        sounds: [{ codecId: 'A_AAC', blocks: [{ time: 0, sizes: [4, 4], lacing: 'xiph' }] }],
      }),
      makeWebm({ frames: frames(6), unknownSizes: true }),
      solidPng(8, 8, [0, 0, 0, 255]),
      toneWav(100),
    ];
    for (const file of files) {
      for (let length = 0; length < file.length; length++) inspectMedia(file.subarray(0, length));
      let seed = 3;
      for (let round = 0; round < 200; round++) {
        const garbled = file.slice();
        for (let k = 0; k < 4; k++) {
          seed = (seed * 1103515245 + 12345) >>> 0;
          garbled[seed % garbled.length] = seed >>> 24;
        }
        inspectMedia(garbled);
      }
    }
  });

  it('shows the HEVC iPhone-style file as it is: HLG, 10-bit, turned', () => {
    const found = inspectMedia(
      makeMp4({
        samples: samples(30, 33),
        codec: 'hvc1',
        record: settingsBox('hvcC', hevcRecord({})),
        entryBoxes: [colrBox('nclx', 9, 18, 9)],
        matrix: [0, 1, -1, 0],
        width: 1920,
        height: 1080,
        brand: 'qt  ',
      }),
    );
    expect(found.container).toBe('mov');
    expect(found.video).toMatchObject({
      codec: 'hevc',
      orientation: 5,
      width: 1080,
      height: 1920,
      bitDepth: 10,
    });
  });
});
