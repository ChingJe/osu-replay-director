import { describe, expect, it } from 'vitest';
import { exactText, loudnessWaitText } from '../src/studio/monitor/monitor-header.ts';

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

describe('the readout of play waiting for the loudness gain', () => {
  it('says nothing when play does not wait', () => {
    expect(loudnessWaitText(null)).toBe('');
  });

  it('says it measures, with the share done in whole percent when that is known', () => {
    expect(loudnessWaitText({ progress: null })).toBe('Measuring loudness…');
    expect(loudnessWaitText({ progress: 0.432 })).toBe('Measuring loudness… 43 %');
    expect(loudnessWaitText({ progress: 1 })).toBe('Measuring loudness… 99 %');
  });
});
