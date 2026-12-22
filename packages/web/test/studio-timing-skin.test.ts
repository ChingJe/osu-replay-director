/**
 * The skin the player's HUD names with `{skin}` while the studio is closed: the one the video
 * draws at the video time the playback is at (the front-most play layer of that frame's plan, as
 * the preview and the export read it).
 */
import { DEFAULT_PLAYFIELD_LOOK, drawnPlayfieldLook } from '@ord/core/edit';
import type { PlayfieldLook } from '@ord/core/edit';
import { describe, expect, it } from 'vitest';
import { PlanSource } from '../src/studio/preview/plan-source.ts';
import { studioTiming } from '../src/studio/control/timing.ts';
import type { StudioState } from '../src/project/studio-state.ts';
import {
  background,
  gameplay,
  timeline,
  transition,
  videoTrack,
} from '../../core/test/edit-fixtures.ts';
import { FACTS } from './project-fixtures.ts';

const look = (skinId: string): PlayfieldLook => ({ ...DEFAULT_PLAYFIELD_LOOK, skinId });

/** Two clips, `a` (Clean) and `b` (Flat), one after the other, optionally joined by a cross dissolve. */
function setup(
  clips: ReturnType<typeof gameplay>[],
  dissolve: 'start' | 'center' | 'end' | null = null,
) {
  const track = videoTrack(
    'main',
    clips,
    dissolve !== null
      ? {
          transitions: [
            transition('x', 'crossDissolve', 400, {
              edge: 'join',
              left: 'a',
              right: 'b',
              align: dissolve,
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
  return { state, plans, timing: studioTiming({ state, plans }) };
}

const clean = (start: number, from: number, to: number) =>
  gameplay('a', start, from, to, { look: look('builtin:clean') });
const flat = (start: number, from: number, to: number) =>
  gameplay('b', start, from, to, { look: look('builtin:flat') });

describe('the skin the player names while the studio is closed', () => {
  it('names the first appearance’s skin for a replay range shown twice, as the playfield is drawn', () => {
    // The replay's 1 s to 2 s: video 0 to 1 s in Clean, 1 s to 2 s in Flat.
    const { timing } = setup([clean(0, 1000, 2000), flat(1000, 1000, 2000)]);
    const { at } = timing.clock(1500)!;
    expect(at).toBeCloseTo(500);
    expect(timing.skinAt(at)).toBe('builtin:clean');
    expect(timing.skinAt(timing.clock(1900)!.at)).toBe('builtin:clean');
  });

  it('names what the export draws in a frame inside a cross dissolve', () => {
    const { state, plans, timing } = setup(
      [clean(0, 1000, 2000), flat(1000, 2000, 3000)],
      'center',
    );
    // Window [800, 1200) of video time: the picture is the dissolve, which goes to Flat. The
    // clip span rule alone would name Clean before 1000.
    for (const video of [850, 950, 1050, 1150]) {
      const plan = plans.at(video)!;
      expect(plan.layers.some((layer) => layer.kind === 'dissolve')).toBe(true);
      const drawn = drawnPlayfieldLook(state.timeline, plan.layers).skinId;
      expect(drawn).toBe('builtin:flat');
      expect(timing.skinAt(video)).toBe(drawn);
    }
  });

  it('names the clip’s own skin outside a dissolve, and the first clip’s where none is drawn', () => {
    const { timing } = setup([clean(0, 1000, 2000), flat(1000, 2000, 3000)]);
    expect(timing.skinAt(timing.clock(1500)!.at)).toBe('builtin:clean');
    expect(timing.skinAt(timing.clock(2500)!.at)).toBe('builtin:flat');
    expect(timing.skinAt(null)).toBe('builtin:clean');
  });
});

describe('how the player draws the play at a moment of the video', () => {
  it.each(['start', 'center', 'end'] as const)(
    'is in the skin of the clip that has the moment, wherever a dissolve lies on the cut (%s)',
    (align) => {
      const { timing } = setup([clean(0, 1000, 2000), flat(1000, 2000, 3000)], align);
      for (const time of [1650, 1850, 1999]) {
        expect(timing.play(timing.clock(time))!.look.skinId).toBe('builtin:clean');
      }
      for (const time of [2000, 2150, 2350]) {
        expect(timing.play(timing.clock(time))!.look.skinId).toBe('builtin:flat');
      }
    },
  );

  it('is in the skin and the place of the play it follows while a small one shows above it', () => {
    const { state, timing } = setup([clean(0, 1000, 2000)]);
    const small = flat(200, 5000, 5500);
    small.transform.rect = { x: 0, y: 0, width: 400, height: 300 };
    state.timeline.video.push(videoTrack('above', [small]));
    const main = timing.clock(1300);
    expect(timing.play(main)!.look.skinId).toBe('builtin:clean');
    expect(timing.playfield(main)).toBeNull();
    const above = timing.clock(5100);
    expect(timing.play(above)!.look.skinId).toBe('builtin:flat');
    expect(timing.playfield(above)).toEqual(small.transform.rect);
  });

  it('is over the background clip there, and over black where there is none', () => {
    const { state, timing } = setup([clean(0, 1000, 2000), flat(1000, 2000, 3000)]);
    state.timeline.video.unshift(
      videoTrack('bg', [background('dark', 0, 1000, { dim: 0.2, blur: 4 })]),
    );
    expect(timing.play(timing.clock(1500))!.background).toMatchObject({ dim: 0.2, blur: 4 });
    expect(timing.play(timing.clock(2500))!.background).toEqual({ dim: 1, blur: 0 });
  });

  it('is as the first play starts for a time the video never shows, also with no play at all', () => {
    const { timing } = setup([flat(500, 2000, 3000), clean(1500, 1000, 2000)]);
    expect(timing.clock(9000)).toBeNull();
    expect(timing.play(null)!.look.skinId).toBe('builtin:flat');
    expect(setup([]).timing.play(null)).toEqual({
      look: DEFAULT_PLAYFIELD_LOOK,
      background: { dim: 1, blur: 0 },
    });
  });
});
