// The edit time line is reached through its own entry point, `@ord/core/edit`, from the renderer.
import { defaultLayout } from '@ord/core';
import {
  DEFAULT_TIMELINE_RULES,
  applyEdit,
  buildEditTimeline,
  editTimelineProblem,
  framePlanAt,
  timelineEnd,
} from '@ord/core/edit';
import type {
  BuildInput,
  EditCheckContext,
  EditContext,
  EditTimeline,
  PlayFacts,
  TimelineEdit,
  Transition,
  Vec2,
} from '@ord/core/edit';
import { describe, expect, it } from 'vitest';

describe('@ord/core/edit', () => {
  it('builds a time line that passes its own check', () => {
    const layout = defaultLayout();
    const facts: PlayFacts = {
      play: { start: 1000, end: 61_000, failTime: null, clockRate: 1 },
      previewTime: 30_000,
      songLength: 120_000,
      appears: {},
    };
    const input: BuildInput = { rules: DEFAULT_TIMELINE_RULES, layout, tracks: null, facts };
    const timeline: EditTimeline = buildEditTimeline(input);
    const context: EditCheckContext = { layout, assets: [] };
    expect(editTimelineProblem(timeline, context)).toBeNull();
    // Names that the root entry also uses (`Transition`, `Vec2`) are the edit time line's here.
    const cut: Transition = { kind: 'cut' };
    const origin: Vec2 = [0, 0];
    expect([cut.kind, origin]).toEqual(['cut', [0, 0]]);
  });

  it('applies an edit and gives back a time line that passes its own check', () => {
    const layout = defaultLayout();
    const facts: PlayFacts = {
      play: { start: 1000, end: 61_000, failTime: null, clockRate: 1 },
      previewTime: 30_000,
      songLength: 120_000,
      appears: {},
    };
    const timeline = buildEditTimeline({
      rules: DEFAULT_TIMELINE_RULES,
      layout,
      tracks: null,
      facts,
    });
    const context: EditContext = {
      facts,
      frameMs: 20,
      mediaLengths: new Map(),
      resolvedRects: new Map(),
    };
    const edit: TimelineEdit = {
      op: 'setEnabled',
      clips: ['gameplay-1'],
      enabled: false,
      alone: false,
    };
    const result = applyEdit(timeline, layout, edit, context);
    expect(result.ok).toBe(true);
    if (result.ok) expect(editTimelineProblem(result.timeline, { layout, assets: [] })).toBeNull();
  });

  it('plans a frame of a built time line, which ends where the video does', () => {
    const layout = defaultLayout();
    const facts: PlayFacts = {
      play: { start: 1000, end: 61_000, failTime: null, clockRate: 1 },
      previewTime: 30_000,
      songLength: 120_000,
      appears: {},
    };
    const timeline = buildEditTimeline({
      rules: DEFAULT_TIMELINE_RULES,
      layout,
      tracks: null,
      facts,
    });
    const plan = framePlanAt(
      {
        timeline,
        facts,
        frameMs: 1000 / 60,
        preview: false,
        offline: new Map(),
        elements: new Map(),
        resolvedRects: new Map(),
        range: null,
      },
      0,
      0,
    );
    expect(plan.durationMs).toBe(timelineEnd(timeline));
    expect(plan.layers.length).toBeGreaterThan(0);
  });
});
