/** The rows selected in the Rows list: which rows a press selects (Ctrl, Shift), and whose they are. */
import { describe, expect, it } from 'vitest';
import type { RowId } from '@ord/core';
import { nextSelection, RowSelection } from '../src/studio/panel/row-selection.ts';

const ORDER: RowId[] = ['s:1', 's:2', 's:3', 's:4', 's:5'];
const PLAIN = { ctrlKey: false, metaKey: false, shiftKey: false };

describe('the row a press selects', () => {
  it('is the only one without a key', () => {
    expect(nextSelection(ORDER, ['s:1', 's:2'], 's:4', PLAIN)).toEqual(['s:4']);
  });

  it('is added with Ctrl, and taken off again when it was selected', () => {
    const ctrl = { ...PLAIN, ctrlKey: true };
    expect(nextSelection(ORDER, ['s:1'], 's:3', ctrl)).toEqual(['s:1', 's:3']);
    expect(nextSelection(ORDER, ['s:1', 's:3'], 's:1', ctrl)).toEqual(['s:3']);
    expect(nextSelection(ORDER, ['s:1'], 's:3', { ...PLAIN, metaKey: true })).toEqual([
      's:1',
      's:3',
    ]);
  });

  it('reaches from the last selected row with Shift, upwards or downwards', () => {
    const shift = { ...PLAIN, shiftKey: true };
    expect(nextSelection(ORDER, ['s:2'], 's:4', shift)).toEqual(['s:2', 's:3', 's:4']);
    expect(nextSelection(ORDER, ['s:4'], 's:2', shift)).toEqual(['s:4', 's:3', 's:2']);
    // The row pressed is the last one: the next range reaches from it.
    expect(nextSelection(ORDER, ['s:4', 's:3', 's:2'], 's:1', shift).at(-1)).toBe('s:1');
    expect(nextSelection(ORDER, ['s:1', 's:2', 's:3'], 's:2', shift).at(-1)).toBe('s:2');
  });

  it('is the row alone with Shift when nothing is selected or the row is not in the list', () => {
    const shift = { ...PLAIN, shiftKey: true };
    expect(nextSelection(ORDER, [], 's:3', shift)).toEqual(['s:3']);
    expect(nextSelection(ORDER, ['s:9'], 's:3', shift)).toEqual(['s:3']);
  });
});

describe('the rows selected', () => {
  it('belong to the clips they were selected for, and none for other clips', () => {
    const selection = new RowSelection();
    let told = 0;
    selection.subscribe(() => told++);
    selection.set(['a', 'b'], ['s:1']);
    expect(selection.rowsFor(['a', 'b'])).toEqual(['s:1']);
    expect(selection.rowsFor(['a'])).toEqual([]);
    expect(selection.rowsFor(['a'])).toBe(selection.rowsFor(['c']));
    expect(told).toBe(1);
  });
});
