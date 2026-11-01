/** The studio's playhead while the playback plays: it follows, and a loop goes back to In. */
import { describe, expect, it } from 'vitest';
import { defaultLayout } from '@ord/core';
import { PlanSource } from '../src/studio/plan-source.ts';
import { StudioPlayhead } from '../src/studio/studio-playhead.ts';
import type { StudioProject } from '../src/studio/project.ts';
import { FACTS, newState, newTimeline } from './project-fixtures.ts';

function setUp(inOut: { in: number | null; out: number | null }) {
  const project = { layout: defaultLayout(), timeline: newTimeline(), inOut } as StudioProject;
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
    }),
    scenes: () =>
      ({ shown: null, showStill: () => undefined, settled: () => 0 }) as unknown as ReturnType<
        ConstructorParameters<typeof StudioPlayhead>[0]['scenes']
      >,
    controller,
    active: () => true,
    setPlayhead: (ms) => void placed.push(ms),
  });
  return { playhead, controller, calls, placed };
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
