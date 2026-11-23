/**
 * Where the time line puts the playfield for the plain player: the front play layer of the frame
 * plan at the video time shown, moved and scaled by the same map the export draws it with (its
 * position, scale and group, and the cuts between several plays), not the first play clip's box.
 */
import { describe, expect, it } from 'vitest';
import { defaultLayout } from '@ord/core';
import type { LayoutRect } from '@ord/core';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { projectVideoLook } from '../src/playback/video-look.ts';
import { PlanSource } from '../src/studio/plan-source.ts';
import type { StudioState } from '../src/project/studio-state.ts';
import { FACTS, newState, newTimeline, SKIN_LOOK } from './project-fixtures.ts';

const PLAYFIELD: LayoutRect = { x: 384, y: 126, width: 1152, height: 864 };

function setup(): {
  state: StudioState;
  plans: PlanSource;
  clips: { id: string; start: number }[];
} {
  const layout = defaultLayout();
  const state = newState({
    layout,
    theme: null,
    scenes: {} as never,
    timeline: newTimeline(layout),
    inOut: { in: null, out: null },
    loudness: null,
    ...SKIN_LOOK,
    layoutPresetId: null,
    edited: false,
    thumbnail: {} as never,
    media: [],
    thumbnailSource: { kind: 'project' },
    youtube: {} as never,
  });
  const playfield = layout.elements.find((element) => element.type === 'playfield')!;
  const plans = new PlanSource({
    state,
    facts: FACTS,
    frameMs: () => 1000 / 60,
    boxes: () => new Map([[playfield.id, PLAYFIELD]]),
  });
  const clips = state.timeline.video
    .flatMap((track) => track.clips)
    .filter((clip) => clip.kind === 'playfield')
    .map((clip) => ({ id: clip.id, start: clip.start }));
  return { state, plans, clips };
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
  it('is the layout’s place while the play is at rest and has no box', () => {
    const { plans, clips } = setup();
    expect(plans.playfieldAt(clips[0]!.start + 1000)).toBeNull();
  });

  it('is the play clip’s scale and position about the playfield, not only its box', () => {
    const { state, plans, clips } = setup();
    const at = clips[0]!.start + 1000;
    patchProperty(state, clips[0]!.id, 'scale', 0.5);
    patchProperty(state, clips[0]!.id, 'position', [100, 50]);
    expect(plans.playfieldAt(at)).toEqual({ x: 772, y: 392, width: 576, height: 432 });
  });

  it('follows a cut: each play clip puts it by its own transform', () => {
    const { state, plans, clips } = setup();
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
    const before = plans.playfieldAt(start + 1000)!;
    const after = plans.playfieldAt(start + 6000)!;
    expect(before.width).toBe(576);
    expect(after.width).toBe(2304);
  });

  it('is the box a play clip has of its own, scaled about its centre', () => {
    const { state, plans, clips } = setup();
    patchProperty(state, clips[0]!.id, 'scale', 2);
    const clip = state.timeline.video.flatMap((t) => t.clips).find((c) => c.id === clips[0]!.id)!;
    if (clip.kind !== 'playfield') throw new Error('not a play');
    // The plan is not made yet, so the box set here is what it is made from.
    clip.transform.rect = { x: 100, y: 100, width: 400, height: 300 };
    expect(plans.playfieldAt(clips[0]!.start + 1000)).toEqual({
      x: -100,
      y: -50,
      width: 800,
      height: 600,
    });
  });

  it('is null where the time line has no play', () => {
    const { plans, clips } = setup();
    expect(plans.playfieldAt(Math.max(0, clips[0]!.start - 1))).toBeNull();
  });
});

describe('the look of the plain player', () => {
  it('keeps the layout’s playfield and asks the time line for where it is, instead of taking the first play clip’s box', () => {
    const { state, clips } = setup();
    const clip = state.timeline.video.flatMap((t) => t.clips).find((c) => c.id === clips[0]!.id)!;
    if (clip.kind !== 'playfield') throw new Error('not a play');
    clip.transform.rect = { x: 10, y: 20, width: 300, height: 200 };
    const playfield = (): LayoutRect | null => ({ x: 1, y: 2, width: 3, height: 4 });
    const look = projectVideoLook(
      {
        layout: state.layout,
        theme: null,
        scenes: {} as never,
        timeline: state.timeline,
      },
      DEFAULT_PREFS,
      { clock: () => null, shown: () => null, playfield },
    );
    expect(look.layout).toBe(state.layout);
    expect(look.playfield).toBe(playfield);
  });
});
