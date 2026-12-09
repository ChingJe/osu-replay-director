/**
 * The skin the player's HUD names with `{skin}` while the studio is closed: the one the video
 * draws at the video time the playback is at (the front-most play layer of that frame's plan, as
 * the preview and the export read it), also where one stretch of the replay is shown twice.
 */
import { DEFAULT_PLAYFIELD_LOOK, drawnPlayfieldLook } from '@ord/core/edit';
import type { PlayfieldLook } from '@ord/core/edit';
import { describe, expect, it } from 'vitest';
import { PlanSource } from '../src/studio/preview/plan-source.ts';
import { studioTiming } from '../src/studio/control/timing.ts';
import type { StudioState } from '../src/project/studio-state.ts';
import { gameplay, timeline, transition, videoTrack } from '../../core/test/edit-fixtures.ts';
import { FACTS } from './project-fixtures.ts';

const look = (skinId: string): PlayfieldLook => ({ ...DEFAULT_PLAYFIELD_LOOK, skinId });

/**
 * The replay's 1 s to 2 s shown twice: first in Clean (video 0 to 1 s), then in Flat (video 1 s
 * to 2 s), joined by a cross dissolve centred on the cut.
 */
function twice(withDissolve: boolean) {
  const track = videoTrack(
    'main',
    [
      gameplay('a', 0, 1000, 2000, { look: look('builtin:clean') }),
      gameplay('b', 1000, 1000, 2000, { look: look('builtin:flat') }),
    ],
    withDissolve
      ? {
          transitions: [
            transition('x', 'crossDissolve', 400, {
              edge: 'join',
              left: 'a',
              right: 'b',
              align: 'center',
            }),
          ],
        }
      : {},
  );
  const state = {
    timeline: timeline({ video: [track], playExtent: { start: -1000, end: 9000 } }),
  } as unknown as StudioState;
  const plans = new PlanSource({
    state,
    facts: FACTS,
    frameMs: () => 1000 / 60,
    boxes: () => new Map(),
  });
  let playhead = 0;
  const timing = studioTiming({ state, plans, playhead: () => playhead });
  return {
    state,
    plans,
    timing,
    moveTo: (ms: number) => {
      playhead = ms;
    },
  };
}

describe('the skin the player names while the studio is closed', () => {
  it('names the second skin in the second appearance of a replay range', () => {
    const { timing, moveTo } = twice(false);
    // The studio closed with the playhead in the second appearance, the playback goes on from there.
    moveTo(1200);
    const at = timing.clock(1500);
    expect(at).toBeCloseTo(1500);
    expect(timing.skinAt(at)).toBe('builtin:flat');
    // It plays on within that appearance.
    expect(timing.skinAt(timing.clock(1900))).toBe('builtin:flat');
  });

  it('names the first skin in the first appearance, and the playhead’s appearance after a seek', () => {
    const { timing, moveTo } = twice(false);
    moveTo(300);
    expect(timing.skinAt(timing.clock(1500))).toBe('builtin:clean');
    moveTo(1700);
    expect(timing.skinAt(timing.clock(1500))).toBe('builtin:flat');
  });

  it('names what the export draws in a frame inside the dissolve', () => {
    const { state, plans, timing, moveTo } = twice(true);
    for (const video of [850, 950, 1000, 1050, 1150]) {
      moveTo(video);
      const plan = plans.at(video)!;
      expect(plan.layers.some((layer) => layer.kind === 'dissolve')).toBe(true);
      const drawn = drawnPlayfieldLook(state.timeline, plan.layers).skinId;
      expect(drawn).toBe('builtin:flat');
      // The playback at that video time (its beatmap time 1000 + the time into the first
      // appearance, or into the second).
      const beatmap = video < 1000 ? 1000 + video : 1000 + (video - 1000);
      expect(timing.skinAt(timing.clock(beatmap))).toBe(drawn);
    }
  });
});

describe('where a repeated replay time is shown', () => {
  it('stays in the appearance the playback is in, and takes the nearest one after a jump', () => {
    const { timing, moveTo } = twice(false);
    moveTo(100);
    expect(timing.clock(1100)).toBeCloseTo(100);
    expect(timing.clock(1900)).toBeCloseTo(900);
    moveTo(1100);
    expect(timing.clock(1500)).toBeCloseTo(1500);
  });
});

