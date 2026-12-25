/**
 * Stored data of versions 0.1.0 to 0.4.0 names a style for the failure effect: it is read as the
 * slow motion, whatever the style, and written back without it.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_STYLES,
  CLASSIC_THEME,
  parseExportJob,
  readLayoutPresetJson,
  upgradeStoredProject,
} from '../src/index.ts';
import type { FailClip } from '../src/edit/edit-timeline.ts';
import { failedExportJob } from '../../../test-support/export-job.ts';
import {
  withStoredFailStyle,
  withoutStoredFailStyle,
} from '../../../test-support/stored-failure.ts';

const fixture = (name: string): Record<string, unknown> =>
  JSON.parse(
    readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf-8'),
  ) as Record<string, unknown>;

/** The styles the released versions stored. */
const STYLES = ['classic', 'freeze'];

/** The failure effects of `timeline`. */
const failClips = (timeline: { video: { clips: { kind: string }[] }[] }) =>
  timeline.video.flatMap((track) => track.clips).filter((clip) => clip.kind === 'fail');

describe('an export job with a failure effect stored with a style', () => {
  const current = withoutStoredFailStyle(failedExportJob());

  it.each(STYLES)('reads "%s" as the failure effect of the current version', (style) => {
    const stored = withStoredFailStyle(failedExportJob(), style);
    const given = JSON.stringify(stored);
    const read = parseExportJob(stored);
    expect(read).toEqual(parseExportJob(current));
    const [clip] = failClips((read as { job: typeof current }).job.timeline);
    expect(clip).not.toHaveProperty('style');
    expect(clip).not.toHaveProperty('theme');
    // The value that was read is not changed.
    expect(JSON.stringify(stored)).toBe(given);
  });

  it('keeps everything else of the clip', () => {
    const job = failedExportJob();
    const clip = failClips(job.timeline)[0] as FailClip;
    clip.duration = 2300;
    clip.transform.scale.value = 1.5;
    expect(clip.look).toBeDefined();
    const { job: read } = parseExportJob(withStoredFailStyle(job, 'freeze')) as { job: typeof job };
    expect(failClips(read.timeline)).toEqual([clip]);
  });

  it('refuses a style no version had', () => {
    expect(parseExportJob(withStoredFailStyle(failedExportJob(), 'melt'))).toHaveProperty('error');
  });
});

describe('a layout preset with a failure effect style', () => {
  const read = (preset: unknown) => readLayoutPresetJson(JSON.stringify(preset), BUILTIN_STYLES);
  const version2 = fixture('format-2/layout-preset.json');
  const parts = (preset: Record<string, unknown>) => preset.parts as Record<string, unknown>;
  // A version 1 preset keeps its time line rules in the same shape.
  const old = fixture('v0.2.2/layout-preset.json');
  const version1 = { ...old, parts: { ...parts(old), timeline: parts(version2).timeline } };

  describe.each([
    ['version 2', version2],
    ['version 1', version1],
  ])('of %s', (_name, preset) => {
    it.each(STYLES)('reads "%s" as a preset that names no style', (style) => {
      const found = read(withStoredFailStyle(preset, style));
      expect(found).toEqual(read(withoutStoredFailStyle(preset)));
      expect(found).not.toHaveProperty('error');
      const { timeline } = (found as { layoutPreset: { parts: { timeline: object } } }).layoutPreset
        .parts;
      expect(timeline).toMatchObject({ failure: { effectMs: 1500 } });
      expect(timeline).not.toHaveProperty('failure.style');
    });

    it('refuses a style no version had', () => {
      expect(read(withStoredFailStyle(preset, 'melt'))).toHaveProperty('error');
    });
  });
});

describe('a version 1 project with a failure effect', () => {
  const file = fixture('v0.2.2/project-game-sound-levels.json');
  const context = { styles: BUILTIN_STYLES, accent: CLASSIC_THEME.accent, auto: null };
  const upgraded = (style: string) =>
    upgradeStoredProject(withStoredFailStyleOfProject(style), 1, context) as {
      timeline: Parameters<typeof failClips>[0];
    };
  /** The project of the file, whose failure effect has a style and, as version 1 wrote it, no theme. */
  function withStoredFailStyleOfProject(style: string): unknown {
    return JSON.parse(JSON.stringify(file), (_key, entry: { kind?: unknown }) =>
      entry?.kind === 'fail' ? { ...entry, style } : entry,
    ) as unknown;
  }

  it.each(STYLES)('is upgraded without the style "%s" or a theme for it', (style) => {
    const [clip] = failClips(upgraded(style).timeline);
    expect(clip).toBeDefined();
    expect(clip).not.toHaveProperty('style');
    expect(clip).not.toHaveProperty('theme');
    expect(upgraded(style)).toEqual(upgraded('classic'));
  });
});
