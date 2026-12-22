import { describe, expect, it } from 'vitest';
import {
  findListed,
  formatFileName,
  frameCount,
  frameTime,
  frameTimestampUs,
  jobDifficulty,
  jobReplay,
  rangeToken,
  subframeTimes,
  videoBitrate,
} from '../src/index.ts';
import type { BeatmapSetInfo, FileNameValues, ReplayInfo } from '../src/index.ts';
import {
  SAMPLE_BEATMAP,
  sampleExportJob,
  sampleReplayJob,
} from '../../../test-support/export-job.ts';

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
    range: '',
  };

  it('writes the range of a part of the video, nothing for the whole video', () => {
    expect(rangeToken(null)).toBe('');
    expect(rangeToken({ start: 12_000, end: 45_000 })).toBe('0m12s-0m45s');
    expect(rangeToken({ start: 61_400, end: 125_600 })).toBe('1m01s-2m06s');
    const range = rangeToken({ start: 12_000, end: 45_000 });
    expect(formatFileName('{title} {range}', { ...values, range }).name).toBe(
      'Velvet Horizon 0m12s-0m45s',
    );
    expect(formatFileName('{title} {range}', values).name).toBe('Velvet Horizon');
  });

  it('leaves no separator standing where a token has no value', () => {
    const none = { ...values, range: '', pp: '' };
    expect(formatFileName('{player} - {title} - {range}', none).name).toBe(
      'Sample Player - Velvet Horizon',
    );
    expect(formatFileName('{range} - {title}', none).name).toBe('Velvet Horizon');
    expect(formatFileName('{title} - {pp} - {mods}', none).name).toBe('Velvet Horizon - HDDT');
    expect(formatFileName('{title}_{range}_', none).name).toBe('Velvet Horizon_');
    expect(formatFileName('{title}_{range}', none).name).toBe('Velvet Horizon');
    expect(formatFileName('{title} – {pp} – {range}', none).name).toBe('Velvet Horizon');
    expect(formatFileName('{title}-{mods}', none).name).toBe('Velvet Horizon-HDDT');
    expect(formatFileName('{pp}{range}', none).name).toBe('video');
  });

  it('keeps the dashes and underscores that are really in the name', () => {
    const none = { ...values, range: '' };
    // A title that starts and ends with a dash, a doubled separator the template wrote, a prefix.
    expect(formatFileName('{title}', { ...values, title: '-Dream-' }).name).toBe('-Dream-');
    expect(formatFileName('Song - - Remix', values).name).toBe('Song - - Remix');
    expect(formatFileName('_{title}', values).name).toBe('_Velvet Horizon');
    expect(formatFileName('{title}_', values).name).toBe('Velvet Horizon_');
    // And next to a token without a value they stay when they are the value's own.
    expect(formatFileName('{title} {range}', { ...none, title: 'A -' }).name).toBe('A -');
    expect(formatFileName('{title} - {range}', { ...none, title: '-Dream-' }).name).toBe('-Dream-');
  });

  it('fills in the tokens', () => {
    expect(formatFileName('{player} - {artist} - {title} [{diff}] {mods} {acc}%', values)).toEqual({
      name: 'Sample Player - Lumen Drift - Velvet Horizon [Crimson Insane] HDDT 98.71%',
      unknownTokens: [],
      removedCharacters: false,
      shortened: false,
    });
  });

  it('reports unknown tokens and keeps them', () => {
    expect(formatFileName('{title} {Player} {}', values)).toEqual({
      name: 'Velvet Horizon {Player} {}',
      unknownTokens: ['{Player}', '{}'],
      removedCharacters: false,
      shortened: false,
    });
  });

  it('makes a valid file name on every system', () => {
    const result = formatFileName('  {title}: a/b\\c?*<>|"\u0001  x. ', values);
    expect(result).toEqual({
      name: 'Velvet Horizon abc x',
      unknownTokens: [],
      removedCharacters: true,
      shortened: false,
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
      shortened: false,
    });
  });

  it('cuts long names without splitting a character', () => {
    const long = formatFileName(`${'a'.repeat(179)}😀😀`, values).name;
    expect(Array.from(long)).toHaveLength(180);
    expect(long.endsWith('a😀')).toBe(true);
  });

  it('cuts a long name of other letters to what Linux allows a file, with room for the rest', () => {
    for (const letter of ['é', '曲', '😀']) {
      const { name } = formatFileName(letter.repeat(300), values);
      expect(name).toBe(letter.repeat(Array.from(name).length));
      expect(Buffer.byteLength(`${name} (10000).mp4.part`)).toBeLessThanOrEqual(255);
      expect(Buffer.byteLength(`${name}${letter} (10000).mp4.part`)).toBeGreaterThan(255);
    }
    // A space the cut leaves at the end is trimmed, as at the other limit.
    expect(formatFileName(`${'曲'.repeat(78)}abc 曲曲`, values).name).toBe(`${'曲'.repeat(78)}abc`);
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
