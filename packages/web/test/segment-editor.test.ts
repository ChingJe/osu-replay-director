import { describe, expect, it } from 'vitest';
import { DEFAULT_PROGRAM_SETTINGS, DEFAULT_TRANSITION, buildProgram } from '@ord/core';
import type { Segment, Transition } from '@ord/core';
import { EditHistory } from '../src/studio/history.ts';
import {
  SegmentEditorState,
  formatLength,
  formatSeconds,
  formatTenths,
  freeSpanAt,
  moveEdge,
  segmentIndexAt,
  segmentLetter,
  skippedSpans,
} from '../src/play/segment-edit.ts';
import { playExtent } from '../src/playback/start-time.ts';

const PLAY = { start: -2000, end: 100_000 };

function tr(changes: Partial<Transition> = {}): Transition {
  return { ...DEFAULT_TRANSITION, ...changes };
}

function seg(start: number, end: number, changes: Partial<Transition> = {}): Segment {
  return { start, end, transition: tr(changes) };
}

/** The segments as `start-end`. */
function spans(segments: readonly Segment[]): string[] {
  return segments.map((segment) => `${segment.start}-${segment.end}`);
}

describe('the editor helpers', () => {
  it('names segments by letter', () => {
    expect([0, 1, 25, 26, 27].map(segmentLetter)).toEqual(['A', 'B', 'Z', 'A2', 'B2']);
  });

  it('formats times and lengths', () => {
    expect(formatTenths(65_340)).toBe('1:05.3');
    expect(formatTenths(-1500)).toBe('-0:01.5');
    expect(formatSeconds(125_000)).toBe('2:05');
    expect(formatLength(12_450)).toBe('12.4 s');
    expect(formatLength(65_000)).toBe('1:05');
  });

  it('works out the play extent', () => {
    expect(playExtent(-1500, 90_000, null, 1.5)).toEqual({
      start: -1500,
      end: 93_000,
      failTime: null,
      clockRate: 1.5,
    });
    expect(playExtent(0, 90_000, 40_000, 1)).toMatchObject({ end: 40_000, failTime: 40_000 });
  });

  it('finds segments, free and skipped parts', () => {
    const segments = [seg(0, 10_000), seg(20_000, 30_000)];
    expect(segmentIndexAt(segments, 10_000)).toBe(0);
    expect(segmentIndexAt(segments, 15_000)).toBe(-1);
    expect(freeSpanAt(segments, 15_000, PLAY)).toEqual({ start: 10_000, end: 20_000 });
    expect(freeSpanAt(segments, 50_000, PLAY)).toEqual({ start: 30_000, end: 100_000 });
    expect(skippedSpans(segments, PLAY)).toEqual([
      { start: -2000, end: 0 },
      { start: 10_000, end: 20_000 },
      { start: 30_000, end: 100_000 },
    ]);
    expect(skippedSpans([], PLAY)).toEqual([]);
  });

  it('moves an edge no further than its neighbours, keeping the shortest length', () => {
    const segments = [seg(0, 10_000), seg(20_000, 30_000)];
    expect(spans(moveEdge(segments, 1, 'start', 5000, PLAY))).toEqual(['0-10000', '10000-30000']);
    expect(spans(moveEdge(segments, 1, 'start', 29_900, PLAY))[1]).toBe('29500-30000');
    expect(spans(moveEdge(segments, 1, 'end', 200_000, PLAY))[1]).toBe('20000-100000');
    expect(spans(moveEdge(segments, 0, 'end', 100, PLAY))[0]).toBe('0-500');
    expect(spans(moveEdge(segments, 0, 'start', -9000, PLAY))[0]).toBe('-2000-10000');
  });

  it('keeps an undo history', () => {
    const history = new EditHistory(1);
    expect(history.undoLabel).toBeNull();
    history.push(2, 'two');
    history.push(3, 'three');
    expect(history.undo()).toBe('three');
    expect(history.current).toBe(2);
    expect(history.redoLabel).toBe('three');
    history.push(4, 'four');
    expect(history.redo()).toBeNull();
    expect(history.undo()).toBe('four');
    expect(history.undo()).toBe('two');
    expect(history.undo()).toBeNull();
    expect(history.current).toBe(1);
  });
});

describe('SegmentEditorState', () => {
  it('adds a dragged segment and selects it, refusing one too short', () => {
    const state = new SegmentEditorState(PLAY);
    expect(state.add(10_000, 10_300)).toEqual({
      changed: false,
      message: 'Too short: segments are at least 0.5 s',
    });
    expect(state.add(30_000, 10_000).message).toBe('Segment A added: 0:10 → 0:30');
    expect(state.add(50_000, 60_000).changed).toBe(true);
    expect(spans(state.segments)).toEqual(['10000-30000', '50000-60000']);
    expect(state.selected).toBe(1);
  });

  it('keeps every segment before the fail, so that the program always keeps one', () => {
    // A play failing at 40 s: the editor's span ends there, as the player gives it.
    const play = playExtent(-2000, 90_000, 40_000, 1);
    const state = new SegmentEditorState({ start: play.start, end: play.end });
    expect(state.add(45_000, 60_000).changed).toBe(false);
    expect(state.setIn(50_000).changed).toBe(false);
    expect(state.setOut(60_000).changed).toBe(false);
    expect(state.add(39_000, 60_000).changed).toBe(true);
    expect(spans(state.segments)).toEqual(['39000-40000']);
    const settings = { ...DEFAULT_PROGRAM_SETTINGS, segments: [...state.segments] };
    expect(buildProgram(settings, play).clips.some((clip) => clip.kind === 'failEffect')).toBe(
      true,
    );
  });

  it('keeps no more segments than an export takes', () => {
    const state = new SegmentEditorState(PLAY);
    for (let i = 0; i < 98; i++) state.add(i * 1000, i * 1000 + 600);
    state.add(98_000, 99_900);
    expect(state.split(99_000).changed).toBe(true);
    expect(state.segments).toHaveLength(100);
    const refused = 'At most 100 segments · delete one to add another';
    expect(state.add(-2000, -1000)).toEqual({ changed: false, message: refused });
    expect(state.setIn(-1500).changed).toBe(false);
    expect(state.setOut(-900).message).toBe(refused);
    expect(state.split(98_500).message).toBe(refused);
    expect(state.segments).toHaveLength(100);
    // One that merges into a segment there adds none, so it is fine.
    expect(state.add(700, 1500).changed).toBe(true);
    expect(state.segments).toHaveLength(100);
  });

  it('sets in and out points', () => {
    const state = new SegmentEditorState(PLAY);
    expect(state.setOut(5000).message).toBe('Press I first to set an in point');
    expect(state.setIn(10_000).changed).toBe(false);
    expect(state.pendingIn).toBe(10_000);
    expect(state.setOut(10_200).changed).toBe(false);
    expect(state.setOut(20_000).changed).toBe(true);
    expect(state.pendingIn).toBeNull();
    expect(spans(state.segments)).toEqual(['10000-20000']);
    // Inside a segment, I moves its start; O moves the end of the one before.
    expect(state.setIn(12_000).message).toBe('Segment A now starts at 0:12.0');
    expect(state.setOut(25_000).message).toBe('Segment A now ends at 0:25.0');
    expect(spans(state.segments)).toEqual(['12000-25000']);
    expect(state.undo()).toBe('Undo: Set out point');
    expect(state.undo()).toBe('Undo: Set in point');
    expect(state.redo()).toBe('Redo: Set in point');
    expect(spans(state.segments)).toEqual(['12000-20000']);
  });

  it('takes I where two segments touch as the start of the second', () => {
    const state = new SegmentEditorState(PLAY, {
      segments: [seg(10_000, 20_000), seg(20_000, 30_000)],
      hudContinuity: 'continue',
    });
    expect(state.setIn(20_000).message).toBe('Segment B now starts at 0:20.0');
    expect(state.pendingIn).toBeNull();
    expect(state.selected).toBe(1);
    expect(spans(state.segments)).toEqual(['10000-20000', '20000-30000']);
  });

  it('splits the whole play when nothing is kept yet', () => {
    const state = new SegmentEditorState(PLAY);
    expect(state.split(40_000).changed).toBe(true);
    expect(spans(state.segments)).toEqual(['-2000-40000', '40000-100000']);
    expect(state.selected).toBe(1);
    expect(state.split(40_100).changed).toBe(false);
  });

  it('deletes the selected segment and clears all', () => {
    const state = new SegmentEditorState(PLAY, {
      segments: [seg(0, 10_000), seg(20_000, 30_000), seg(40_000, 50_000)],
      hudContinuity: 'hide',
    });
    expect(state.hudContinuity).toBe('hide');
    expect(state.remove().changed).toBe(false);
    state.select(2);
    expect(state.remove(0).message).toBe('Segment A deleted · Ctrl+Z to undo');
    expect(state.selected).toBe(1);
    expect(state.remove().changed).toBe(true);
    expect(spans(state.segments)).toEqual(['20000-30000']);
    expect(state.clear().changed).toBe(true);
    expect(state.segments).toEqual([]);
    expect(state.clear().changed).toBe(false);
    expect(state.undo()).toBe('Undo: Clear segments');
  });

  it('drags an edge live and records it once', () => {
    const state = new SegmentEditorState(PLAY, {
      segments: [seg(0, 10_000)],
      hudContinuity: 'continue',
    });
    state.dragEdge(0, 'end', 15_000);
    state.dragEdge(0, 'end', 18_000);
    expect(spans(state.segments)).toEqual(['0-18000']);
    expect(state.undoLabel).toBeNull();
    state.commitDrag();
    expect(state.undoLabel).toBe('Adjust segment');
    state.dragEdge(0, 'start', 5000);
    expect(state.cancelDrag()).toBe(true);
    expect(spans(state.segments)).toEqual(['0-18000']);
  });

  it('records transitions and the HUD only when they change', () => {
    const state = new SegmentEditorState(PLAY, {
      segments: [seg(0, 10_000), seg(20_000, 30_000)],
      hudContinuity: 'continue',
    });
    expect(state.setTransition(0, tr({ kind: 'fade' }), 'Fade').changed).toBe(true);
    expect(state.setTransition(0, tr({ kind: 'fade' }), 'Fade').changed).toBe(false);
    expect(state.setHudContinuity('continue').changed).toBe(false);
    expect(state.setHudContinuity('hide').changed).toBe(true);
    expect(state.undo()).toBe('Undo: HUD across cuts');
    expect(state.hudContinuity).toBe('continue');
  });
});
