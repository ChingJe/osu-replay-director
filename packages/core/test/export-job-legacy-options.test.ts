/**
 * Export jobs written before the leaderboards of the four sets followed the play (by v0.1.0) are
 * read as they were made: they carry every option of their styles but the three the styles gained,
 * and they draw the first rows of the list, as when they were queued.
 */
import { describe, expect, it } from 'vitest';
import { sampleExportJob, sampleJobWithEarlierBoard } from '../../../test-support/export-job.ts';
import { BUILTIN_STYLES, checkExportJob, parseExportJob } from '../src/index.ts';
import { applyLayoutPresetTracks } from '../src/edit/preset-tracks-apply.ts';
import { layoutPresetTracksOf } from '../src/edit/preset-tracks-save.ts';
import { timelineStructure } from '../src/edit/preset-tracks.ts';
import type { LayoutPresetElementClip, LayoutPresetTracks } from '../src/edit/preset-tracks.ts';
import { resolveClipLooks } from '../src/edit/resolve-clip-looks.ts';
import { DEFAULT_PRESET_TRACKS } from '../src/layout-presets/builtin-layout-presets.ts';
import { tracksChange } from '../src/layout-presets/tracks-changes.ts';
import { projectOf } from './project-fixtures.ts';
import type { ExportJob } from '../src/index.ts';
import { LEGACY_OPTIONS, completeLegacyOptions } from '../src/export/legacy-options.ts';

const SETS = ['arc', 'block', 'hairline', 'arcade'].map((set) => `builtin:leaderboard.${set}`);

function boardOptions(job: ExportJob): Record<string, unknown> {
  for (const track of job.timeline.video) {
    for (const clip of track.clips) {
      if (clip.kind === 'element' && clip.type === 'leaderboard') return clip.options;
    }
  }
  throw new Error('no leaderboard clip');
}

describe('a job written by v0.1.0', () => {
  it.each(SETS)('is refused as it is, without the options the %s leaderboard gained', (styleId) => {
    const job = sampleJobWithEarlierBoard(styleId);
    expect(Object.keys(boardOptions(job))).not.toContain('listMode');
    expect(checkExportJob(job)).toMatch(/\.options\.listMode must be present$/);
  });

  it.each(SETS)(
    'is read with the first rows of the list kept for the %s leaderboard',
    (styleId) => {
      const job = sampleJobWithEarlierBoard(styleId);
      const stored = boardOptions(job);
      const parsed = parseExportJob(job);
      expect('job' in parsed).toBe(true);
      const options = boardOptions((parsed as { job: ExportJob }).job);
      // The three options of the new version are what draws the job as it was made.
      expect(options).toMatchObject({ listMode: 'top', anchor: 'bottom', scrollTime: 300 });
      // Every option it had is kept as it was, the order included (an older job is mostly by score).
      expect(options).toMatchObject(stored);
      expect(options.order).toBe('score');
      // And the job it makes is a job of the current version.
      expect(checkExportJob((parsed as { job: ExportJob }).job)).toBeNull();
    },
  );

  it('is not changed in place', () => {
    const job = sampleJobWithEarlierBoard(SETS[0]!);
    const before = JSON.stringify(job);
    parseExportJob(job);
    expect(JSON.stringify(job)).toBe(before);
  });

  it('keeps a value the job has for one of the options', () => {
    const job = sampleJobWithEarlierBoard(SETS[1]!);
    Object.assign(boardOptions(job), { listMode: 'follow', scrollTime: 500 });
    const parsed = parseExportJob(job) as { job: ExportJob };
    expect(boardOptions(parsed.job)).toMatchObject({
      listMode: 'follow',
      anchor: 'bottom',
      scrollTime: 500,
    });
  });

  it('does not touch a job of a style that has not gained them', () => {
    const job = sampleExportJob();
    expect(completeLegacyOptions(job)).toBe(job);
    expect(parseExportJob(job)).toEqual({ job });
  });

  it('lets what is not a job through for the check to report', () => {
    for (const value of [
      null,
      5,
      [],
      { timeline: 4 },
      { timeline: { video: [null, { clips: 1 }] } },
    ]) {
      expect(completeLegacyOptions(value)).toBe(value);
    }
  });
});

describe('a project or a layout stored by v0.1.0', () => {
  it.each(SETS)('follows the play, with the order it stored, in the %s leaderboard', (styleId) => {
    // Their time lines store the options of their clips as the styles had them then.
    const stored = sampleJobWithEarlierBoard(styleId).timeline;
    const { timeline, warnings } = resolveClipLooks(stored, BUILTIN_STYLES);
    const board = timeline.video
      .flatMap((track) => track.clips)
      .find((clip) => clip.kind === 'element' && clip.type === 'leaderboard');
    expect(board?.options).toMatchObject({
      listMode: 'follow',
      anchor: 'bottom',
      scrollTime: 300,
      order: 'score',
    });
    // Options that were not stored are not a change the user is told about.
    expect(warnings).toEqual([]);
  });
});

describe('a layout preset saved by v0.1.0', () => {
  /** The default tracks with the leaderboard of `styleId`, as v0.1.0 saved its options. */
  function savedBy010(styleId: string): LayoutPresetTracks {
    const tracks = structuredClone(DEFAULT_PRESET_TRACKS) as LayoutPresetTracks;
    const style = BUILTIN_STYLES.styles.find((entry) => entry.id === styleId)!;
    for (const track of tracks.video) {
      if (!('clips' in track)) continue;
      for (const clip of track.clips as LayoutPresetElementClip[]) {
        if (clip.type !== 'leaderboard') continue;
        clip.styleId = styleId;
        clip.options = Object.fromEntries(
          style.options
            .filter((spec) => !['listMode', 'anchor', 'scrollTime'].includes(spec.key))
            .map((spec) => [spec.key, spec.default]),
        );
      }
    }
    return tracks;
  }

  it.each(SETS)(
    'applied to a project makes the %s leaderboard follow the play, and is not shown as modified',
    (styleId) => {
      const saved = savedBy010(styleId);
      const applied = applyLayoutPresetTracks(projectOf(DEFAULT_PRESET_TRACKS), saved, {
        appears: {},
      });
      // The project is drawn from its options completed (see `resolveClipLooks`).
      const { timeline } = resolveClipLooks(applied.timeline, BUILTIN_STYLES);
      const board = timeline.video
        .flatMap((track) => track.clips)
        .find((clip) => clip.kind === 'element' && clip.type === 'leaderboard');
      expect(board?.options).toMatchObject({ listMode: 'follow' });
      const now = layoutPresetTracksOf(timeline, 20);
      const context = { structure: timelineStructure(timeline), frameMs: 20, timeline };
      expect(tracksChange(saved, now, context)).toBeNull();
      // A change the user makes to the new option is still a change.
      (board!.options as Record<string, unknown>).scrollTime = 500;
      expect(tracksChange(saved, layoutPresetTracksOf(timeline, 20), context)).toBe(
        '1 track changed',
      );
    },
  );
});

describe('the options the styles gained', () => {
  it('are options the styles have, each with a value the option accepts', () => {
    for (const [styleId, gained] of Object.entries(LEGACY_OPTIONS)) {
      const style = BUILTIN_STYLES.styles.find((entry) => entry.id === styleId)!;
      const keys = style.options.map((spec) => spec.key);
      for (const [key, value] of Object.entries(gained)) {
        expect(keys, `${styleId} has ${key}`).toContain(key);
        const spec = style.options.find((entry) => entry.key === key)!;
        // The value that keeps an old job as it was is one the option accepts.
        expect(spec.kind === 'enum' ? spec.choices.map((c) => c.value) : [value]).toContain(value);
      }
    }
  });

  it('stand for every set that follows the play', () => {
    expect(Object.keys(LEGACY_OPTIONS).sort()).toEqual([...SETS].sort());
  });
});
