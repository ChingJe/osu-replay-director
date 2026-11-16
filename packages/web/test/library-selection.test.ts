import { describe, expect, it } from 'vitest';
import {
  afterHeaderBox,
  rangeBetween,
  selectionOfShown,
} from '../src/studio/media-library/library-model.ts';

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
