import { describe, expect, it } from 'vitest';
import { sampleReplayJob } from '../../../test-support/export-job.ts';
import { EMPTY_ONLINE, sampleOnline } from '../../../test-support/scene-data.ts';
import { sampleTwoPlayJob } from '../../../test-support/two-play-job.ts';
import { normalizeNaturalTuning } from '../src/auto/natural/tuning.ts';
import { PerPlay } from '../src/edit/plays.ts';
import type { ElementClip } from '../src/edit/edit-timeline.ts';
import { checkExportJob, jobPlays, messageOfPlay, parseExportJob } from '../src/index.ts';
import type { ExportJob } from '../src/index.ts';

type Fields = Record<string, unknown>;

/** What is wrong with the two-play job `change` has changed; null when it is valid. */
function problemOf(change: (job: ExportJob, second: Fields) => void): string | null {
  const job = sampleTwoPlayJob();
  change(job, job.others![0] as unknown as Fields);
  const parsed = parseExportJob(job);
  return 'error' in parsed ? parsed.error : null;
}

function boardOf(job: ExportJob, play: 1 | 2): ElementClip {
  const clips = job.timeline.video.flatMap((track) => track.clips);
  const clip = clips.find(
    (each): each is ElementClip =>
      each.kind === 'element' && each.type === 'leaderboard' && (each.play ?? 1) === play,
  );
  if (clip === undefined) throw new Error(`No leaderboard of play ${play}`);
  return clip;
}

describe('an export job of two plays', () => {
  it('is version 3, and is read as it is', () => {
    const job = sampleTwoPlayJob();
    expect(job.version).toBe(3);
    expect(parseExportJob(job)).toEqual({ job });
    expect(problemOf(() => {})).toBeNull();
  });

  it('is refused as version 2, and a job of one play as version 3', () => {
    expect(problemOf((job) => (job.version = 2))).toMatch(/^job must be an object with the fields/);
    expect(parseExportJob({ ...sampleReplayJob(), version: 3 })).toEqual({
      error: 'timeline.others must be present in a job of version 3',
    });
    const listed = { ...sampleReplayJob(), others: sampleTwoPlayJob().others };
    expect(parseExportJob(listed)).toHaveProperty('error');
  });

  it('is read with the online offset of its song, which a job of one play then has too', () => {
    const both = { ...sampleTwoPlayJob(), songOffsetMs: 24 };
    expect(parseExportJob(both)).toEqual({ job: both });
    const one = { ...sampleReplayJob(), version: 3 as const, songOffsetMs: -10 };
    expect(parseExportJob(one)).toEqual({ job: one });
    const unnamed = { ...both, timeline: one.timeline };
    expect(parseExportJob(unnamed)).toHaveProperty('error');
    const { others: _others, ...missing } = both;
    expect(parseExportJob(missing)).toHaveProperty('error');
  });

  it.each([0, 1001, -1001, 0.5, '24', null])('has no offset where it says %j', (songOffsetMs) => {
    const both = sampleTwoPlayJob();
    expect(parseExportJob({ ...both, songOffsetMs })).toEqual({ job: both });
    const one = sampleReplayJob();
    expect(parseExportJob({ ...one, version: 3, songOffsetMs })).toEqual({ job: one });
    expect(checkExportJob({ ...one, version: 3, songOffsetMs })).toMatch(/^songOffsetMs must be/);
  });

  it('has exactly the plays of its timeline', () => {
    expect(problemOf((job) => delete job.others)).toMatch(/^others must be/);
    expect(problemOf((job) => (job.others = []))).toMatch(/^others must be/);
    expect(problemOf((_, second) => (second.play = 1))).toMatch(/^others\[0\]\.play/);
    expect(problemOf((_, second) => (second.more = 1))).toMatch(/^others\[0\]/);
  });

  it('has another replay of the same difficulty as its second play', () => {
    for (const library of ['stable', 'imported']) {
      expect(
        problemOf((job, second) => {
          (job.source as { replayId: string }).replayId = `lazer:${'b'.repeat(32)}`;
          second.source = { ...job.source, replayId: `${library}:${'b'.repeat(32)}` };
        }),
      ).toBe('others[0].source.replayId must be another replay than the plays before it');
    }
    expect(
      problemOf((job, second) => {
        second.source = { ...job.source, replayId: `stable:${'c'.repeat(32)}` };
      }),
    ).toBe('others[0].source.replayId must be the replay the timeline names');
    expect(
      problemOf((_, second) => {
        (second.source as { beatmap: { md5: string } }).beatmap.md5 = 'c'.repeat(32);
      }),
    ).toBe('others[0].source.beatmap.md5 must be that of the first play');
  });

  it('compares two replays, not one with Auto', () => {
    const autoOf = ({ source }: ExportJob): ExportJob['source'] => ({
      kind: 'auto',
      beatmap: source.beatmap,
      mods: [],
      cursor: { style: 'natural', keys: 'hybrid', seed: 1, tuning: normalizeNaturalTuning({}) },
      playedAt: 1,
      utcOffset: null,
      skipIntro: true,
    });
    expect(problemOf((job, second) => (second.source = autoOf(job)))).toBe(
      'others[0].source.kind must be replay',
    );
    expect(problemOf((job) => (job.source = autoOf(job)))).toBe(
      'source.kind must be replay beside another play',
    );
  });

  it('keeps for each play the boards and the local rows of its own clips', () => {
    const online = sampleOnline();
    expect(problemOf((job) => (job.online = online))).toBeNull();
    expect(problemOf((_, second) => (second.online = online))).toBeNull();
    const boardless = { ...online, boards: [], avatars: [] };
    expect(problemOf((job) => (job.online = boardless))).toMatch(/^online\.boards/);
    expect(problemOf((_, second) => (second.online = boardless))).toMatch(
      /^others\[0\]\.online\.boards/,
    );
    const local = { rows: [] };
    expect(problemOf((_, second) => (second.local = local))).toMatch(/^others\[0\]\.local/);
    const listed = (play: 1 | 2) => (job: ExportJob) => {
      const clip = boardOf(job, play);
      clip.options = { ...clip.options, scoresFrom: 'local' };
    };
    expect(problemOf(listed(1))).toBe('local must be present when a clip lists local replays');
    expect(problemOf(listed(2))).toBe(
      'others[0].local must be present when a clip lists local replays',
    );
    expect(
      problemOf((job, second) => {
        listed(2)(job);
        second.local = local;
      }),
    ).toBeNull();
  });
});

describe('what is said of a play of a job', () => {
  it('names the play and its player only where the job has two', () => {
    const job = sampleTwoPlayJob();
    expect(messageOfPlay(sampleReplayJob(), 1, 'Lost.', 'Fake Player')).toBe('Lost.');
    expect(messageOfPlay(job, 2, 'Lost.')).toBe('Second play: Lost.');
    expect(messageOfPlay(job, 1, 'Lost.', 'Fake Player')).toBe('First play (Fake Player): Lost.');
    job.others![0]!.online = sampleOnline();
    expect(messageOfPlay(job, 2, 'Lost.')).toBe(
      `Second play (${sampleOnline().player!.username}): Lost.`,
    );
  });

  it('gives each play its own data, and an error for a play there is none of', () => {
    const job = sampleTwoPlayJob();
    expect(jobPlays(job).of(1).source).toBe(job.source);
    expect(jobPlays(job).of(2).source).toBe(job.others![0]!.source);
    expect(jobPlays(sampleReplayJob()).all()).toHaveLength(1);
    expect(() => jobPlays(sampleReplayJob()).of(2)).toThrow(RangeError);
    const doubled = new PerPlay(1, [[2, 5]]).map((value, play) => value * 10 + play);
    expect(doubled.all()).toEqual([11, 52]);
    expect(EMPTY_ONLINE.player).toBeNull();
  });
});
