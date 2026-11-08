/** What the import dialog says of where a file of the library is used. */
import { describe, expect, it } from 'vitest';
import { usedInText } from '../src/studio/media/media-import.ts';

describe('usedInText', () => {
  it('says where a file is used', () => {
    expect(usedInText(2, 1)).toBe('Used in 2 projects · 1 layout preset');
    expect(usedInText(1, 0)).toBe('Used in 1 project');
    expect(usedInText(0, 3)).toBe('Used in 3 layout presets');
  });

  it('says so when nothing uses it', () => {
    expect(usedInText(0, 0)).toBe('Not used anywhere right now');
  });
});
