/**
 * Where the time line puts the playfield for the plain player: where the play clip shown has it at
 * the video time shown, moved and scaled by the same map the export draws it with (its
 * position, scale and group, and the cuts between several plays), not the first play clip's box.
 */
import { describe, expect, it } from 'vitest';
import type { LayoutRect } from '@ord/core';
import { onePlay, clipEnd } from '@ord/core/edit';
import { clipLooks, projectVideoLook } from '../src/playback/video-look.ts';
import { PlanSource } from '../src/studio/preview/plan-source.ts';
import type { StudioState } from '../src/project/studio-state.ts';
import { FACTS, newState, newTimeline, SKIN_LOOK } from './project-fixtures.ts';

const PLAYFIELD: LayoutRect = { x: 384, y: 126, width: 1152, height: 864 };

function setup(): {
  state: StudioState;
  /** Where the play clip at video time `at` puts it then; null where there is none. */
  playfieldAt(at: number): LayoutRect | null;
  clips: { id: string; start: number }[];
} {
  const state = newState({
    scenes: {} as never,
    timeline: newTimeline(),
    inOut: { in: null, out: null },
    loudness: null,
    ...SKIN_LOOK,
    layoutPresetId: null,
    thumbnail: {} as never,
    media: [],
    youtube: {} as never,
  });
  const plans = new PlanSource({
    state,
    facts: onePlay(FACTS),
    frameMs: () => 1000 / 60,
    boxes: () => new Map([['playfield', PLAYFIELD]]),
  });
  const clips = state.timeline.video
    .flatMap((track) => track.clips)
    .filter((clip) => clip.kind === 'playfield')
    .map((clip) => ({ id: clip.id, start: clip.start }));
  const playfieldAt = (at: number): LayoutRect | null => {
    const clip = state.timeline.video
      .flatMap((track) => track.clips)
      .find((each) => each.start <= at && each.kind === 'playfield' && at < clipEnd(each, 1));
    return clip?.kind === 'playfield' ? plans.playfieldAt({ at, clip }) : null;
  };
  return { state, playfieldAt, clips };
}

function patchProperty(
  state: StudioState,
  clip: string,
  property: 'scale' | 'position',
  value: unknown,
) {
  const outcome = state.edit({ op: 'setProperty', clip, property, at: null, value });
  expect(outcome.ok).toBe(true);
}

describe('where the plain player draws the playfield', () => {
  it('is the playfield’s own place while the play is at rest and has no box', () => {
    const { playfieldAt, clips } = setup();
    expect(playfieldAt(clips[0]!.start + 1000)).toBeNull();
  });

  it('is the play clip’s scale and position about the playfield, not only its box', () => {
    const { state, playfieldAt, clips } = setup();
    const at = clips[0]!.start + 1000;
    patchProperty(state, clips[0]!.id, 'scale', 0.5);
    patchProperty(state, clips[0]!.id, 'position', [100, 50]);
    expect(playfieldAt(at)).toEqual({ x: 772, y: 392, width: 576, height: 432 });
  });

  it('follows a cut: each play clip puts it by its own transform', () => {
    const { state, playfieldAt, clips } = setup();
    const first = clips[0]!;
    const start = first.start;
    const split = state.edit({ op: 'split', clips: [first.id], at: start + 4000, alone: true });
    expect(split.ok).toBe(true);
    const plays = state.timeline.video
      .flatMap((track) => track.clips)
      .filter((clip) => clip.kind === 'playfield');
    expect(plays.length).toBe(2);
    patchProperty(state, plays[0]!.id, 'scale', 0.5);
    patchProperty(state, plays[1]!.id, 'scale', 2);
    const before = playfieldAt(start + 1000)!;
    const after = playfieldAt(start + 6000)!;
    expect(before.width).toBe(576);
    expect(after.width).toBe(2304);
  });

  it('is the box a play clip has of its own, scaled about its centre', () => {
    const { state, playfieldAt, clips } = setup();
    patchProperty(state, clips[0]!.id, 'scale', 2);
    const clip = state.timeline.video.flatMap((t) => t.clips).find((c) => c.id === clips[0]!.id)!;
    if (clip.kind !== 'playfield') throw new Error('not a play');
    // The plan is not made yet, so the box set here is what it is made from.
    clip.transform.rect = { x: 100, y: 100, width: 400, height: 300 };
    expect(playfieldAt(clips[0]!.start + 1000)).toEqual({
      x: -100,
      y: -50,
      width: 800,
      height: 600,
    });
  });
});

describe('the look of the plain player', () => {
  it('keeps the clips’ looks and asks the time line for where it is, instead of taking the first play clip’s box', () => {
    const { state, clips } = setup();
    const clip = state.timeline.video.flatMap((t) => t.clips).find((c) => c.id === clips[0]!.id)!;
    if (clip.kind !== 'playfield') throw new Error('not a play');
    clip.transform.rect = { x: 10, y: 20, width: 300, height: 200 };
    const playfield = (): LayoutRect | null => ({ x: 1, y: 2, width: 3, height: 4 });
    const look = projectVideoLook(
      { timeline: state.timeline },
      {
        clock: () => null,
        shown: () => null,
        playfield,
        skinAt: () => null,
        look: () => null,
        scene: () => null,
        failing: () => false,
      },
    );
    // The looks are those of the time line's clips.
    expect(look.looks).toEqual(clipLooks(state.timeline));
    expect(look.playfield).toBe(playfield);
  });
});
