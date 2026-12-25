// The shapes the later steps of the edit time line are written against: the frame plan, the audio
// schedule, the edits and the new export job.
import { onePlay } from '../src/edit/plays.ts';
import { DEFAULT_PLAYFIELD_LOOK, DEFAULT_PLAYFIELD_SEED } from '../src/edit/playfield-look.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { builtinSceneChoices } from '../src/style-packs/scene-styles.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { describe, expect, it } from 'vitest';
import { audioSchedule } from '../src/edit/audio-schedule.ts';
import type { AudioSchedule } from '../src/edit/audio-schedule.ts';
import { buildEditTimeline } from '../src/edit/build-timeline.ts';
import type { FramePlan } from '../src/edit/frame-plan.ts';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import type { EditContext, TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import { EXPORT_JOB_VERSION } from '../src/export/job.ts';
import type { ExportJob } from '../src/export/job.ts';
import { sampleExportJob } from '../../../test-support/export-job.ts';
import { FACTS } from './edit-fixtures.ts';

const timeline = () =>
  buildEditTimeline({
    cards: builtinSceneChoices(),
    rules: DEFAULT_TIMELINE_RULES,
    tracks: DEFAULT_PRESET_TRACKS,
    facts: FACTS,
  });

describe('the shells of later steps', () => {
  it('fix the frame plan’s shape', () => {
    const plan: FramePlan = {
      durationMs: 79_000,
      layers: [
        {
          kind: 'play',
          clipId: 'playfield-1',
          session: 'playfield-1',
          track: 0,
          time: 1000,
          look: DEFAULT_PLAYFIELD_LOOK,
          placement: {
            rect: null,
            position: [0, 0],
            scale: 1,
            rotation: 0,
            opacity: 1,
            crop: [0, 0, 0, 0],
          },
        },
      ],
    };
    expect(JSON.parse(JSON.stringify(plan))).toStrictEqual(plan);
  });

  it('fix the audio schedule’s shape', () => {
    const options = {
      preview: true,
      solo: new Set<string>(),
      offline: new Set<string>(),
      elements: new Map(),
      frameMs: 1000 / 60,
      range: null,
    };
    const built = audioSchedule(timeline(), onePlay(FACTS), options);
    expect(built.gameplay.length).toBeGreaterThan(0);
    expect(JSON.parse(JSON.stringify(built))).toStrictEqual(built);
    const level = { constant: 1, curves: [] };
    const schedule: AudioSchedule = {
      durationMs: 1000,
      gameplay: [],
      oneShots: [
        {
          track: 't',
          at: 0,
          duration: 300,
          offset: 20,
          sample: 'failsound',
          level,
          ignoreBeatmapHitsounds: false,
          skinId: null,
        },
      ],
      songs: [{ clipId: 's', track: 't', at: 0, duration: 1000, from: 0, speed: 'normal', level }],
      media: [],
    };
    expect(JSON.parse(JSON.stringify(schedule))).toStrictEqual(schedule);
  });

  it('fix the edits’ shape; an edit never changes the time line it is given', () => {
    const context: EditContext = {
      facts: onePlay(FACTS),
      frameMs: 1000 / 60,
      styles: BUILTIN_STYLES,
      boxOnStyleChange: () => 'keep' as const,
      keepsAspect: () => false,
      fallbackTheme: CLASSIC_THEME,
      fallbackSkin: DEFAULT_PLAYFIELD_SEED,
      mediaLengths: new Map(),
      resolvedRects: new Map(),
    };
    const edits: TimelineEdit[] = [
      { op: 'move', clips: ['playfield-1'], delta: 100, alone: false },
      { op: 'trim', clips: ['playfield-1'], edge: 'end', to: 50_000, alone: false },
      {
        op: 'monitorDrag',
        clips: ['element-2-1'],
        at: 0,
        drag: { kind: 'scale', factor: 1.5, anchor: [960, 540] },
      },
      {
        op: 'addClip',
        track: 'card-music',
        clip: {
          kind: 'song',
          start: 0,
          disabled: false,
          name: null,
          gainDb: 0,
          fadeInMs: 0,
          fadeOutMs: 0,
          volume: [],
          inPoint: 0,
          duration: 1000,
          speed: 'normal',
        },
      },
    ];
    const value = timeline();
    for (const edit of edits) {
      const result = applyEdit(value, edit, context);
      expect(typeof result.ok).toBe('boolean');
    }
    expect(value).toStrictEqual(timeline());
  });

  it('fix the new export job: the current job with an edit time line and a range', () => {
    const current = sampleExportJob();
    const job: ExportJob = {
      ...current,
      version: EXPORT_JOB_VERSION,
      timeline: timeline(),
      output: { ...current.output, range: { start: 10_000, end: 20_000 } },
    };
    expect(EXPORT_JOB_VERSION).toBe(2);
    expect(JSON.parse(JSON.stringify(job))).toStrictEqual(job);
  });
});
