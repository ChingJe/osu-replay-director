// The shapes the later steps of the edit time line are written against: the frame plan, the audio
// schedule, the edits and the new export job.
import { describe, expect, it } from 'vitest';
import { audioSchedule } from '../src/edit/audio-schedule.ts';
import type { AudioSchedule } from '../src/edit/audio-schedule.ts';
import { buildEditTimeline } from '../src/edit/build-timeline.ts';
import { framePlanAt, hudBlendAt } from '../src/edit/frame-plan.ts';
import type { FramePlan } from '../src/edit/frame-plan.ts';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import type { EditContext, TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import { EDIT_EXPORT_JOB_VERSION } from '../src/export/edit-job.ts';
import type { EditExportJob } from '../src/export/edit-job.ts';
import { sampleExportJob } from '../../../test-support/export-job.ts';
import { FACTS, layoutWithMedia } from './edit-fixtures.ts';

const timeline = () =>
  buildEditTimeline({
    rules: DEFAULT_TIMELINE_RULES,
    layout: layoutWithMedia(),
    tracks: null,
    facts: FACTS,
  });

describe('the shells of later steps', () => {
  it('fix the frame plan’s shape; the plan itself is not written yet', () => {
    const input = {
      timeline: timeline(),
      facts: FACTS,
      frameMs: 1000 / 60,
      preview: false,
      offline: new Map<string, string>(),
      elements: new Map(),
      resolvedRects: new Map(),
    };
    expect(() => framePlanAt(input, 0, 0)).toThrow(/not implemented yet/);
    expect(() =>
      hudBlendAt(input.timeline, 0, 0, { facts: FACTS, frameMs: input.frameMs }),
    ).toThrow(/not implemented yet/);
    const plan: FramePlan = {
      durationMs: 79_000,
      layers: [
        {
          kind: 'play',
          clipId: 'gameplay-1',
          session: 'gameplay-1',
          track: 0,
          time: 1000,
          placement: {
            rect: null,
            position: [0, 0],
            scale: 1,
            rotation: 0,
            opacity: 1,
            crop: [0, 0, 0, 0],
            group: null,
          },
          mix: 1,
          ghost: null,
        },
      ],
    };
    expect(JSON.parse(JSON.stringify(plan))).toStrictEqual(plan);
  });

  it('fix the audio schedule’s shape; the schedule itself is not written yet', () => {
    const options = {
      preview: true,
      solo: new Set<string>(),
      range: null,
      offline: new Set<string>(),
      elements: new Map(),
      frameMs: 1000 / 60,
    };
    expect(() => audioSchedule(timeline(), FACTS, options)).toThrow(/not implemented yet/);
    const level = { constant: 1, curves: [] };
    const schedule: AudioSchedule = {
      durationMs: 1000,
      gameplay: [],
      oneShots: [{ at: 0, sample: 'whoosh', level }],
      songs: [{ clipId: 's', at: 0, duration: 1000, from: 0, speed: 'normal', level }],
      media: [],
    };
    expect(JSON.parse(JSON.stringify(schedule))).toStrictEqual(schedule);
  });

  it('fix the edits’ shape; an edit never changes the time line it is given', () => {
    const context: EditContext = {
      facts: FACTS,
      frameMs: 1000 / 60,
      mediaLengths: new Map(),
      resolvedRects: new Map(),
    };
    const edits: TimelineEdit[] = [
      { op: 'move', clips: ['gameplay-1'], delta: 100, alone: false },
      { op: 'trim', clips: ['gameplay-1'], edge: 'end', to: 50_000, push: true, alone: false },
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
      const result = applyEdit(value, layoutWithMedia(), edit, context);
      expect(typeof result.ok).toBe('boolean');
    }
    expect(value).toStrictEqual(timeline());
  });

  it('fix the new export job: the current job with an edit time line and a range', () => {
    const current = sampleExportJob();
    const job: EditExportJob = {
      ...current,
      version: EDIT_EXPORT_JOB_VERSION,
      timeline: timeline(),
      output: { ...current.output, range: { start: 10_000, end: 20_000 } },
    };
    expect(EDIT_EXPORT_JOB_VERSION).toBe(1);
    expect(JSON.parse(JSON.stringify(job))).toStrictEqual(job);
  });
});
