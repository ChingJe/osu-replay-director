import { describe, expect, it } from 'vitest';
import {
  findListed,
  formatFileName,
  frameCount,
  frameTime,
  frameTimestampUs,
  gameplayTime,
  jobDifficulty,
  jobReplay,
  resolvedLook,
  subframeTimes,
  videoBitrate,
} from '../src/index.ts';
import { checkExportJobV1 } from '../src/export/validate-v1.ts';
import type { BeatmapSetInfo, ExportJobV1, FileNameValues, ReplayInfo } from '../src/index.ts';
import {
  SAMPLE_BEATMAP,
  sampleExportJob,
  sampleExportJobV1,
  sampleReplayJob,
  sampleReplayJobV1,
} from '../../../test-support/export-job.ts';

/** `sampleExportJobV1()` changed by `edit`. */
function edited(edit: (job: ExportJobV1 & Record<string, unknown>) => void): unknown {
  const job = sampleExportJobV1() as ExportJobV1 & Record<string, unknown>;
  edit(job);
  return job;
}

describe('checkExportJobV1', () => {
  it('accepts complete jobs', () => {
    expect(checkExportJobV1(sampleExportJobV1())).toBeNull();
    expect(checkExportJobV1(sampleReplayJobV1())).toBeNull();
    expect(
      checkExportJobV1(
        edited((job) => {
          job.output.folder = '/home/someone/Videos';
        }),
      ),
    ).toBeNull();
  });

  it('accepts a job made before the automatic cursor size, which then has it off', () => {
    const job = edited((job) => Reflect.deleteProperty(job.look, 'automaticCursorSize'));
    expect(checkExportJobV1(job)).toBeNull();
    expect((job as ExportJobV1).look.automaticCursorSize).toBeUndefined();
  });

  it('accepts a job made before the intro skip', () => {
    const job = edited((job) => Reflect.deleteProperty(job.look, 'skipIntro'));
    expect(checkExportJobV1(job)).toBeNull();
  });

  it('accepts the beatmap overrides, and a job made before them', () => {
    expect(
      checkExportJobV1(
        edited((job) =>
          Object.assign(job.look, { ignoreBeatmapHitsounds: true, ignoreBeatmapColours: false }),
        ),
      ),
    ).toBeNull();
    const job = edited((job) => {
      Reflect.deleteProperty(job.look, 'ignoreBeatmapHitsounds');
      Reflect.deleteProperty(job.look, 'ignoreBeatmapColours');
    });
    expect(checkExportJobV1(job)).toBeNull();
  });

  it('names the first field that is wrong', () => {
    const cases: [string, unknown][] = [
      ['job must be an object', null],
      ['job.version must be 1', edited((job) => Object.assign(job, { version: 2 }))],
      ['job must be an object with the fields', edited((job) => Object.assign(job, { extra: 1 }))],
      ['job.output must be present', edited((job) => Reflect.deleteProperty(job, 'output'))],
      [
        'source.kind must be replay or auto',
        edited((job) => Object.assign(job.source, { kind: 'file' })),
      ],
      [
        'source.beatmap.md5 must be an MD5',
        edited((job) => Object.assign(job.source.beatmap, { md5: 'ABC' })),
      ],
      [
        'source.beatmap.setId must be a library id',
        edited((job) => Object.assign(job.source.beatmap, { setId: 'nowhere:x' })),
      ],
      [
        'source.cursor.seed must be a whole number',
        edited((job) => Object.assign((job.source as { cursor: object }).cursor, { seed: 1.5 })),
      ],
      [
        'look.cursorSize must be a number from 0.5 to 2',
        edited((job) => (job.look.cursorSize = 3)),
      ],
      [
        'look.automaticCursorSize must be true or false',
        edited((job) => Object.assign(job.look, { automaticCursorSize: 'yes' })),
      ],
      [
        'look.skipIntro must be true or false',
        edited((job) => Object.assign(job.look, { skipIntro: null })),
      ],
      [
        'look.ignoreBeatmapHitsounds must be true or false',
        edited((job) => Object.assign(job.look, { ignoreBeatmapHitsounds: 1 })),
      ],
      [
        'look.ignoreBeatmapColours must be true or false',
        edited((job) => Object.assign(job.look, { ignoreBeatmapColours: 'no' })),
      ],
      [
        'look.scenes.accent must be a colour',
        edited((job) => (job.look.scenes.accent = '#ABCDEF')),
      ],
      [
        'look.elements must be keyed by element ids',
        edited((job) => (job.look.elements = { 'a b': { visible: true } })),
      ],
      [
        'program.segments[1] must be after the segment before it',
        edited((job) => {
          job.program.segments = [
            { ...sampleReplayJobV1().program.segments[0]!, start: 0, end: 5000 },
            { ...sampleReplayJobV1().program.segments[0]!, start: 4000, end: 9000 },
          ];
        }),
      ],
      [
        'program.segments[0] must be at least 500 ms long',
        edited((job) => {
          job.program.segments = [
            { ...sampleReplayJobV1().program.segments[0]!, start: 0, end: 400 },
          ];
        }),
      ],
      [
        'program.intro.playerCard.durationMs must be a number from 2000 to 10000',
        edited((job) => (job.program.intro.playerCard.durationMs = 1000)),
      ],
      [
        'video.fps must be one of 30, 60, 120, 240',
        edited((job) => Object.assign(job.video, { fps: 50 })),
      ],
      ['video.width must be with height one of', edited((job) => (job.video.height = 1000))],
      [
        'video.motionBlur.frames must be a whole number',
        edited((job) => (job.video.motionBlur.frames = 2.5)),
      ],
      [
        'video.encoder.encoder must be one of',
        edited(
          (job) =>
            (job.video.encoder = {
              kind: 'ffmpeg',
              encoder: 'libx265',
              audioBitrate: 256_000,
            } as never),
        ),
      ],
      [
        'audio.targetLufs must be a number from -24 to -9',
        edited((job) => (job.audio.targetLufs = -30)),
      ],
      [
        'output.fileNameTemplate must be a text of 1 to 200 characters',
        edited((job) => (job.output.fileNameTemplate = '')),
      ],
    ];
    for (const [message, job] of cases) {
      expect(checkExportJobV1(job), message).toContain(message);
    }
  });
});

describe('frame clock', () => {
  it('puts frame n at n / fps exactly, with integer microsecond timestamps', () => {
    expect(frameTime(0, 60)).toBe(0);
    expect(frameTime(3, 60)).toBe(50);
    expect(frameTime(120, 60)).toBe(2000);
    expect(frameTimestampUs(1, 60)).toBe(16_667);
    expect(frameTimestampUs(60_000, 60)).toBe(1_000_000_000);
  });

  it('counts the frames that start before the end', () => {
    expect(frameCount(0, 60)).toBe(0);
    expect(frameCount(1000, 60)).toBe(60);
    expect(frameCount(1001, 60)).toBe(61);
    expect(frameCount(50, 60)).toBe(3);
  });

  it('spreads motion blur subframes over the shutter, centred on the frame', () => {
    const off = { enabled: false, frames: 8, shutter: 1 };
    expect(subframeTimes(6, 60, off)).toEqual([100]);
    const times = subframeTimes(6, 60, { enabled: true, frames: 4, shutter: 1 });
    expect(times).toHaveLength(4);
    const step = 1000 / 60 / 4;
    times.forEach((time, k) => {
      expect(time).toBeCloseTo(100 + (k - 1.5) * step, 9);
    });
    const half = subframeTimes(6, 60, { enabled: true, frames: 2, shutter: 0.5 });
    expect(half[1]! - half[0]!).toBeCloseTo(1000 / 60 / 4, 9);
    expect((half[0]! + half[1]!) / 2).toBeCloseTo(100, 9);
  });

  it('maps video time to beatmap time at the clock rate', () => {
    expect(gameplayTime(30_000, 5000, 5000, 1.5)).toBe(30_000);
    expect(gameplayTime(30_000, 5000, 7000, 1.5)).toBe(33_000);
    expect(gameplayTime(30_000, 5000, 7000, 0.75)).toBe(31_500);
  });
});

describe('videoBitrate', () => {
  it('gives the preset at 1080p60 and scales with pixels and the frame rate', () => {
    expect(videoBitrate('high', 1920, 1080, 60)).toBe(28_000_000);
    expect(videoBitrate('draft', 1920, 1080, 60)).toBe(8_000_000);
    expect(videoBitrate('high', 3840, 2160, 60)).toBe(112_000_000);
    expect(videoBitrate('high', 1920, 1080, 240)).toBe(56_000_000);
    expect(videoBitrate('balanced', 1280, 720, 30)).toBe(5_000_000);
  });
});

describe('formatFileName', () => {
  const values: FileNameValues = {
    player: 'Sample Player',
    artist: 'Lumen Drift',
    title: 'Velvet Horizon',
    diff: 'Crimson Insane',
    mods: 'HDDT',
    acc: '98.71',
    pp: '584',
    date: '2026-10-12',
  };

  it('fills in the tokens', () => {
    expect(formatFileName('{player} - {artist} - {title} [{diff}] {mods} {acc}%', values)).toEqual({
      name: 'Sample Player - Lumen Drift - Velvet Horizon [Crimson Insane] HDDT 98.71%',
      unknownTokens: [],
      removedCharacters: false,
    });
  });

  it('reports unknown tokens and keeps them', () => {
    expect(formatFileName('{title} {Player} {}', values)).toEqual({
      name: 'Velvet Horizon {Player} {}',
      unknownTokens: ['{Player}', '{}'],
      removedCharacters: false,
    });
  });

  it('makes a valid file name on every system', () => {
    const result = formatFileName('  {title}: a/b\\c?*<>|"\u0001  x. ', values);
    expect(result).toEqual({
      name: 'Velvet Horizon abc x',
      unknownTokens: [],
      removedCharacters: true,
    });
    expect(formatFileName('nul', values).name).toBe('_nul');
    expect(formatFileName('COM1.txt', values).name).toBe('_COM1.txt');
    expect(formatFileName('COM0', values).name).toBe('_COM0');
    expect(formatFileName('lpt¹.mp4', values).name).toBe('_lpt¹.mp4');
    expect(formatFileName('CONIN$', values).name).toBe('_CONIN$');
    expect(formatFileName('conout$.log', values).name).toBe('_conout$.log');
    expect(formatFileName('CON .txt', values).name).toBe('_CON .txt');
    expect(formatFileName('CONSOLE', values).name).toBe('CONSOLE');
    expect(formatFileName('...', values).name).toBe('video');
    expect(formatFileName('{pp}', { ...values, pp: '' }).name).toBe('video');
  });

  it('removes lone surrogates and C1 control characters', () => {
    expect(formatFileName('a\ud800b\u0085c 😀', values)).toEqual({
      name: 'abc 😀',
      unknownTokens: [],
      removedCharacters: true,
    });
  });

  it('cuts long names without splitting a character', () => {
    const long = formatFileName('😀'.repeat(300), values).name;
    expect(Array.from(long)).toHaveLength(180);
    expect(long.endsWith('😀')).toBe(true);
  });
});

describe('job library entries', () => {
  const difficulty = { md5: SAMPLE_BEATMAP.md5 } as BeatmapSetInfo['difficulties'][number];
  const set = {
    id: 'lazer:9',
    alsoIn: [SAMPLE_BEATMAP.setId],
    difficulties: [difficulty],
  } as BeatmapSetInfo;
  const replay = { id: 'imported:r', alsoIn: ['stable:abc123'] } as ReplayInfo;

  it('find an item under its listed id or another of its sources', () => {
    const items = [{ id: 'a' }, { id: 'b', alsoIn: ['c'] }];
    expect(findListed(items, 'b')).toBe(items[1]);
    expect(findListed(items, 'c')).toBe(items[1]);
    expect(findListed(items, 'd')).toBeUndefined();
  });

  it("find the job's difficulty and replay through the sources they are also in", () => {
    const sets = [set];
    expect(jobDifficulty(sampleReplayJob(), sets)).toBe(difficulty);
    expect(jobDifficulty(sampleReplayJob(), [{ ...set, alsoIn: [] }])).toBe(undefined);
    expect(jobReplay(sampleReplayJob(), [replay])).toBe(replay);
    expect(jobReplay(sampleExportJob(), [replay])).toBeUndefined();
  });
});

describe('resolvedLook', () => {
  it('gives the switches older jobs leave out their defaults, and keeps those given', () => {
    const look = sampleExportJobV1().look;
    const {
      automaticCursorSize: _a,
      skipIntro: _s,
      ignoreBeatmapHitsounds: _h,
      ignoreBeatmapColours: _c,
      ...older
    } = look;
    expect(resolvedLook(older)).toEqual({
      ...older,
      automaticCursorSize: false,
      skipIntro: true,
      ignoreBeatmapHitsounds: false,
      ignoreBeatmapColours: false,
    });
    const given = {
      ...older,
      automaticCursorSize: true,
      skipIntro: false,
      ignoreBeatmapHitsounds: true,
      ignoreBeatmapColours: true,
    };
    expect(resolvedLook(given)).toEqual(given);
  });
});
