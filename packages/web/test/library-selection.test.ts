import { describe, expect, it } from 'vitest';
import {
  ListSelection,
  afterHeaderBox,
  rangeBetween,
  selectionOfShown,
} from '../src/ui/list-selection.ts';

const rows = (...keys: string[]) => keys.map((key) => ({ key }));

describe('the media library selection', () => {
  it('keeps only the files shown (the filter hid the others)', () => {
    const selected = new Set(['v1', 'v2', 's1']);
    expect([...selectionOfShown(selected, rows('s1', 's2'))]).toEqual(['s1']);
    expect([...selectionOfShown(selected, rows())]).toEqual([]);
  });

  it('extends a Shift range over the rows shown after a filter change', () => {
    const shown = ['s1', 's2', 's3', 's4'];
    expect(rangeBetween(shown, 's1', 's3')).toEqual(['s1', 's2', 's3']);
    expect(rangeBetween(shown, 's4', 's2')).toEqual(['s2', 's3', 's4']);
    // The anchor was filtered out: only the row clicked.
    expect(rangeBetween(shown, 'v9', 's3')).toEqual(['s3']);
    expect(rangeBetween(shown, null, 's3')).toEqual(['s3']);
  });

  it('ticks only the rows shown with the header box, and clears only those', () => {
    const shown = ['s1', 's2'];
    const ticked = afterHeaderBox(new Set(['v1']), shown);
    expect([...ticked].sort()).toEqual(['s1', 's2', 'v1']);
    const cleared = afterHeaderBox(ticked, shown);
    expect([...cleared]).toEqual(['v1']);
    expect([...afterHeaderBox(new Set(['s1']), shown)].sort()).toEqual(['s1', 's2']);
  });
});

describe('the selection of a list', () => {
  const shown = ['a', 'b', 'c', 'd', 'e'];
  const plain = { shiftKey: false, ctrlKey: false };
  const shift = { shiftKey: true, ctrlKey: false };
  const ctrl = { shiftKey: false, ctrlKey: true };
  const both = { shiftKey: true, ctrlKey: true };
  const of = (list: ListSelection) => shown.filter((key) => list.has(key)).join('');

  it('takes one row for a click, adds and takes away with Ctrl, extends with Shift', () => {
    const list = new ListSelection();
    list.press('b', shown, plain);
    list.press('d', shown, ctrl);
    expect(of(list)).toBe('bd');
    // From the row clicked last, in place of what was selected.
    list.press('e', shown, shift);
    expect(of(list)).toBe('de');
    list.press('b', shown, shift);
    expect(of(list)).toBe('bcd');
    list.press('b', shown, ctrl);
    expect(of(list)).toBe('cd');
    list.press('a', shown, both);
    expect(of(list)).toBe('abcd');
    list.press('e', shown, plain);
    expect(of(list)).toBe('e');
  });

  it('ticks and clears with a box, and ticks up to it with Shift', () => {
    const list = new ListSelection();
    list.tick('a', shown, false);
    list.tick('c', shown, true);
    expect(of(list)).toBe('abc');
    list.tick('e', shown, false);
    list.tick('a', shown, false);
    expect(of(list)).toBe('bce');
    expect(list.cursor).toBe('a');
  });

  it('keeps several rows for a right-click on one of them, and takes any other alone', () => {
    const list = new ListSelection();
    list.setAll(['a', 'b']);
    list.pressForMenu('b');
    expect(of(list)).toBe('ab');
    list.pressForMenu('d');
    expect(of(list)).toBe('d');
  });

  it('forgets the rows no longer shown, and where Shift started when that is one', () => {
    const list = new ListSelection();
    list.press('a', shown, plain);
    list.press('c', shown, shift);
    list.keepShown(['b', 'c', 'd']);
    expect(of(list)).toBe('bc');
    list.press('d', ['b', 'c', 'd'], shift);
    expect(of(list)).toBe('d');
    list.keepShown([]);
    expect([list.size, list.cursor]).toEqual([0, null]);
  });

  it('draws the box of a group as all, some or none of its rows', () => {
    const list = new ListSelection();
    expect(list.boxOf(['a', 'b'])).toEqual({ checked: false, indeterminate: false });
    list.tickAll(['a', 'b']);
    expect(list.boxOf(['a', 'b'])).toEqual({ checked: true, indeterminate: false });
    expect(list.boxOf(shown)).toEqual({ checked: false, indeterminate: true });
    expect(list.boxOf([])).toEqual({ checked: false, indeterminate: false });
    list.tickAll(shown);
    expect(of(list)).toBe('abcde');
    list.tickAll(shown);
    expect(of(list)).toBe('');
  });
});
