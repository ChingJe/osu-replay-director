import { describe, expect, it } from 'vitest';
import { exactText } from '../src/studio/monitor/monitor-header.ts';

describe('the readout of an exact frame being drawn', () => {
  it('says nothing when none is drawn', () => {
    expect(exactText(null)).toBe('');
  });

  it('gives the share done in whole percent', () => {
    expect(exactText(0)).toBe('Exact frame… 0 %');
    expect(exactText(0.432)).toBe('Exact frame… 43 %');
  });

  it('never says 100 % while the frame is still being drawn', () => {
    expect(exactText(1)).toBe('Exact frame… 99 %');
    expect(exactText(0.999)).toBe('Exact frame… 99 %');
  });
});
