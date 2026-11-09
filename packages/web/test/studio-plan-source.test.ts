/** The frame plan of the studio is made once for the same project and time, and a failure is said once. */
import { defaultLayout } from '@ord/core';
import type { LayoutRect } from '@ord/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlanSource } from '../src/studio/plan-source.ts';
import type { StudioProject } from '../src/project/project.ts';
import { FACTS, newState, newTimeline } from './project-fixtures.ts';

function project(): StudioProject {
  const layout = defaultLayout();
  return {
    layout,
    theme: null,
    scenes: {} as StudioProject['scenes'],
    timeline: newTimeline(layout, FACTS),
    inOut: { in: null, out: null },
    loudness: null,
    layoutPresetId: null,
    edited: false,
    thumbnail: {} as StudioProject['thumbnail'],
    media: [],
    thumbnailSource: { kind: 'project' },
    youtube: {} as StudioProject['youtube'],
  };
}

function source(state: ReturnType<typeof newState>, boxes: () => Map<string, LayoutRect>) {
  return new PlanSource({
    state,
    facts: FACTS,
    frameMs: () => 1000 / 60,
    boxes,
    cardFade: () => 1,
  });
}

const BOXES = (): Map<string, LayoutRect> =>
  new Map([['playfield', { x: 0, y: 0, width: 10, height: 10 }]]);

afterEach(() => vi.restoreAllMocks());

describe('the plan the studio draws from', () => {
  it('is made once for the same project, time and boxes, and again when any of them changes', () => {
    const state = newState(project());
    const plans = source(state, BOXES);
    const first = plans.at(12_000);
    // The renderer makes a new map of boxes at every call: its numbers are what count.
    expect(plans.at(12_000)).toBe(first);
    expect(plans.targetsAt(12_000)).toBe(plans.targetsAt(12_000));
    expect(plans.at(12_020)).not.toBe(first);
    const before = plans.at(12_020);
    state.edit({ op: 'move', clips: ['results'], delta: 100, alone: false });
    expect(plans.at(12_020)).not.toBe(before);
    let moved = false;
    const shifting = source(
      state,
      () => new Map([['playfield', { x: moved ? 5 : 0, y: 0, width: 10, height: 10 }]]),
    );
    const own = shifting.at(12_000);
    expect(shifting.at(12_000)).toBe(own);
    moved = true;
    expect(shifting.at(12_000)).not.toBe(own);
  });

  it('says a failure once, however often it is asked again', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const line = project();
    // A group that turns its members needs their boxes, which are not given.
    const group = line.timeline.groups.find((entry) => entry.kind === 'video')!;
    if (group.kind !== 'video') throw new Error('video group expected');
    group.adjust.scale.value = 2;
    const plans = source(newState(line), () => new Map());
    for (const ms of [12_000, 12_020, 12_040]) expect(plans.at(ms)).toBeNull();
    expect(log).toHaveBeenCalledTimes(1);
  });
});
