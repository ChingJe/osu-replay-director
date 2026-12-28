/** The frame plan of the studio is made once for the same project and time, and a failure is said once. */
import type { LayoutRect } from '@ord/core';
import { onePlay, cursorPathOf } from '@ord/core/edit';
import type { PlayFacts, PlaysFacts } from '@ord/core/edit';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlanSource } from '../src/studio/preview/plan-source.ts';
import type { StudioProject } from '../src/project/project.ts';
import { FACTS, newState, newTimeline, SKIN_LOOK } from './project-fixtures.ts';

function project(): StudioProject {
  return {
    scenes: {} as StudioProject['scenes'],
    timeline: newTimeline(undefined, FACTS),
    inOut: { in: null, out: null },
    loudness: null,
    ...SKIN_LOOK,
    layoutPresetId: null,
    thumbnail: {} as StudioProject['thumbnail'],
    media: [],
    youtube: {} as StudioProject['youtube'],
  };
}

function source(state: ReturnType<typeof newState>, boxes: () => Map<string, LayoutRect>) {
  return new PlanSource({
    state,
    facts: onePlay(FACTS),
    frameMs: () => 1000 / 60,
    boxes,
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

  it.each<[string, (facts: PlayFacts) => PlaysFacts]>([
    ['the first play', onePlay],
    ['the second play', (facts) => ({ first: FACTS, others: [{ play: 2, facts }] })],
  ])('is made again for another cursor of %s, with the same facts', (_name, factsOf) => {
    let cursor = cursorPathOf([]);
    const facts = {
      ...FACTS,
      get cursor() {
        return cursor;
      },
    };
    const state = newState(project());
    const plans = new PlanSource({
      state,
      facts: factsOf(facts),
      frameMs: () => 1000 / 60,
      boxes: BOXES,
    });
    const first = plans.at(12_000);
    expect(plans.at(12_000)).toBe(first);
    cursor = cursorPathOf([]);
    expect(plans.at(12_000)).not.toBe(first);
  });

  it('says a failure once, however often it is asked again', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const line = project();
    // A time line that cannot be planned: its tracks are damaged.
    (line.timeline as { video: unknown }).video = null;
    const plans = source(newState(line), () => new Map());
    for (const ms of [12_000, 12_020, 12_040]) expect(plans.at(ms)).toBeNull();
    expect(log).toHaveBeenCalledTimes(1);
  });
});
