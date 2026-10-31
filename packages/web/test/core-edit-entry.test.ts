// The edit time line is reached through its own entry point, `@ord/core/edit`, from the renderer.
import { defaultLayout } from '@ord/core';
import { DEFAULT_TIMELINE_RULES, buildEditTimeline, editTimelineProblem } from '@ord/core/edit';
import type {
  BuildInput,
  EditCheckContext,
  EditTimeline,
  PlayFacts,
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
});
