/**
 * What the player draws of the time line at a moment: the play's skin (which `{skin}` names) and
 * place, and what is around it.
 */
import { onePlay, DEFAULT_PLAYFIELD_LOOK } from '@ord/core/edit';
import type { PlayfieldLook } from '@ord/core/edit';
import { describe, expect, it } from 'vitest';
import { PlanSource } from '../src/studio/preview/plan-source.ts';
import { playerTiming } from '../src/studio/player-timing.ts';
import type { StudioState } from '../src/project/studio-state.ts';
import {
  background,
  gameplay,
  scene,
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
    facts: onePlay(FACTS),
    frameMs: () => 1000 / 60,
    boxes: () => new Map(),
  });
  return { state, timing: playerTiming({ state, plans }) };
}

const clean = (start: number, from: number, to: number) =>
  gameplay('a', start, from, to, { look: look('builtin:clean') });
const flat = (start: number, from: number, to: number) =>
  gameplay('b', start, from, to, { look: look('builtin:flat') });

describe('the skin the player names while the studio is closed', () => {
  it('names the first appearance’s skin for a replay range shown twice, as the playfield is drawn', () => {
    // The replay's 1 s to 2 s: video 0 to 1 s in Clean, 1 s to 2 s in Flat.
    const { timing } = setup([clean(0, 1000, 2000), flat(1000, 1000, 2000)]);
    expect(timing.clock(1500)!.at).toBeCloseTo(500);
    expect(timing.skinAt(timing.clock(1500))).toBe('builtin:clean');
    expect(timing.skinAt(timing.clock(1900))).toBe('builtin:clean');
  });

  it.each(['start', 'center', 'end'] as const)(
    'names the skin of the play drawn, wherever a dissolve to another lies on the cut (%s)',
    (align) => {
      const { timing } = setup([clean(0, 1000, 2000), flat(1000, 2000, 3000)], align);
      for (const time of [1650, 1850, 1999, 2000, 2150, 2350]) {
        const moment = timing.clock(time);
        expect(timing.skinAt(moment)).toBe(time < 2000 ? 'builtin:clean' : 'builtin:flat');
        expect(timing.skinAt(moment)).toBe(timing.look(moment)!.skinId);
      }
    },
  );

  it('names the clip’s own skin outside a dissolve, and the first clip’s where none is drawn', () => {
    const { timing } = setup([clean(0, 1000, 2000), flat(1000, 2000, 3000)]);
    expect(timing.skinAt(timing.clock(1500))).toBe('builtin:clean');
    expect(timing.skinAt(timing.clock(2500))).toBe('builtin:flat');
    expect(timing.skinAt(null)).toBe('builtin:clean');
  });
});

describe('how the player draws the play at a moment of the video', () => {
  it.each(['start', 'center', 'end'] as const)(
    'is in the skin of the clip that has the moment, wherever a dissolve lies on the cut (%s)',
    (align) => {
      const { timing } = setup([clean(0, 1000, 2000), flat(1000, 2000, 3000)], align);
      for (const time of [1650, 1850, 1999]) {
        expect(timing.look(timing.clock(time))!.skinId).toBe('builtin:clean');
      }
      for (const time of [2000, 2150, 2350]) {
        expect(timing.look(timing.clock(time))!.skinId).toBe('builtin:flat');
      }
    },
  );

  it('is in the skin and the place of the play it follows while a small one shows above it', () => {
    const { state, timing } = setup([clean(0, 1000, 2000)]);
    const small = flat(200, 5000, 5500);
    small.transform.rect = { x: 0, y: 0, width: 400, height: 300 };
    state.timeline.video.push(videoTrack('above', [small]));
    const main = timing.clock(1300);
    expect(timing.look(main)!.skinId).toBe('builtin:clean');
    expect(timing.playfield(main)).toBeNull();
    const above = timing.clock(5100);
    expect(timing.look(above)!.skinId).toBe('builtin:flat');
    expect(timing.playfield(above)).toEqual(small.transform.rect);
  });

  it('is over the background clip there, and over black where there is none', () => {
    const { state, timing } = setup([clean(0, 1000, 2000), flat(1000, 2000, 3000)]);
    state.timeline.video.unshift(
      videoTrack('bg', [background('dark', 0, 1000, { dim: 0.2, blur: 4 })]),
    );
    expect(timing.scene(timing.clock(1500))!.backgrounds).toEqual([
      expect.objectContaining({ dim: 0.2, blur: 4, opacity: 1 }),
    ]);
    expect(timing.scene(timing.clock(2500))!.backgrounds).toEqual([]);
  });

  it('is as bright and sharp under a card that dims and blurs what it is over', () => {
    const { state, timing } = setup([clean(0, 1000, 2000)]);
    state.timeline.video.unshift(videoTrack('under', [background('bg', 0, 1000, { dim: 0.4 })]));
    const without = timing.scene(timing.clock(1500));
    const card = scene('results', 0, 1000, { scene: 'results', behind: { dim: 0.6, blur: 30 } });
    state.timeline.video.push(videoTrack('cards', [card]));
    expect(timing.scene(timing.clock(1500))).toEqual(without);
    expect(without!.backgrounds).toHaveLength(1);
  });

  it('is as the first play starts for a time the video never shows, also with no play at all', () => {
    const { timing } = setup([flat(500, 2000, 3000), clean(1500, 1000, 2000)]);
    expect(timing.clock(9000)).toBeNull();
    expect(timing.look(null)!.skinId).toBe('builtin:flat');
    expect(setup([]).timing.look(null)).toEqual(DEFAULT_PLAYFIELD_LOOK);
    expect(setup([]).timing.scene(null)).toMatchObject({ backgrounds: [], covers: [] });
  });
});
