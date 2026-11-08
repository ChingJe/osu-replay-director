/** The studio's playhead: it moves the preview, the player follows it, and it follows the preview. */
import { describe, expect, it, vi } from 'vitest';
import { defaultLayout } from '@ord/core';
import { addCustomElement } from '../src/project/layout-edit.ts';
import { PlanSource } from '../src/studio/plan-source.ts';
import { StudioPlayhead } from '../src/studio/studio-playhead.ts';
import type { StudioProject } from '../src/project/project.ts';
import { FACTS, newState, newTimeline } from './project-fixtures.ts';

function setUp(inOut: { in: number | null; out: number | null }, layout = defaultLayout()) {
  const project = { layout, timeline: newTimeline(layout), inOut } as StudioProject;
  const state = newState(project);
  const calls: string[] = [];
  const preview = {
    time: 0,
    playing: false,
    seek(ms: number) {
      calls.push(`seek ${ms}`);
      preview.time = ms;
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
      ({ settled: () => 500 }) as unknown as ReturnType<
        ConstructorParameters<typeof StudioPlayhead>[0]['scenes']
      >,
    controller: { moveSessionTo: (time: number) => void calls.push(`player ${time}`) },
    preview: () => preview,
    active: () => true,
    setPlayhead: (ms) => void placed.push(ms),
  });
  return { playhead, preview, calls, placed, state };
}

// The play starts at video 10 s, which is beatmap -1 s.
describe('the playhead and the preview', () => {
  it('starts where the player is: the video time of the beatmap time', () => {
    const { playhead, calls } = setUp({ in: null, out: null });
    playhead.fromPlayer(0);
    expect(playhead.time).toBeCloseTo(11_000, 3);
    expect(calls).toEqual([`seek ${playhead.time}`]);
  });

  it('moves the preview, and takes the player to the play under it once it stands still', () => {
    vi.useFakeTimers();
    try {
      const { playhead, calls, placed } = setUp({ in: null, out: null });
      playhead.seek(11_000);
      playhead.seek(11_500);
      expect(placed).toEqual([11_000, 11_500]);
      expect(calls).toEqual(['seek 11000', 'seek 11500']);
      // Not while it is being moved; a moment after it stops, the player follows.
      vi.advanceTimersByTime(100);
      expect(calls.some((call) => call.startsWith('player'))).toBe(false);
      vi.advanceTimersByTime(200);
      expect(calls.at(-1)).toBe('player 500');
      // Video 11.5 s is beatmap 0.5 s: the play starts at video 10 s, beatmap -1 s.
    } finally {
      vi.useRealTimers();
    }
  });

  it('leaves the player alone while the preview plays, and follows the preview', () => {
    const { playhead, preview, calls } = setUp({ in: null, out: null });
    playhead.seek(11_000);
    preview.playing = true;
    playhead.syncPlayer();
    expect(calls.some((call) => call.startsWith('player'))).toBe(false);
    preview.time = 12_345;
    playhead.follow();
    expect(playhead.time).toBe(12_345);
    // Paused, it does not move the playhead.
    preview.playing = false;
    preview.time = 13_000;
    playhead.follow();
    expect(playhead.time).toBe(12_345);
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
    const { playhead, state } = setUp({ in: null, out: null }, added.layout);
    playhead.seek(11_000);
    state.selectClip('results');
    playhead.showSelectedCard();
    const onCard = playhead.time;
    state.selectElement(added.id);
    playhead.showSelectedCard();
    expect(playhead.time).toBe(onCard);
  });

  it('goes back when the element selected after it does not show in the card', () => {
    const { playhead, state } = setUp({ in: null, out: null }, defaultLayout());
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
