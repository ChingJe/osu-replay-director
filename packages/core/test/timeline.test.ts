import { describe, expect, it } from 'vitest';
import { checkTimeline } from '../src/export/check-timeline.ts';
import {
  DEFAULT_PROGRAM_SETTINGS,
  DEFAULT_TRANSITION,
  buildProgram,
} from '../src/export/program.ts';
import type { PlayExtent, ProgramSettings, Segment } from '../src/export/program.ts';
import { programFromTimeline, timelineFromProgram } from '../src/export/timeline.ts';
import type { Timeline, TimelineClip } from '../src/export/timeline.ts';
import { firstProblem } from '../src/field-checks.ts';

function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

const SEGMENTS: Segment[] = [
  { start: 1000, end: 20_000, transition: { ...DEFAULT_TRANSITION, kind: 'crossfade' } },
  {
    start: 30_000,
    end: 40_000,
    transition: { ...DEFAULT_TRANSITION, kind: 'fastForward', speed: 8 },
  },
  { start: 40_000, end: 41_000, transition: { ...DEFAULT_TRANSITION, kind: 'card' } },
];

const PROGRAMS: ProgramSettings[] = [
  copy(DEFAULT_PROGRAM_SETTINGS),
  { ...copy(DEFAULT_PROGRAM_SETTINGS), segments: copy(SEGMENTS), hudContinuity: 'hide' },
  {
    segments: [copy(SEGMENTS[0]!)],
    hudContinuity: 'continue',
    intro: {
      playerCard: { enabled: false, durationMs: 2000 },
      beatmapCard: { enabled: true, durationMs: 10_000 },
      music: 'none',
    },
    outro: { results: { enabled: false, durationMs: 3500 }, music: 'none' },
    failure: {
      style: 'classic',
      effectMs: 500,
      showCard: false,
      cardMs: 2000,
      continueToOutro: true,
    },
  },
];

/** `settings` as the program reads it: the last segment's transition, never played, at its default. */
function played(settings: ProgramSettings): ProgramSettings {
  const segments = settings.segments.map((segment, index, all) =>
    index === all.length - 1 ? { ...segment, transition: { ...DEFAULT_TRANSITION } } : segment,
  );
  return { ...settings, segments };
}

const EXTENTS: PlayExtent[] = [
  { start: -1500, end: 60_000, failTime: null, clockRate: 1 },
  { start: 0, end: 35_000, failTime: 35_000, clockRate: 1.5 },
];

const check = (value: unknown) => firstProblem(() => checkTimeline(value, 'timeline', null));

describe('the time line and the program settings', () => {
  it('convert both ways, and build the same video', () => {
    for (const settings of PROGRAMS) {
      const timeline = timelineFromProgram(settings);
      expect(check(timeline)).toBeNull();
      expect(programFromTimeline(timeline)).toEqual(played(settings));
      expect(timelineFromProgram(programFromTimeline(timeline))).toEqual(timeline);
      for (const extent of EXTENTS) {
        expect(buildProgram(programFromTimeline(timeline), extent)).toEqual(
          buildProgram(settings, extent),
        );
      }
    }
  });

  it('keep the whole play as one clip without ends', () => {
    const { clips } = timelineFromProgram(DEFAULT_PROGRAM_SETTINGS);
    expect(clips.map((clip) => clip.kind)).toEqual(['scene', 'scene', 'gameplay', 'fail', 'scene']);
    expect(clips[2]).toEqual({ kind: 'gameplay', id: 'gameplay-1', start: null, end: null });
  });

  it('put a transition clip between two gameplay clips', () => {
    const { clips } = timelineFromProgram({ ...DEFAULT_PROGRAM_SETTINGS, segments: SEGMENTS });
    expect(clips.map((clip) => clip.id)).toEqual([
      'player-card',
      'beatmap-card',
      'gameplay-1',
      'transition-1',
      'gameplay-2',
      'transition-2',
      'gameplay-3',
      'fail',
      'results',
    ]);
    expect(clips[3]).toEqual({
      kind: 'transition',
      id: 'transition-1',
      transition: SEGMENTS[0]!.transition,
    });
  });
});

describe('checkTimeline', () => {
  const timeline = (): Timeline =>
    timelineFromProgram({ ...DEFAULT_PROGRAM_SETTINGS, segments: SEGMENTS });
  const edited = (edit: (timeline: Timeline) => void): Timeline => {
    const value = timeline();
    edit(value);
    return value;
  };
  const clip = (value: Timeline, id: string): TimelineClip =>
    value.clips.find((entry) => entry.id === id)!;

  it('keeps the order of the clips', () => {
    expect(check(edited((t) => t.clips.reverse()))).toBe(
      'timeline.clips[0] must be the playerCard clip',
    );
    expect(check(edited((t) => t.clips.splice(3, 1)))).toBe(
      'timeline.clips[3] must be a gameplay clip, with one transition between two of them',
    );
    expect(check(edited((t) => t.clips.splice(7, 1)))).toBe(
      'timeline.clips[6] must be the fail clip',
    );
    expect(check(edited((t) => t.clips.splice(2, 5)))).toBe(
      'timeline.clips must be a list with a gameplay clip after the intro cards',
    );
  });

  it('rejects overlapping, short, half-open and doubled clips', () => {
    expect(check(edited((t) => Object.assign(clip(t, 'gameplay-2'), { start: 10_000 })))).toBe(
      'timeline.clips[4] must be after the gameplay clip before it',
    );
    expect(check(edited((t) => Object.assign(clip(t, 'gameplay-3'), { end: 40_100 })))).toBe(
      'timeline.clips[6] must be at least 500 ms long',
    );
    expect(check(edited((t) => Object.assign(clip(t, 'gameplay-1'), { end: null })))).toBe(
      'timeline.clips[2] must be a clip with both ends given, or neither (the whole play)',
    );
    expect(
      check(edited((t) => Object.assign(clip(t, 'gameplay-2'), { start: null, end: null }))),
    ).toMatch(/^timeline\.clips\[4\] must be a part of the play/);
    expect(check(edited((t) => Object.assign(clip(t, 'gameplay-2'), { id: 'gameplay-1' })))).toBe(
      'timeline.clips[4].id must be different from the other clips',
    );
    expect(check(edited((t) => Object.assign(clip(t, 'fail'), { effectMs: 100 })))).toMatch(
      /^timeline\.clips\[7\]\.effectMs must be a number from 500/,
    );
    expect(check(edited((t) => Object.assign(clip(t, 'results'), { extra: true })))).toMatch(
      /^timeline\.clips\[8\] must be an object with the fields/,
    );
    expect(check(edited((t) => Object.assign(clip(t, 'results'), { kind: 'title' })))).toBe(
      'timeline.clips[8].kind must be one of scene, gameplay, transition, fail',
    );
  });

  it('checks element spans against the clips and the layout', () => {
    const spans = (value: Timeline['spans']) => edited((t) => (t.spans = value));
    const span = { elementId: 'pp', clipId: 'gameplay-2', start: 31_000, end: null };
    expect(check(spans([span]))).toBeNull();
    expect(
      firstProblem(() => checkTimeline(spans([span]), 'timeline', new Set(['pp']))),
    ).toBeNull();
    expect(firstProblem(() => checkTimeline(spans([span]), 'timeline', new Set(['combo'])))).toBe(
      'timeline.spans[0].elementId must be an element of the layout',
    );
    expect(check(spans([{ ...span, clipId: 'gameplay-9' }]))).toBe(
      'timeline.spans[0].clipId must be a clip of the time line',
    );
    expect(check(spans([{ ...span, end: 31_000 }]))).toBe(
      'timeline.spans[0] must be a span that ends after it starts',
    );
    expect(check(spans([{ ...span, start: Number.NaN }]))).toMatch(/spans\[0\]\.start/);
  });

  it('keeps every span within its clip', () => {
    const spans = (value: Timeline['spans']) => edited((t) => (t.spans = value));
    // gameplay-2 is beatmap 30,000–40,000; the scenes run from 0 to their length (5,000 and
    // 9,000 by default).
    const inside = [
      { elementId: 'pp', clipId: 'gameplay-2', start: 30_000, end: 40_000 },
      { elementId: 'pp', clipId: 'gameplay-2', start: null, end: 35_000 },
      { elementId: 'pp', clipId: 'results', start: 0, end: 9000 },
    ];
    expect(check(spans(inside))).toBeNull();
    const outside: [Timeline['spans'][number], string][] = [
      [{ elementId: 'pp', clipId: 'gameplay-2', start: 29_999, end: null }, 'start'],
      [{ elementId: 'pp', clipId: 'gameplay-2', start: 40_000, end: null }, 'start'],
      [{ elementId: 'pp', clipId: 'gameplay-2', start: null, end: 40_001 }, 'end'],
      [{ elementId: 'pp', clipId: 'gameplay-2', start: null, end: 30_000 }, 'end'],
      [{ elementId: 'pp', clipId: 'results', start: -1, end: null }, 'start'],
      [{ elementId: 'pp', clipId: 'player-card', start: null, end: 999_999 }, 'end'],
    ];
    for (const [span, key] of outside) {
      expect(check(spans([span]))).toBe(`timeline.spans[0].${key} must be a time within its clip`);
    }
  });
});
