/** The studio's playhead while the playback plays: it follows, and a loop goes back to In. */
import { describe, expect, it } from 'vitest';
import { defaultLayout } from '@ord/core';
import type { SceneKind } from '@ord/core';
import { addCustomElement } from '../src/studio/layout-edit.ts';
import { PlanSource } from '../src/studio/plan-source.ts';
import { StudioPlayhead } from '../src/studio/studio-playhead.ts';
import type { StudioProject } from '../src/studio/project.ts';
import { FACTS, newState, newTimeline } from './project-fixtures.ts';

function setUp(
  inOut: { in: number | null; out: number | null },
  layout = defaultLayout(),
  shown: SceneKind | null = null,
) {
  const project = { layout, timeline: newTimeline(layout), inOut } as StudioProject;
  const state = newState(project);
  const calls: string[] = [];
  const controller = {
    playing: true,
    scrub: (ms: number) => void calls.push(`scrub ${ms}`),
    // As the player does: a seek pauses.
    seekTo(ms: number) {
      calls.push(`seek ${ms}`);
      controller.playing = false;
    },
    playPause() {
      calls.push('playPause');
      controller.playing = !controller.playing;
    },
  };
  const placed: number[] = [];
  const playhead = new StudioPlayhead({
    state,
    plans: new PlanSource({
      state,
      facts: FACTS,
      frameMs: () => 1000 / 60,
      boxes: () => new Map(),
      cardFade: () => 1,
    }),
    scenes: () =>
      ({ shown, showStill: () => undefined, settled: () => 500 }) as unknown as ReturnType<
        ConstructorParameters<typeof StudioPlayhead>[0]['scenes']
      >,
    controller,
    active: () => true,
    setPlayhead: (ms) => void placed.push(ms),
  });
  return { playhead, controller, calls, placed, state };
}

// The play starts at video 10 s, which is beatmap -1 s.
describe('following the playback', () => {
  it('puts the playhead at the video time of the beatmap time', () => {
    const { playhead } = setUp({ in: null, out: null });
    playhead.follow(0, false);
    expect(playhead.time).toBeCloseTo(11_000, 3);
  });

  it('jumps back to In at Out while looping, and keeps playing', () => {
    const { playhead, controller, calls } = setUp({ in: 10_500, out: 11_000 });
    playhead.follow(0, true);
    expect(playhead.time).toBeCloseTo(10_500, 3);
    expect(calls.some((call) => call.startsWith('seek'))).toBe(true);
    expect(controller.playing).toBe(true);
    expect(calls.at(-1)).toBe('playPause');
  });

  it('does not loop when looping is off or the playback is paused', () => {
    const off = setUp({ in: 10_500, out: 11_000 });
    off.playhead.follow(0, false);
    expect(off.playhead.time).toBeCloseTo(11_000, 3);
    const paused = setUp({ in: 10_500, out: 11_000 });
    paused.controller.playing = false;
    paused.playhead.follow(0, true);
    expect(paused.calls).toEqual([]);
  });
});

describe('a selected card', () => {
  const results = (state: ReturnType<typeof setUp>['state']) =>
    state.timeline.video.flatMap((track) => track.clips).find((clip) => clip.id === 'results')!;

  it('takes the playhead once everything in it has appeared, and gives it back when it is not selected', () => {
    const { playhead, state } = setUp({ in: null, out: null });
    playhead.seek(11_000);
    state.selectClip('results');
    playhead.showSelectedCard();
    expect(playhead.time).toBeCloseTo(results(state).start + 500, 3);
    state.selectClip(null);
    playhead.showSelectedCard();
    expect(playhead.time).toBeCloseTo(11_000, 3);
  });

  it('stays on the card while an element that shows in it is selected after its clip', () => {
    const base = defaultLayout();
    const added = addCustomElement(base, 'text', 'results')!;
    const { playhead, state } = setUp({ in: null, out: null }, added.layout, 'results');
    playhead.seek(11_000);
    state.selectClip('results');
    playhead.showSelectedCard();
    const onCard = playhead.time;
    state.selectElement(added.id);
    playhead.showSelectedCard();
    expect(playhead.time).toBe(onCard);
  });

  it('goes back when the element selected after it does not show in the card', () => {
    const { playhead, state } = setUp({ in: null, out: null }, defaultLayout(), 'results');
    playhead.seek(11_000);
    state.selectClip('results');
    playhead.showSelectedCard();
    expect(playhead.time).toBeGreaterThan(11_000);
    // The pp counter shows in the gameplay only.
    state.selectElement('pp');
    playhead.showSelectedCard();
    expect(playhead.time).toBeCloseTo(11_000, 3);
  });
});
