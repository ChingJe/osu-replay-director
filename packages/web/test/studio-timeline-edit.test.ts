/**
 * The studio's time line edits: split at a time (S), trim a clip's edges, delete a gameplay clip
 * (the last one gives the whole play back), transitions, scene clips' lengths, and element spans
 * (in and out points of an element within a clip); every result passes core's check and gives
 * the program the segments would have.
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PROGRAM_SETTINGS,
  DEFAULT_TRANSITION,
  buildProgram,
  checkTimeline,
  programFromTimeline,
  timelineFromProgram,
} from '@ord/core';
import type { Timeline } from '@ord/core';
import { TimelineAxis } from '../src/studio/timeline-axis.ts';
import {
  clearElementSpans,
  deleteClip,
  fitToPlay,
  elementWindows,
  gameplayClips,
  pruneSpans,
  setElementSpan,
  setSceneClip,
  setTransition,
  splitAt,
  trimClip,
} from '../src/studio/timeline-edit.ts';

const PLAY = { start: 0, end: 60_000 };
const PP = { id: 'pp', scenes: ['gameplay' as const] };

function whole(): Timeline {
  return timelineFromProgram({ ...DEFAULT_PROGRAM_SETTINGS, segments: [] });
}

function valid(timeline: Timeline): Timeline {
  checkTimeline(timeline, 'timeline', new Set(['pp', 'leaderboard']));
  return timeline;
}

function bounds(timeline: Timeline): [number | null, number | null][] {
  return gameplayClips(timeline).map((clip) => [clip.start, clip.end]);
}

describe('gameplay clips', () => {
  it('splits the whole play at a time, with a cut between the parts', () => {
    const split = valid(splitAt(whole(), 20_000, PLAY)!);
    expect(bounds(split)).toEqual([
      [0, 20_000],
      [20_000, 60_000],
    ]);
    const program = programFromTimeline(split);
    expect(program.segments.map((segment) => [segment.start, segment.end])).toEqual([
      [0, 20_000],
      [20_000, 60_000],
    ]);
    expect(split.clips.map((clip) => clip.kind)).toEqual([
      'scene',
      'scene',
      'gameplay',
      'transition',
      'gameplay',
      'fail',
      'scene',
    ]);
    // Again in the second part: ids stay unique and the first part keeps its id.
    const again = valid(splitAt(split, 40_000, PLAY)!);
    expect(gameplayClips(again).map((clip) => clip.id)).toEqual([
      'gameplay-1',
      'gameplay-2',
      'gameplay-3',
    ]);
  });

  it('does not split outside a clip or into a part too short', () => {
    expect(splitAt(whole(), 200, PLAY)).toBeNull();
    expect(splitAt(whole(), 70_000, PLAY)).toBeNull();
  });

  it('trims an edge no further than the clip beside it, and never too short', () => {
    const split = splitAt(whole(), 20_000, PLAY)!;
    const trimmed = valid(trimClip(split, 'gameplay-2', 'start', 25_000, PLAY)!);
    expect(bounds(trimmed)).toEqual([
      [0, 20_000],
      [25_000, 60_000],
    ]);
    expect(bounds(trimClip(trimmed, 'gameplay-2', 'start', 1000, PLAY)!)).toEqual([
      [0, 20_000],
      [20_000, 60_000],
    ]);
    expect(bounds(trimClip(trimmed, 'gameplay-1', 'end', -5, PLAY)!)[0]).toEqual([0, 500]);
    expect(trimClip(trimmed, 'gameplay-1', 'end', 20_000, PLAY)).toBeNull();
    expect(trimClip(whole(), 'gameplay-1', 'end', 90_000, PLAY)).toBeNull();
    // The whole play trimmed gets bounds.
    expect(bounds(trimClip(whole(), 'gameplay-1', 'end', 50_000, PLAY)!)).toEqual([[0, 50_000]]);
  });

  it('deletes a clip with its transition; the last one gives the whole play back', () => {
    const three = splitAt(splitAt(whole(), 20_000, PLAY)!, 40_000, PLAY)!;
    const middle = valid(deleteClip(three, 'gameplay-2')!);
    expect(bounds(middle)).toEqual([
      [0, 20_000],
      [40_000, 60_000],
    ]);
    expect(middle.clips.filter((clip) => clip.kind === 'transition')).toHaveLength(1);
    const last = valid(deleteClip(middle, 'gameplay-3')!);
    expect(bounds(last)).toEqual([[0, 20_000]]);
    expect(bounds(valid(deleteClip(last, 'gameplay-1')!))).toEqual([[null, null]]);
    expect(deleteClip(whole(), 'gameplay-1')).toBeNull();
    expect(deleteClip(whole(), 'results')).toBeNull();
  });

  it('sets a transition, and a scene clip’s length within the limits', () => {
    const split = splitAt(whole(), 20_000, PLAY)!;
    const id = split.clips.find((clip) => clip.kind === 'transition')!.id;
    const faded = valid(setTransition(split, id, { ...DEFAULT_TRANSITION, kind: 'fade' }));
    expect(programFromTimeline(faded).segments[0]!.transition.kind).toBe('fade');
    const long = valid(
      setSceneClip(whole(), 'player-card', { durationMs: 60_000, enabled: false })!,
    );
    expect(long.clips[0]).toMatchObject({ durationMs: 10_000, enabled: false });
    expect(setSceneClip(whole(), 'results', { durationMs: 10 })!.clips.at(-1)).toMatchObject({
      durationMs: 2000,
    });
    // Nothing to change: no new time line, so no step of the history.
    expect(setSceneClip(whole(), 'results', { durationMs: 9000, enabled: true })).toBeNull();
    expect(setSceneClip(long, 'player-card', { durationMs: 12_000 })).toBeNull();
    expect(setSceneClip(whole(), 'gameplay-1', { enabled: false })).toBeNull();
  });
});

describe('element spans', () => {
  it('shows an element in part of a clip, and throughout once whole again', () => {
    const split = splitAt(whole(), 20_000, PLAY)!;
    const spans = valid(setElementSpan(split, PP, 'gameplay-1', 5000, 15_000, PLAY)!);
    expect(elementWindows(spans, 'pp', gameplayClips(spans)[0]!, PLAY)).toEqual([
      { start: 5000, end: 15_000 },
    ]);
    // Still throughout the other clip.
    expect(elementWindows(spans, 'pp', gameplayClips(spans)[1]!, PLAY)).toEqual([
      { start: 20_000, end: 60_000 },
    ]);
    const back = setElementSpan(spans, PP, 'gameplay-1', -100, 30_000, PLAY)!;
    expect(back.spans).toEqual([]);
    expect(clearElementSpans(spans, 'pp').spans).toEqual([]);
  });

  it('moves spans with a split and cuts them with a trim, dropping those of gone elements', () => {
    const spans = setElementSpan(whole(), PP, 'gameplay-1', 10_000, 30_000, PLAY)!;
    const split = valid(splitAt(spans, 20_000, PLAY)!);
    expect(split.spans).toEqual([
      { elementId: 'pp', clipId: 'gameplay-1', start: 10_000, end: 20_000 },
      { elementId: 'pp', clipId: 'gameplay-2', start: 20_000, end: 30_000 },
    ]);
    const trimmed = valid(trimClip(split, 'gameplay-2', 'start', 25_000, PLAY)!);
    expect(trimmed.spans[1]).toEqual({
      elementId: 'pp',
      clipId: 'gameplay-2',
      start: 25_000,
      end: 30_000,
    });
    expect(pruneSpans(trimmed, []).spans).toEqual([]);
    expect(setElementSpan(whole(), PP, 'gameplay-1', 100, 300, PLAY)).toBeNull();
  });
});

describe('the timeline’s axis', () => {
  it('lays out the intro cards, the play and the results at one scale', () => {
    // Two 5 s cards, a 60 s play, 9 s of results: 79 s in all.
    const axis = new TimelineAxis(whole(), PLAY);
    expect(axis.total).toBe(79_000);
    expect(axis.sceneSpan('player-card')).toEqual({ left: 0, width: 5000 / 79_000 });
    expect(axis.sceneSpan('beatmap-card')!.left).toBeCloseTo(5000 / 79_000);
    expect(axis.sceneSpan('results')!.left).toBeCloseTo(70_000 / 79_000);
    expect(axis.sceneSpan('gameplay-1')).toBeNull();
    expect(axis.playX(0)).toBeCloseTo(10_000 / 79_000);
    expect(axis.playX(-500)).toBe(axis.playX(0));
    expect(axis.timeAt(axis.playX(30_000))).toBeCloseTo(30_000);
    expect(axis.timeAt(0)).toBe(0);
    expect(axis.inPlay(0.05)).toBe(false);
    expect(axis.inPlay(0.5)).toBe(true);
    expect(axis.playSpan(0, 60_000).width).toBeCloseTo(60_000 / 79_000);
    expect(axis.msIn(0.5)).toBe(39_500);
  });
});

describe('fitting a kept time line to the play', () => {
  it('leaves a time line inside the play as it is', () => {
    const split = splitAt(whole(), 20_000, PLAY)!;
    expect(fitToPlay(split, PLAY)).toEqual({ timeline: split, changed: false });
    expect(fitToPlay(whole(), { start: 5000, end: 9000 }).changed).toBe(false);
  });

  it('cuts clips to a shorter play, drops those outside it, and keeps the program buildable', () => {
    // Clips at 0–10 s, 20–40 s and 45–60 s; the play is now 15–50 s (intro skipped, shorter map).
    let timeline = splitAt(splitAt(whole(), 20_000, PLAY)!, 45_000, PLAY)!;
    timeline = trimClip(timeline, 'gameplay-1', 'end', 10_000, PLAY)!;
    timeline = trimClip(timeline, 'gameplay-2', 'end', 40_000, PLAY)!;
    timeline = setElementSpan(timeline, PP, 'gameplay-2', 25_000, 39_000, PLAY)!;
    const play = { start: 15_000, end: 50_000 };
    const fitted = fitToPlay(timeline, play);
    expect(fitted.changed).toBe(true);
    valid(fitted.timeline);
    expect(bounds(fitted.timeline)).toEqual([
      [20_000, 40_000],
      [45_000, 50_000],
    ]);
    expect(fitted.timeline.clips.filter((clip) => clip.kind === 'transition')).toHaveLength(1);
    expect(fitted.timeline.spans.map((span) => span.clipId)).toEqual(['gameplay-2', 'gameplay-3']);
    const extent = { start: 15_000, end: 50_000, failTime: null, clockRate: 1 };
    expect(() => buildProgram(programFromTimeline(timeline), extent)).not.toThrow();
    expect(buildProgram(programFromTimeline(fitted.timeline), extent).durationMs).toBeGreaterThan(
      0,
    );
  });

  it('gives the whole play back when no clip is left in it', () => {
    const timeline = trimClip(whole(), 'gameplay-1', 'end', 10_000, PLAY)!;
    const extent = { start: 30_000, end: 60_000, failTime: null, clockRate: 1 };
    expect(() => buildProgram(programFromTimeline(timeline), extent)).toThrow(RangeError);
    const fitted = fitToPlay(timeline, { start: 30_000, end: 60_000 });
    expect(fitted.changed).toBe(true);
    expect(bounds(valid(fitted.timeline))).toEqual([[null, null]]);
    expect(() => buildProgram(programFromTimeline(fitted.timeline), extent)).not.toThrow();
  });
});
