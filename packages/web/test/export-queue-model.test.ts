import { describe, expect, it } from 'vitest';
import { isFinishedItem, progressShare } from '@ord/core';
import type {
  BeatmapSetInfo,
  ExportJob,
  ExportQueueItem,
  ExportUnfinishedItem,
  ReplayInfo,
} from '@ord/core';
import { cardClipsOf } from '@ord/core/edit';
import { fileNameValues } from '../src/export-ui/job-names.ts';
import { formatBytes } from '../src/text-format.ts';
import {
  fileNameParts,
  formatDuration,
  itemDetail,
  loudnessNote,
  progressText,
  runningItem,
  withProgress,
} from '../src/export-ui/queue-model.ts';
import { estimatedBytes, playEstimate, videoSummary } from '../src/export-ui/video-summary.ts';
import {
  SAMPLE_BEATMAP,
  sampleExportJob,
  sampleReplayJob,
} from '../../../test-support/export-job.ts';

const progress = {
  phase: 'video' as const,
  frame: 1234,
  frames: 5678,
  renderFps: 85.24,
  etaSeconds: 65,
};

/** An item as the queue sends it: the job only while it has not ended. */
function item(patch: Partial<ExportQueueItem>): ExportQueueItem {
  const { job, ...fields } = {
    id: 'a',
    job: sampleExportJob(),
    title: 'Auto – Song [Hard]',
    state: 'queued',
    progress: null,
    fileName: 'x.mp4',
    error: null,
    queuedAt: 0,
    startedAt: null,
    finishedAt: null,
    bytes: null,
    warnings: [],
    peakLimited: null,
    ...patch,
  } as ExportUnfinishedItem;
  return (isFinishedItem({ state: fields.state }) ? fields : { ...fields, job }) as ExportQueueItem;
}

describe('the queue panel’s words', () => {
  it('describe progress', () => {
    expect(progressText(progress)).toBe('Rendering 1,234 / 5,678 frames · 85.2 fps · 1:05 left');
    expect(progressText({ ...progress, phase: 'audio', renderFps: null, etaSeconds: null })).toBe(
      'Mixing the audio',
    );
    expect(progressShare(progress)).toBeCloseTo(1234 / 5678);
    expect(progressShare(null)).toBe(0);
    expect(progressShare({ ...progress, phase: 'finishing' })).toBe(1);
  });

  it('say that the export started again in software, until it draws frames', () => {
    const retry = { ...progress, softwareRetry: true as const };
    const waiting = 'Hardware encoder stopped responding — retrying with software encoding';
    expect(progressText({ ...retry, phase: 'preparing', frame: 0 })).toBe(waiting);
    expect(progressText({ ...retry, phase: 'audio', frame: 0, renderFps: null })).toBe(waiting);
    expect(progressText(retry)).toBe(
      'Rendering 1,234 / 5,678 frames · software encoding · 85.2 fps · 1:05 left',
    );
    expect(progressText({ ...retry, phase: 'finishing' })).toBe(
      'Finishing · software encoding · 85.2 fps · 1:05 left',
    );
    // Without the flag nothing changes.
    expect(progressText({ ...progress, phase: 'audio', frame: 0 })).toBe(
      'Mixing the audio · 85.2 fps · 1:05 left',
    );
  });

  it('says when the peak ceiling held the loudness short, only on a finished item', () => {
    const peakLimited = { reachedLufs: -16.14, targetLufs: -14 };
    expect(loudnessNote(item({ state: 'done', peakLimited }))).toBe(
      'Loudness reached -16.1 LUFS, not -14: limited by the -1 dBFS peak ceiling.',
    );
    expect(loudnessNote(item({ state: 'done' }))).toBeNull();
    expect(loudnessNote(item({ state: 'running', peakLimited }))).toBeNull();
  });

  it('say that the thumbnail and the text are there', () => {
    const done = { state: 'done' as const, bytes: 1024 * 1024, youtubeFiles: 'both' as const };
    expect(itemDetail(item(done))).toBe('Done · 1.0 MB · with thumbnail and text');
    expect(itemDetail(item({ ...done, bytes: null }))).toBe('Done · with thumbnail and text');
    expect(itemDetail(item({ ...done, youtubeFiles: 'text' }))).toBe('Done · 1.0 MB · with text');
    expect(itemDetail(item({ state: 'queued', youtubeFiles: 'both' }))).toBe('Waiting');
  });

  it.each([
    ['Ann - Song [Hard] 100.00%.mp4', 'Ann - Song [Hard] ', '100.00%.mp4'],
    ['Ann - Song [Hard] (2).mp4', 'Ann - Song ', '[Hard] (2).mp4'],
    ['Song.mp4', '', 'Song.mp4'],
    [`${'W'.repeat(30)}.mp4`, 'W'.repeat(18), `${'W'.repeat(12)}.mp4`],
    [`x ${'😀'.repeat(13)}.mp4`, 'x 😀', `${'😀'.repeat(12)}.mp4`],
  ])('keep the end of the file name %s whole', (name, start, end) => {
    expect(fileNameParts(name)).toEqual([start, end]);
  });

  it('describe each state', () => {
    expect(itemDetail(item({ state: 'queued' }))).toBe('Waiting');
    expect(itemDetail(item({ state: 'running' }))).toBe('Starting…');
    expect(itemDetail(item({ state: 'running', progress }))).toMatch(/^Rendering/);
    expect(itemDetail(item({ state: 'failed', error: 'Disk full.' }))).toBe('Disk full.');
    expect(itemDetail(item({ state: 'done', bytes: 5 * 1024 * 1024 }))).toBe('Done · 5.0 MB');
    expect(itemDetail(item({ state: 'cancelled' }))).toBe('Cancelled');
  });

  it('format durations and sizes', () => {
    expect(formatDuration(65)).toBe('1:05');
    expect(formatDuration(3723)).toBe('1:02:03');
    expect(formatBytes(512)).toBe('512 bytes');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(300 * 1024 ** 3)).toBe('300 GB');
  });

  it('pick the size unit on the rounded value', () => {
    expect(formatBytes(1023.4)).toBe('1023 bytes');
    expect(formatBytes(1023.5)).toBe('1.0 KB');
    expect(formatBytes(1048524)).toBe('1.0 MB');
    expect(formatBytes(1023.95 * 1024 ** 2)).toBe('1.0 GB');
    expect(formatBytes(1023.4 * 1024)).toBe('1023 KB');
    expect(formatBytes(1024 ** 4 * 2000)).toBe('2000 TB');
  });

  it('apply progress to the listed item only', () => {
    const state = {
      paused: false,
      items: [item({ id: 'a', state: 'running' }), item({ id: 'b' })],
    };
    const next = withProgress(state, 'a', progress);
    expect(next.items[0]!.progress).toEqual(progress);
    expect(next.items[1]).toBe(state.items[1]);
    expect(withProgress(state, 'gone', progress)).toBe(state);
    expect(runningItem(next)?.id).toBe('a');
    expect(runningItem({ paused: false, items: [item({})] })).toBeNull();
  });
});

describe('fileNameValues', () => {
  const sets = [
    {
      id: SAMPLE_BEATMAP.setId,
      difficulties: [{ md5: SAMPLE_BEATMAP.md5, artist: 'Artist', title: 'Song', version: 'Hard' }],
    } as BeatmapSetInfo,
  ];
  const replay = {
    id: 'stable:abc123',
    playerName: 'somebody',
    mods: [{ acronym: 'HD' }, { acronym: 'CL' }],
    counts: { n300: 3, n100: 1, n50: 0, miss: 0, geki: 0, katu: 0 },
    timestamp: new Date(2026, 0, 2, 12).getTime(),
    pp: 123.6,
  } as ReplayInfo;

  it('write the date in the zone of the job', () => {
    const late = Date.UTC(2026, 0, 2, 23, 30);
    const at = (utcOffset: number | null, job = sampleReplayJob()) => {
      const zoned = { ...job, source: { ...job.source, utcOffset } } as typeof job;
      return fileNameValues(zoned, sets, [{ ...replay, timestamp: late }], late)?.date;
    };
    expect(at(0)).toBe('2026-01-02');
    expect(at(540)).toBe('2026-01-03');
    expect(at(-300)).toBe('2026-01-02');
    // Auto is dated now, in the job's zone as well.
    const auto = sampleExportJob();
    expect(at(540, auto)).toBe('2026-01-03');
    expect(at(0, auto)).toBe('2026-01-02');
  });

  it('name a replay from its header and Auto from its mods', () => {
    expect(fileNameValues(sampleReplayJob(), sets, [replay], 0)).toEqual({
      player: 'somebody',
      artist: 'Artist',
      title: 'Song',
      diff: 'Hard',
      mods: 'HD',
      acc: '83.33',
      pp: '124',
      date: '2026-01-02',
      range: '',
    });
    expect(
      fileNameValues(sampleExportJob(), sets, [], new Date(2026, 9, 22, 12).getTime()),
    ).toEqual({
      player: 'Auto',
      artist: 'Artist',
      title: 'Song',
      diff: 'Hard',
      mods: 'DT(1.2x)',
      acc: '100.00',
      pp: '',
      date: '2026-10-22',
      range: '',
    });
  });

  it('are unknown when the play is not listed', () => {
    expect(fileNameValues(sampleReplayJob(), sets, [], 0)).toBeNull();
    expect(fileNameValues(sampleExportJob(), [], [], 0)).toBeNull();
  });
});

describe('videoSummary', () => {
  const PLAY = { lengthMs: 60_000, clockRate: 1 };

  /** A job at 1080p60, High, with the built-in encoder, of a video one minute long. */
  const longJob = (): ExportJob => {
    const job = sampleExportJob();
    const last = cardClipsOf(job.timeline).at(-1)!;
    last.duration = 60_000 - last.start;
    job.output.range = { start: 0, end: 60_000 };
    return job;
  };

  it('gives the length of the time line, or of the range the job exports', () => {
    const job = sampleExportJob();
    const play = { lengthMs: 60_000, clockRate: 1.2 };
    const whole = videoSummary(job, play);
    expect(whole).toMatch(/^About \d+:\d\d · [\d,]+ frames · about [\d.]+ MB$/);
    job.output.range = { start: 0, end: 10_000 };
    expect(videoSummary(job, play)).toBe('About 0:10 · 600 frames · about 34 MB');
  });

  it('says about how large the file will be, written as a finished export writes it', () => {
    const job = longJob();
    expect(estimatedBytes(job)).toBe(211_440_000);
    expect(videoSummary(job, PLAY)).toBe(
      `About 1:00 · 3,600 frames · about ${formatBytes(211_440_000)}`,
    );
    job.video.motionBlur = { ...job.video.motionBlur, enabled: true, frames: 8 };
    expect(videoSummary(job, PLAY)).toMatch(/ frames · about 202 MB · rendering takes about ×8$/);
  });

  it.each([
    ['Quality', { quality: 'balanced' }, 121_440_000],
    ['Size', { width: 1280, height: 720 }, 94_440_000],
    ['Frame rate', { fps: 30 }, 149_940_000],
  ] as const)('follows the %s', (_setting, change, bytes) => {
    const job = longJob();
    Object.assign(job.video, change);
    expect(estimatedBytes(job)).toBe(bytes);
  });

  it('follows the range, and the audio bitrate chosen for ffmpeg', () => {
    const job = longJob();
    job.output.range = { start: 0, end: 30_000 };
    expect(estimatedBytes(job)).toBe(105_720_000);
    job.output.range = { start: 0, end: 60_000 };
    job.video.encoder = { kind: 'ffmpeg', encoder: 'libx264', audioBitrate: 320_000 };
    expect(estimatedBytes(job)).toBe(212_400_000);
  });

  it('says nothing until the play is known', () => {
    expect(videoSummary(sampleExportJob(), null)).toBe('');
  });

  it('estimates a replay listed under another of its sources', () => {
    const sets = [
      {
        id: 'imported:set',
        alsoIn: [SAMPLE_BEATMAP.setId],
        difficulties: [{ md5: SAMPLE_BEATMAP.md5, lengthMs: 90_000 }],
      } as BeatmapSetInfo,
    ];
    // The job names the replay by its stable id; the list shows it under its lazer id.
    const replay = {
      id: 'lazer:merged',
      alsoIn: ['stable:abc123'],
      mods: [{ acronym: 'DT' }],
    } as ReplayInfo;
    expect(playEstimate(sampleReplayJob(), sets, [replay])).toEqual({
      lengthMs: 90_000,
      clockRate: 1.5,
    });
    expect(playEstimate(sampleReplayJob(), sets, [{ ...replay, alsoIn: [] }])).toBeNull();
  });
});
