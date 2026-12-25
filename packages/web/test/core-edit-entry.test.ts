// The edit time line is reached through its own entry point, `@ord/core/edit`, from the renderer.
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { builtinSceneChoices, CLASSIC_THEME } from '@ord/core';
import { BUILTIN_STYLES } from '@ord/core';
import {
  DEFAULT_PLAYFIELD_SEED,
  DEFAULT_TIMELINE_RULES,
  applyEdit,
  buildEditTimeline,
  editTimelineProblem,
  framePlanAt,
  timelineEnd,
  onePlay,
} from '@ord/core/edit';
import type { EditContext, EditTimeline, PlayFacts, TimelineEdit, Vec2 } from '@ord/core/edit';
import { describe, expect, it } from 'vitest';

type BuildInput = Parameters<typeof buildEditTimeline>[0];
type EditCheckContext = Parameters<typeof editTimelineProblem>[1];

describe('@ord/core/edit', () => {
  it('builds a time line that passes its own check', () => {
    const facts: PlayFacts = {
      play: { start: 1000, end: 61_000, failTime: null, clockRate: 1 },
      previewTime: 30_000,
      songLength: 120_000,
      appears: {},
    };
    const input: BuildInput = {
      cards: builtinSceneChoices(),
      rules: DEFAULT_TIMELINE_RULES,
      tracks: DEFAULT_PRESET_TRACKS,
      facts,
    };
    const timeline: EditTimeline = buildEditTimeline(input);
    const context: EditCheckContext = { looks: 'stored', assets: [] };
    expect(editTimelineProblem(timeline, context)).toBeNull();
    // Names that the root entry also uses (`Vec2`) are the edit time line's here.
    const origin: Vec2 = [0, 0];
    expect(origin).toEqual([0, 0]);
  });

  it('applies an edit and gives back a time line that passes its own check', () => {
    const facts: PlayFacts = {
      play: { start: 1000, end: 61_000, failTime: null, clockRate: 1 },
      previewTime: 30_000,
      songLength: 120_000,
      appears: {},
    };
    const timeline = buildEditTimeline({
      cards: builtinSceneChoices(),
      rules: DEFAULT_TIMELINE_RULES,
      tracks: DEFAULT_PRESET_TRACKS,
      facts,
    });
    const context: EditContext = {
      styles: BUILTIN_STYLES,
      boxOnStyleChange: () => 'keep',
      keepsAspect: () => false,
      fallbackTheme: CLASSIC_THEME,
      fallbackSkin: DEFAULT_PLAYFIELD_SEED,
      facts: onePlay(facts),
      frameMs: 20,
      mediaLengths: new Map(),
      resolvedRects: new Map(),
    };
    const edit: TimelineEdit = {
      op: 'setEnabled',
      clips: ['playfield-1'],
      enabled: false,
      alone: false,
    };
    const result = applyEdit(timeline, edit, context);
    expect(result.ok).toBe(true);
    if (result.ok)
      expect(editTimelineProblem(result.timeline, { looks: 'stored', assets: [] })).toBeNull();
  });

  it('plans a frame of a built time line, which ends where the video does', () => {
    const facts: PlayFacts = {
      play: { start: 1000, end: 61_000, failTime: null, clockRate: 1 },
      previewTime: 30_000,
      songLength: 120_000,
      appears: {},
    };
    const timeline = buildEditTimeline({
      cards: builtinSceneChoices(),
      rules: DEFAULT_TIMELINE_RULES,
      tracks: DEFAULT_PRESET_TRACKS,
      facts,
    });
    const plan = framePlanAt(
      {
        timeline,
        facts: onePlay(facts),
        frameMs: 1000 / 60,
        offline: new Map(),
        resolvedRects: new Map(),
      },
      0,
      0,
    );
    expect(plan.durationMs).toBe(timelineEnd(timeline));
    expect(plan.layers.length).toBeGreaterThan(0);
  });
});
