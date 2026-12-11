import { describe, expect, it } from 'vitest';
import { reorderAttrs } from '../src/studio/timeline/view.ts';
import type { ReorderMarks } from '../src/studio/timeline/view-model.ts';

const marks = (dragged: string[], lit: ReorderMarks['lit']): ReorderMarks => ({
  dragged: new Set(dragged),
  lit,
});

describe('the marks a grip drag puts on the rows of the track list', () => {
  it('puts none on any row when no drag is going', () => {
    expect(reorderAttrs(null, 'a', 'a', 'g')).toEqual({});
  });

  it('dims a dragged track and lights nothing without a lit folder', () => {
    expect(reorderAttrs(marks(['a'], null), 'a', 'a', null)).toEqual({ 'data-dragging': 'true' });
    expect(reorderAttrs(marks(['a'], null), 'b', 'b', null)).toEqual({});
  });

  it('dims a dragged group row, and its member tracks and their keyframe rows with it', () => {
    const drag = marks(['g', 'm1'], null);
    expect(reorderAttrs(drag, 'g', 'g', null)).toEqual({ 'data-dragging': 'true' });
    expect(reorderAttrs(drag, 'm1', 'm1', 'g')).toEqual({ 'data-dragging': 'true' });
    // A keyframe row has no id of its own: it follows the track it belongs to.
    expect(reorderAttrs(drag, 'm1', null, 'g')).toEqual({ 'data-dragging': 'true' });
    expect(reorderAttrs(drag, 'other', null, null)).toEqual({});
  });

  it('lights the group row, its member tracks and their keyframe rows for the folder it would join', () => {
    const drag = marks(['a'], { id: 'g', onto: false });
    expect(reorderAttrs(drag, 'g', 'g', null)['data-lit']).toBe('true');
    expect(reorderAttrs(drag, 'm1', 'm1', 'g')['data-lit']).toBe('true');
    expect(reorderAttrs(drag, 'm1', null, 'g')['data-lit']).toBe('true');
    expect(reorderAttrs(drag, 'x', 'x', null)['data-lit']).toBeUndefined();
    expect(reorderAttrs(drag, 'x', 'x', 'h')['data-lit']).toBeUndefined();
  });

  it('marks a drop onto a folder as "onto"', () => {
    const drag = marks(['a'], { id: 'g', onto: true });
    expect(reorderAttrs(drag, 'g', 'g', null)['data-lit']).toBe('onto');
  });

  it('still lights a collapsed folder by its group row, whose members draw no rows', () => {
    const drag = marks(['a'], { id: 'g', onto: false });
    expect(reorderAttrs(drag, 'g', 'g', null)).toEqual({ 'data-lit': 'true' });
  });
});
