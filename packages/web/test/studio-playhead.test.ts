/** The studio's playhead: it moves the preview, the player follows it, and it follows the preview. */
import { describe, expect, it, vi } from 'vitest';
import { PlanSource } from '../src/studio/preview/plan-source.ts';
import { StudioPlayhead } from '../src/studio/control/playhead.ts';
import type { StudioProject } from '../src/project/project.ts';
import { FACTS, newState, newTimeline, timingOf } from './project-fixtures.ts';
import { placeAtPlayer } from '../src/studio/timeline/playhead.ts';
import { onePlay, failureClip } from '@ord/core/edit';
import type { PlayFacts } from '@ord/core/edit';

const FAILED: PlayFacts = { ...FACTS, play: { ...FACTS.play, failTime: 3000 } };

function setUp(inOut: { in: number | null; out: number | null }, facts: PlayFacts = FACTS) {
  const project = { timeline: newTimeline(undefined, facts), inOut } as StudioProject;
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
      facts: onePlay(facts),
      frameMs: () => 1000 / 60,
      boxes: () => new Map(),
    }),
    controller: { moveSessionTo: (time: number) => void calls.push(`player ${time}`) },
    preview: () => preview,
    setPlayhead: (ms) => void placed.push(ms),
  });
  return { playhead, preview, calls, placed, state };
}

describe('the studio opened from the player', () => {
  it.each([
    ['ended', 1],
    ['is still winding down', 0.4],
  ])('has its playhead where the video stands when a failed replay %s', (_, progress) => {
    const { playhead, state, calls } = setUp({ in: null, out: null }, FAILED);
    const { timing } = timingOf(() => state.timeline, FAILED);
    const time = 3000 + progress * 700;
    const moment = timing.clock(time, progress)!;
    placeAtPlayer(playhead, time, moment);
    const { start, duration } = failureClip(state.timeline, 1)!;
    expect(playhead.time).toBeCloseTo(start + Math.min(progress * duration, duration - 1), 6);
    // The preview is made later, and the player has left the effect by then.
    calls.length = 0;
    playhead.adoptPlayer(time);
    expect(calls).toEqual([`seek ${moment.at}`]);
    playhead.dispose();
  });

  it('has it where the video stands where no play shows', () => {
    const { playhead, state } = setUp({ in: null, out: null });
    for (const track of state.timeline.video) {
      if (track.clips.some(({ kind }) => kind === 'playfield')) track.disabled = true;
    }
    const { timing } = timingOf(() => state.timeline);
    const moment = timing.clock(500)!;
    expect(moment.clip).toBeNull();
    placeAtPlayer(playhead, 500, moment);
    expect(playhead.time).toBeCloseTo(11_500, 3);
    playhead.adoptPlayer(500);
    expect(playhead.time).toBeCloseTo(11_500, 3);
    playhead.dispose();
  });

  it('counts the playhead as unmoved where the player shows a play', () => {
    const { playhead, state } = setUp({ in: null, out: null }, FAILED);
    const { timing } = timingOf(() => state.timeline, FAILED);
    placeAtPlayer(playhead, 500, timing.clock(500));
    expect(playhead.time).toBeCloseTo(11_500, 3);
    expect(playhead.wasMoved).toBe(false);
  });
});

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

  it('takes the player to where the preview stopped, once the playhead stands still', () => {
    vi.useFakeTimers();
    try {
      const { playhead, preview, calls } = setUp({ in: null, out: null });
      preview.playing = true;
      preview.time = 12_000;
      playhead.follow();
      preview.playing = false;
      preview.time = 13_000;
      playhead.follow();
      expect(calls.some((call) => call.startsWith('player'))).toBe(false);
      vi.advanceTimersByTime(300);
      // Video 13 s is beatmap 2 s.
      expect(calls.at(-1)).toBe('player 2000');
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
    // Stopped, it takes the place the preview stopped at, once, and then stays there.
    preview.playing = false;
    preview.time = 13_000;
    playhead.follow();
    expect(playhead.time).toBe(13_000);
    preview.time = 14_000;
    playhead.follow();
    expect(playhead.time).toBe(13_000);
  });
});
