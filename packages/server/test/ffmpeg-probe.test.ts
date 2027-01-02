import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { FfmpegInfo } from '@ord/core';
import { NO_FFMPEG_MEDIA } from '@ord/core';
import {
  factsFromRead,
  parseProbe,
  parseLengthFromStart,
  parseStart,
  probeArguments,
  probeWithFfmpeg,
  clockWithFfmpeg,
} from '../src/ffmpeg/probe.ts';
import type { RunProgram } from '../src/ffmpeg/detect.ts';
import {
  NOT_MEDIA,
  NOT_MEDIA_EXTENSIONS,
  NO_FFMPEG_TO_READ,
  readableFacts,
} from '../src/media/readable-facts.ts';
import { judgeMedia } from '@ord/core';
import type { MediaFacts } from '@ord/core';

const FILE = '/videos/IMG_0001.MOV';

const READS = `Input #0, mov,mp4,m4a,3gp,3g2,mj2, from '${FILE}':
  Metadata:
    major_brand     : qt
  Duration: 00:00:12.50, start: 0.000000, bitrate: 17000 kb/s
  Stream #0:0(und): Video: hevc (Main 10) (hvc1 / 0x31637668), yuv420p10le, 3840x2160, 17000 kb/s, 30 fps
  Stream #0:1(und): Audio: aac (LC) (mp4a / 0x6134706D), 48000 Hz, stereo, fltp, 128 kb/s
At least one output file must be specified
`;

const BROKEN = `[mov,mp4,m4a,3gp,3g2,mj2 @ 0x55d] moov atom not found
${FILE}: Invalid data found when processing input
`;

function found(path: string | null = '/usr/bin/ffmpeg'): FfmpegInfo {
  return {
    found: path !== null,
    path,
    version: '7.1',
    source: 'path',
    encoders: [],
    media: { ...NO_FFMPEG_MEDIA, encoders: { libx264: true, libopenh264: false, aac: true } },
  } as unknown as FfmpegInfo;
}

const run =
  (stderr: string): RunProgram =>
  async () => ({ code: 1, stdout: '', stderr });

const unknownFacts = (problem: string | null = null): MediaFacts => ({
  kind: 'unknown',
  container: '',
  fragmented: false,
  durationMs: null,
  video: null,
  sounds: [],
  image: null,
  problem: problem ?? 'This is not a video, sound or picture file that can be read.',
});

const damagedMov = (): MediaFacts => ({
  ...unknownFacts('The video file is damaged.'),
  kind: 'video',
  container: 'mp4',
});

describe('parsing ffmpeg -i', () => {
  it('reads the format, the length and the streams of a file it reads', () => {
    const probe = parseProbe(READS, FILE);
    expect(probe).toMatchObject({
      readable: true,
      read: {
        format: 'mov',
        durationMs: 12_500,
        hasVideo: true,
        sounds: [{ codec: 'aac', channels: 2, sampleRate: 48000 }],
      },
    });
  });

  it('reads a sound-only file, and takes a cover picture for no video', () => {
    const audio = `Input #0, mp3, from 'a.mp3':
  Duration: 00:03:00.00, start: 0.0, bitrate: 128 kb/s
  Stream #0:0: Audio: mp3, 44100 Hz, mono, fltp, 128 kb/s
  Stream #0:1: Video: mjpeg (Baseline), yuvj420p, 500x500 [SAR 1:1 DAR 1:1], 90k tbr (attached pic)
`;
    expect(parseProbe(audio, 'a.mp3')).toMatchObject({
      readable: true,
      read: { hasVideo: false, sounds: [{ codec: 'mp3', channels: 1, sampleRate: 44100 }] },
    });
  });

  it('numbers the sounds as ffmpeg does, whatever the order and however often it lists them', () => {
    const text = `Input #0, mpegts, from 'a.ts':
  Duration: 00:00:02.01, start: 1.429089, bitrate: 1073 kb/s
  Program 1
  Stream #0:0[0x100]: Video: mpeg2video (Main), yuv420p, 160x90, 25 fps, 25 tbr, 90k tbn
  Stream #0:2[0x102](eng): Audio: ac3, 48000 Hz, 5.1(side), fltp, 384 kb/s
  Program 2
  Stream #0:1[0x101]: Audio: mp2, 44100 Hz, mono, s16p, 384 kb/s
  Stream #0:2[0x102](eng): Audio: ac3, 48000 Hz, 5.1(side), fltp, 384 kb/s
`;
    expect(parseProbe(text, 'a.ts')).toMatchObject({
      readable: true,
      read: {
        sounds: [
          { codec: 'mp2', channels: 1 },
          { codec: 'ac3', channels: 6 },
        ],
      },
    });
  });

  it('gives its own reason, without the path, for a file it cannot read', () => {
    expect(parseProbe(BROKEN, FILE)).toEqual({
      readable: false,
      reason: 'Invalid data found when processing input',
      started: true,
      streams: null,
    });
  });

  it('does not take a file with streams but no length for readable, and says what it found', () => {
    const text = READS.replace('Duration: 00:00:12.50', 'Duration: N/A');
    expect(parseProbe(text, FILE)).toMatchObject({
      readable: false,
      streams: 'mov, hevc, aac',
    });
  });

  it('reads a still picture, which has no length or one frame, as a picture to convert', () => {
    const still = (duration: string, line: string) => `Input #0, tiff_pipe, from 'a.tif':
  Duration: ${duration}, bitrate: N/A
  Stream #0:0: ${line}
`;
    const tiff = 'Video: tiff, rgb24, 640x480, 25 tbr, 25 tbn';
    for (const duration of ['N/A', '00:00:00.00', '00:00:00.04']) {
      expect(parseProbe(still(duration, tiff), 'a.tif')).toMatchObject({
        readable: true,
        read: { picture: { codec: 'tiff', width: 640, height: 480 }, durationMs: null },
      });
    }
    // Two seconds is a video, and a frame's length with no frame rate to say so is not trusted.
    expect(parseProbe(still('00:00:02.00', tiff), 'a.tif')).toMatchObject({
      readable: true,
      read: { picture: null, durationMs: 2000 },
    });
    expect(parseProbe(still('00:00:00.04', 'Video: tiff, rgb24, 640x480'), 'a.tif')).toMatchObject({
      readable: true,
      read: { picture: null, durationMs: 40 },
    });
  });

  it('does not take a raw video stream without a length for a picture', () => {
    const raw = (demuxer: string, line: string) => `Input #0, ${demuxer}, from 'a.h264':
  Duration: N/A, bitrate: N/A
  Stream #0:0: ${line}
`;
    expect(
      parseProbe(raw('h264', 'Video: h264 (High), yuv420p, 1920x1080, 25 fps, 25 tbr'), 'a.h264'),
    ).toMatchObject({ readable: false, streams: 'h264, h264' });
    expect(
      parseProbe(raw('mpegvideo', 'Video: mpeg2video, yuv420p, 720x576, 25 fps'), 'a.m2v'),
    ).toMatchObject({ readable: false });
    // A picture the image demuxer reads is one, with whatever codec it names.
    expect(
      parseProbe(raw('image2', 'Video: hevc, yuv420p, 640x480, 25 tbr'), 'a.hif'),
    ).toMatchObject({ readable: true, read: { picture: { width: 640, height: 480 } } });
  });

  it('reads pictures of one or a few pixels, and not a hex number for a size', () => {
    const text = (line: string) => `Input #0, png_pipe, from 'a.png':
  Duration: N/A, bitrate: N/A
  Stream #0:0: ${line}
`;
    for (const [size, w, h] of [
      ['1x1', 1, 1],
      ['8x8', 8, 8],
    ] as const) {
      expect(parseProbe(text(`Video: png, rgba(pc), ${size}, 25 fps`), 'a.png')).toMatchObject({
        readable: true,
        read: { picture: { width: w, height: h } },
      });
    }
    // `0x31637668` is a codec tag, not a size.
    expect(
      parseProbe(text('Video: png (hvc1 / 0x31637668), rgba(pc), 25 fps'), 'a.png'),
    ).toMatchObject({ readable: false });
  });

  it('does not take a sound without a length for a picture', () => {
    const text =
      "Input #0, aac, from 'a.aac':\n  Duration: N/A\n  Stream #0:0: Audio: aac (LC), 44100 Hz, stereo, fltp\n";
    expect(parseProbe(text, 'a.aac')).toMatchObject({ readable: false, streams: 'aac, aac' });
  });
});

describe('asking ffmpeg to read a file', () => {
  it('runs `-hide_banner -i <file>` with the ffmpeg found', async () => {
    let seen: readonly string[] = [];
    const spy: RunProgram = async (program, args) => {
      seen = [program, ...args];
      return { code: 1, stdout: '', stderr: READS };
    };
    await probeWithFfmpeg(found(), FILE, spy);
    expect(seen).toEqual([
      '/usr/bin/ffmpeg',
      ...['-hide_banner', '-nostdin', '-protocol_whitelist', 'file'],
      ...['-i', path.resolve(FILE)],
    ]);
  });

  it('only allows the file protocol and puts the path after -i as an absolute path', () => {
    const args = probeArguments('-evil.mp4');
    const whitelist = args.indexOf('-protocol_whitelist');
    expect(args[whitelist + 1]).toBe('file');
    expect(whitelist).toBeLessThan(args.indexOf('-i'));
    // A name that starts with a dash is made absolute, so it is neither an option nor standard input.
    expect(args[args.indexOf('-i') + 1]).toBe(path.resolve('-evil.mp4'));
    expect(path.isAbsolute(args.at(-1)!)).toBe(true);
    expect(probeArguments('-').at(-1)).not.toBe('-');
  });

  it('says so when there is no ffmpeg or it cannot start', async () => {
    expect(await probeWithFfmpeg(found(null), FILE, run(READS))).toMatchObject({
      readable: false,
      started: false,
    });
    const failing: RunProgram = async () => {
      throw new Error('spawn ENOENT');
    };
    expect(await probeWithFfmpeg(found(), FILE, failing)).toMatchObject({
      readable: false,
      started: false,
    });
  });
});

describe('the earliest time ffmpeg reads in a file', () => {
  it('is the start it prints with the length, before 0 or after it', () => {
    expect(parseStart(READS)).toBe(0);
    const at = (start: string) => READS.replace('start: 0.000000', `start: ${start}`);
    expect(parseStart(at('-0.021000'))).toBe(-0.021);
    expect(parseStart(at('599.979000'))).toBe(599.979);
    expect(parseStart(READS.replace(', start: 0.000000', ''))).toBeNull();
    expect(parseStart(BROKEN)).toBeNull();
  });

  it('is read from the length line only, not from metadata that looks like it', () => {
    const tagged = READS.replace(
      '    major_brand     : qt\n',
      '    major_brand     : qt\n    comment         : cut at 1:00, start: 999\n',
    );
    expect(tagged).toContain(', start: 999');
    expect(parseStart(tagged)).toBe(0);
    expect(parseStart(tagged.replace(', start: 0.000000', ''))).toBeNull();
  });

  it('is not read from a file name with a line break in it', () => {
    const named = READS.replace(`from '${FILE}'`, "from 'x\nDuration: 1, start: 44.mkv'");
    expect(parseStart(named)).toBe(0);
    const unknown = named.replace(
      'Duration: 00:00:12.50, start: 0.000000',
      'Duration: N/A, start: 7.5',
    );
    expect(parseStart(unknown)).toBe(7.5);
    const line = 'Duration: 00:00:01.00, start: 44.000000, bitrate: 1 kb/s';
    expect(parseStart(READS.replace(`from '${FILE}'`, `from 'x\n${line}\ny.mov'`))).toBe(0);
  });

  it('is read from the last such line before the chapters and streams', () => {
    const fake = '  Duration: 00:00:01.00, start: 44.000000, bitrate: 1 kb/s';
    const named = READS.replace(`from '${FILE}'`, `from 'x\n${fake}\ny.mov'`);
    const keyed = READS.replace('    major_brand     : qt\n', `    x\n${fake}: v\n`);
    const chaptered = READS.replace(
      '  Stream #',
      `  Chapters:\n    Chapter #0:0: start 0.000000, end 1.000000\n      Metadata:\n        x\n${fake}: v\n  Stream #`,
    );
    const streamed = READS.replace('  Stream #', `  Stream #0:9: Data: none\n${fake}\n  Stream #`);
    for (const output of [named, keyed, chaptered, streamed]) {
      expect(output).toContain(fake);
      expect(parseStart(output)).toBe(0);
    }
  });

  it('is asked of the ffmpeg found, and unknown without one or when it cannot run', async () => {
    let seen: readonly string[] = [];
    const spy: RunProgram = async (program, args) => {
      seen = [program, ...args];
      return { code: 1, stdout: '', stderr: READS.replace('start: 0.000000', 'start: -0.006500') };
    };
    expect(await clockWithFfmpeg(found(), FILE, spy)).toEqual({
      start: -0.0065,
      lengthFromStart: false,
    });
    expect(seen).toEqual(['/usr/bin/ffmpeg', ...probeArguments(FILE)]);
    expect((await clockWithFfmpeg(found(null), FILE, run(READS))).start).toBeNull();
    const failing: RunProgram = async () => {
      throw new Error('spawn ENOENT');
    };
    expect((await clockWithFfmpeg(found(), FILE, failing)).start).toBeNull();
    const slow: RunProgram = async () => ({ code: null, stdout: '', stderr: '' });
    expect((await clockWithFfmpeg(found(), FILE, slow)).start).toBeNull();
  });

  it('tells where the length a Matroska file prints starts by the program that wrote it', () => {
    const matroska = (encoder: string, length: string) =>
      `Input #0, matroska,webm, from 'clip.mkv':\n  Metadata:\n    ${encoder}\n  Duration: ${length}, start: 20.000000, bitrate: 11 kb/s\n  Stream #0:0: Video: h264, yuv420p, 64x36, 10 fps\n    Metadata:\n      ENCODER         : Lavc60.31.102 libx264\n`;
    expect(parseLengthFromStart(matroska('ENCODER         : Lavf60.16.100', '00:01:20.00'))).toBe(
      false,
    );
    expect(parseLengthFromStart(matroska('encoder         : Lavf', '00:01:20.00'))).toBe(false);
    const mkvmerge = matroska(
      'encoder         : libebml v1.4.5 + libmatroska v1.7.1',
      '00:01:00.00',
    );
    expect(parseLengthFromStart(mkvmerge)).toBe(true);
    expect(parseLengthFromStart(matroska('encoder         : SomeMuxer 1.0', '00:01:00.00'))).toBe(
      false,
    );
    expect(parseLengthFromStart(READS)).toBe(false);
    // Only the file's own metadata counts, not a stream's nor a title that reads like it.
    const streamOnly = mkvmerge.replace(
      '    encoder         : libebml',
      '    title           : libebml',
    );
    expect(parseLengthFromStart(streamOnly)).toBe(false);
  });

  it('stops ffmpeg when it is no longer wanted', async () => {
    const stop = new AbortController();
    const waiting: RunProgram = (_program, _args, { signal }) =>
      new Promise((resolve) => {
        signal?.addEventListener('abort', () => resolve({ code: null, stdout: '', stderr: '' }));
      });
    const asked = clockWithFfmpeg(found(), FILE, waiting, stop.signal);
    stop.abort();
    expect((await asked).start).toBeNull();
  });
});

describe('the judgement of a file the application cannot read', () => {
  const judge = (facts: MediaFacts) =>
    judgeMedia(facts, {
      ffmpeg: { media: found().media, hardwareH264: false },
      bytes: 1000,
      local: true,
      prefs: { linkMode: 'never', sounds: 'each', quality: 'balanced' },
      pageUnsupported: { video: false, sounds: [] },
    });

  it('converts a file ffmpeg reads, even in a format the application reads as it is, and never calls it damaged', async () => {
    const warnings: string[] = [];
    const facts = await readableFacts(damagedMov(), FILE, found(), {
      run: run(READS),
      warn: (m) => warnings.push(m),
    });
    expect(facts).toMatchObject({
      kind: 'other',
      container: 'mov',
      problem: null,
      durationMs: 12_500,
    });
    const judged = judge(facts);
    expect(judged.outcome).toBe('convert');
    expect(judged.refusal).toBeNull();
    // Our own reader's failure goes to the log, with the file.
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(FILE);
    expect(warnings[0]).toContain('The video file is damaged.');
  });

  it('turns a sound-only file ffmpeg reads into a sound conversion', async () => {
    const audio = `Input #0, wav, from 'a.x':
  Duration: 00:00:03.00, bitrate: 1411 kb/s
  Stream #0:0: Audio: pcm_s24le, 96000 Hz, stereo, s32, 4608 kb/s
`;
    const facts = await readableFacts(unknownFacts(), 'a.x', found(), { run: run(audio) });
    expect(facts).toMatchObject({ kind: 'audio', sounds: [{ codec: 'other', direct: false }] });
    expect(judge(facts).outcome).toBe('convert');
  });

  it("says the file may be damaged, with ffmpeg's reason, when ffmpeg cannot read it either", async () => {
    const facts = await readableFacts(damagedMov(), FILE, found(), { run: run(BROKEN) });
    const judged = judge(facts);
    expect(judged.outcome).toBe('refused');
    expect(judged.refusal).toBe(
      'The file may be damaged or incomplete (ffmpeg says: Invalid data found when processing input).',
    );
  });

  it('keeps the wording of a file that is not media when ffmpeg finds nothing in it', async () => {
    const text = `${FILE}: Invalid data found when processing input\n`;
    const facts = await readableFacts(unknownFacts(), '/files/notes.dat', found(), {
      run: run(text),
    });
    const refusal = judge(facts).refusal;
    expect(refusal).toBe(NOT_MEDIA);
    expect(refusal).not.toMatch(/damaged/);
  });

  it('does not run ffmpeg for a file whose extension is not a media one, and keeps the wording', async () => {
    let runs = 0;
    const never: RunProgram = async () => {
      runs++;
      return { code: 1, stdout: '', stderr: READS };
    };
    for (const name of ['a.txt', 'a.PDF', 'a.zip', 'a.exe', 'a.osr', 'a.osz', 'a.osk', 'a.olz']) {
      const facts = await readableFacts(unknownFacts(), `/x/${name}`, found(), { run: never });
      expect(judge(facts).refusal).toBe(NOT_MEDIA);
    }
    expect(runs).toBe(0);
    // The list is short and holds no media format.
    expect(NOT_MEDIA_EXTENSIONS.has('.mp4')).toBe(false);
    expect(NOT_MEDIA_EXTENSIONS.size).toBeLessThan(50);
  });

  it('still asks ffmpeg about a recognised-looking file with an unknown extension', async () => {
    const facts = await readableFacts(unknownFacts(), '/x/clip.dat', found(), { run: run(READS) });
    expect(facts.kind).toBe('other');
  });

  it('keeps "damaged" for a recognised kind of media that ffmpeg cannot read either', async () => {
    const facts = await readableFacts(damagedMov(), FILE, found(), { run: run(BROKEN) });
    expect(judge(facts).refusal).toMatch(/damaged or incomplete/);
  });

  it('routes a still picture only ffmpeg reads to the picture conversion', async () => {
    const tiff = `Input #0, tiff_pipe, from 'a.tif':
  Duration: N/A, bitrate: N/A
  Stream #0:0: Video: tiff, rgb24, 640x480, 25 tbr, 25 tbn
`;
    const facts = await readableFacts(unknownFacts(), '/x/a.tif', found(), { run: run(tiff) });
    expect(facts).toMatchObject({
      kind: 'image',
      problem: null,
      image: { format: 'tiff', width: 640, height: 480, sequence: false },
    });
    const judged = judge(facts);
    expect(judged.outcome).toBe('convert');
    expect(judged.refusal).toBeNull();
  });

  it('refuses streams without a length that are not a picture as unsupported, never as damaged', async () => {
    const text = READS.replace('Duration: 00:00:12.50', 'Duration: N/A');
    const facts = await readableFacts(damagedMov(), FILE, found(), { run: run(text) });
    const refusal = judge(facts).refusal;
    expect(refusal).toBe('This kind of file is not supported (ffmpeg sees mov, hevc, aac).');
    expect(refusal).not.toMatch(/damaged/);
    expect(refusal).not.toContain(FILE);
  });

  it('says the file cannot be read here, not that it is damaged, when there is no ffmpeg', async () => {
    const facts = await readableFacts(damagedMov(), FILE, found(null));
    expect(
      judgeMedia(facts, {
        ffmpeg: null,
        bytes: 1,
        local: true,
        prefs: { linkMode: 'never', sounds: 'each', quality: 'balanced' },
        pageUnsupported: { video: false, sounds: [] },
      }).refusal,
    ).toBe(NO_FFMPEG_TO_READ);
    expect(NO_FFMPEG_TO_READ).not.toMatch(/damaged\./);
  });

  describe('of a format the application only recognises', () => {
    const recognised: MediaFacts = {
      ...unknownFacts(),
      kind: 'other',
      container: 'flv',
      problem: null,
    };
    const flv = (duration: string) => `Input #0, flv, from '/x/a.flv':
  Duration: ${duration}, start: 0.000000, bitrate: N/A
  Stream #0:0: Video: h264 (High), yuv420p, 1280x720, 30 fps, 30 tbr, 1k tbn
  Stream #0:1: Audio: aac (LC), 48000 Hz, stereo, fltp
`;

    it('has the sound tracks ffmpeg finds, read as that format, all picked', async () => {
      let seen: readonly string[] = [];
      const facts = await readableFacts(recognised, '/x/a.flv', found(), {
        run: async (_program, args) => {
          seen = args;
          return { code: 1, stdout: '', stderr: flv('00:01:00.00') };
        },
      });
      expect(seen.slice(seen.indexOf('-f'), seen.indexOf('-i'))).toEqual(['-f', 'flv']);
      expect(facts).toMatchObject({ kind: 'other', container: 'flv', durationMs: 60_000 });
      const judged = judge(facts);
      expect(judged).toMatchObject({ outcome: 'convert', defaults: { sounds: { tracks: [0] } } });
      expect(judged.sounds).toMatchObject([{ codec: 'aac', channels: 2, sampleRate: 48_000 }]);
    });

    it('is converted with its sound when the file does not say how long it is', async () => {
      const facts = await readableFacts(recognised, '/x/a.flv', found(), { run: run(flv('N/A')) });
      expect(judge(facts)).toMatchObject({
        outcome: 'convert',
        durationMs: null,
        defaults: { sounds: { tracks: [0], mix: false } },
      });
    });

    it('is refused with the reason when ffmpeg cannot read it', async () => {
      const facts = await readableFacts(recognised, FILE, found(), { run: run(BROKEN) });
      expect(judge(facts).refusal).toBe(
        'The file may be damaged or incomplete (ffmpeg says: Invalid data found when processing input).',
      );
    });

    it('asks for ffmpeg when there is none', async () => {
      const facts = await readableFacts(recognised, '/x/a.flv', found(null));
      expect(facts).toBe(recognised);
      expect(
        judgeMedia(facts, {
          ffmpeg: null,
          bytes: 1,
          local: true,
          prefs: { linkMode: 'never', sounds: 'each', quality: 'balanced' },
          pageUnsupported: { video: false, sounds: [] },
        }),
      ).toMatchObject({ outcome: 'blocked', blockedBy: 'noFfmpeg' });
    });
  });

  it('does not ask ffmpeg about a file the application read', async () => {
    const readable: MediaFacts = { ...damagedMov(), problem: null };
    const never: RunProgram = async () => {
      throw new Error('ffmpeg must not run');
    };
    expect(await readableFacts(readable, FILE, found(), { run: never })).toBe(readable);
  });

  it('builds sound facts from ffmpeg without a picture for a picture-less file', () => {
    expect(
      factsFromRead({
        format: 'x',
        durationMs: 5,
        hasVideo: false,
        picture: null,
        sounds: [{ codec: 'opus', channels: null, sampleRate: null }],
      }).sounds,
    ).toHaveLength(1);
  });
});

describe('formats that are converted', () => {
  const output = (format: string) =>
    `Input #0, ${format}, from '${FILE}':\n  Duration: 00:00:10.00, start: 0.000000\n  Stream #0:0: Video: h264, yuv420p, 1280x720, 30 fps\n`;

  it.each([
    'mov,mp4,m4a,3gp,3g2,mj2',
    'matroska,webm',
    'avi',
    'mpegts',
    'wav',
    'png_pipe',
    'apng',
    'truehd',
    'mlp',
  ])('reads a file ffmpeg takes for %s', (format) => {
    expect(parseProbe(output(format), FILE)).toMatchObject({ readable: true });
  });

  it.each(['concat', 'hls,applehttp', 'dash', 'sdp', 'lavfi', 'rtsp', 'ffmetadata', 'srt', 'x'])(
    'refuses a file ffmpeg takes for %s, which is not a media format',
    (format) => {
      expect(parseProbe(output(format), FILE)).toMatchObject({
        readable: false,
        reason: expect.stringMatching(/not a kind of media file/),
      });
    },
  );
});
