import { describe, expect, it } from 'vitest';
import type { ExportBoard, ExportOnline } from '@ord/core';
import { jobLine, jobSummary, onlineSummary } from '../src/export/job-log.ts';
import { sampleExportJob } from '../../../test-support/export-job.ts';

const EMPTY_ONLINE: ExportOnline = {
  beatmap: null,
  boards: [],
  player: null,
  topPlays: null,
  avatars: [],
  pictures: [],
};

function board(count: number, incomplete: boolean): ExportBoard {
  return {
    filter: '{}',
    order: null,
    scores: Array.from({ length: count }, () => ({}) as never),
    incomplete,
    limits: [],
  };
}

describe('jobLine', () => {
  it('names the job by the first 8 characters of its id', () => {
    expect(jobLine('0123456789abcdef', 'started')).toBe('Export 01234567: started');
    expect(jobLine('abc', 'started')).toBe('Export abc: started');
  });

  it('keeps the file name of a path in the message, not the folders', () => {
    expect(
      jobLine(
        'abc',
        String.raw`failed: ENOENT: no such file or directory, open 'D:\Data\My Files\Skins\skin.ini'`,
      ),
    ).toBe("Export abc: failed: ENOENT: no such file or directory, open 'skin.ini'");
    expect(jobLine('abc', 'error: Error: cannot read /srv/data/Maps/x/map.osu')).toBe(
      'Export abc: error: Error: cannot read map.osu',
    );
  });
});

describe('jobSummary', () => {
  it('tells the size, rate, quality, blur, encoder and range', () => {
    const job = sampleExportJob();
    expect(jobSummary(job)).toBe(
      '1920x1080, 60 fps, quality high, no motion blur, built-in H.264, hardware auto, whole video',
    );
    const other = {
      ...job,
      video: {
        ...job.video,
        motionBlur: { enabled: true, frames: 8, shutter: 1 },
        encoder: { kind: 'ffmpeg', encoder: 'h264_amf', audioBitrate: 256_000 },
      },
      output: { ...job.output, range: { start: 1000, end: 61_000.4 } },
    } as typeof job;
    expect(jobSummary(other)).toBe(
      '1920x1080, 60 fps, quality high, motion blur 8 frames, ffmpeg h264_amf, range 1000–61000 ms',
    );
    const av1 = {
      ...job,
      video: { ...job.video, encoder: { kind: 'webcodecs', codec: 'av1', hardware: 'software' } },
    };
    expect(jobSummary(av1 as typeof job)).toContain('built-in AV1, hardware software');
  });
});

describe('onlineSummary', () => {
  it('says none when the job carries nothing of the website', () => {
    expect(onlineSummary(EMPTY_ONLINE)).toBe('none');
  });

  it('counts what it carries and says when some requests failed', () => {
    const score = {} as never;
    const user = {} as never;
    const beatmap = {} as never;
    expect(
      onlineSummary({
        ...EMPTY_ONLINE,
        beatmap,
        player: user,
        boards: [board(2, true)],
        topPlays: [score],
        avatars: [{} as never, {} as never, {} as never],
        pictures: [{} as never],
      }),
    ).toBe(
      'beatmap, 1 leaderboard (2 scores) (some requests failed), player, best scores 1, 3 avatars, 1 pictures',
    );
  });

  it('summarises one board, none with scores, and several boards', () => {
    expect(onlineSummary({ ...EMPTY_ONLINE, boards: [board(0, false)] })).toBe(
      '1 leaderboard (0 scores)',
    );
    expect(onlineSummary({ ...EMPTY_ONLINE, boards: [board(50, false), board(100, false)] })).toBe(
      '2 leaderboards (50, 100 scores)',
    );
    expect(onlineSummary({ ...EMPTY_ONLINE, boards: [board(50, false), board(100, true)] })).toBe(
      '2 leaderboards (50, 100 scores) (some requests failed)',
    );
    expect(onlineSummary({ ...EMPTY_ONLINE, boards: [{ ...board(0, false), scores: null }] })).toBe(
      '1 leaderboard (0 scores)',
    );
  });
});
