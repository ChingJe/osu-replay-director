import { describe, expect, it } from 'vitest';
import type { MasterBus } from '@ord/core/edit';
import { masterSummary } from '../src/studio/panel/project-panel.ts';

const master = (patch: Partial<MasterBus>): MasterBus => ({
  volumeDb: 0,
  normalize: true,
  targetLufs: -14,
  ...patch,
});

describe('the project panel’s line for the master', () => {
  it('gives the volume and the loudness the export normalises to', () => {
    expect(masterSummary(master({}))).toBe('0.0 dB · Loudness -14 LUFS');
    expect(masterSummary(master({ volumeDb: 3.25, targetLufs: -23 }))).toBe(
      '+3.3 dB · Loudness -23 LUFS',
    );
  });

  it('says the loudness is off when the mix is not normalised', () => {
    expect(masterSummary(master({ volumeDb: -6, normalize: false }))).toBe(
      '-6.0 dB · Loudness off',
    );
  });

  it('prints a volume that rounds to zero as 0.0', () => {
    expect(masterSummary(master({ volumeDb: -0.04 }))).toBe('0.0 dB · Loudness -14 LUFS');
    expect(masterSummary(master({ volumeDb: 0.04 }))).toBe('0.0 dB · Loudness -14 LUFS');
    expect(masterSummary(master({ volumeDb: -0.06 }))).toBe('-0.1 dB · Loudness -14 LUFS');
  });
});
