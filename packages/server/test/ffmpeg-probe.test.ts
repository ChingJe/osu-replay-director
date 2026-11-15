import { describe, expect, it } from 'vitest';
import type { FfmpegInfo } from '@ord/core';
import { NO_FFMPEG_MEDIA } from '@ord/core';
import { factsFromRead, parseProbe, probeWithFfmpeg } from '../src/ffmpeg/probe.ts';
import type { RunProgram } from '../src/ffmpeg/detect.ts';
import { NO_FFMPEG_TO_READ, readableFacts } from '../src/media/readable-facts.ts';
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

  it('gives its own reason, without the path, for a file it cannot read', () => {
    expect(parseProbe(BROKEN, FILE)).toEqual({
      readable: false,
      reason: 'Invalid data found when processing input',
      started: true,
    });
  });

  it('does not take a file with streams but no length for readable', () => {
    const text = READS.replace('Duration: 00:00:12.50', 'Duration: N/A');
    expect(parseProbe(text, FILE).readable).toBe(false);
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
    expect(seen).toEqual(['/usr/bin/ffmpeg', '-hide_banner', '-nostdin', '-i', FILE]);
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

describe('the judgement of a file the application cannot read', () => {
  const judge = (facts: MediaFacts) =>
    judgeMedia(facts, {
      ffmpeg: { media: found().media, hardwareH264: false },
      bytes: 1000,
      local: true,
      prefs: { linkAboveBytes: 0, sounds: 'each', quality: 'balanced' },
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

  it('says the file cannot be read here, not that it is damaged, when there is no ffmpeg', async () => {
    const facts = await readableFacts(damagedMov(), FILE, found(null));
    expect(
      judgeMedia(facts, {
        ffmpeg: null,
        bytes: 1,
        local: true,
        prefs: { linkAboveBytes: 0, sounds: 'each', quality: 'balanced' },
        pageUnsupported: { video: false, sounds: [] },
      }).refusal,
    ).toBe(NO_FFMPEG_TO_READ);
    expect(NO_FFMPEG_TO_READ).not.toMatch(/damaged\./);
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
        sounds: [{ codec: 'opus', channels: null, sampleRate: null }],
      }).sounds,
    ).toHaveLength(1);
  });
});
