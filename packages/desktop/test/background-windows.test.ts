import { describe, expect, it } from 'vitest';
import {
  backgroundSwitches,
  backgroundWindowOptions,
  backgroundWindowsRequested,
} from '../src/background-windows.ts';

describe('backgroundWindowsRequested', () => {
  it('needs the variable', () => {
    expect(backgroundWindowsRequested(false, {})).toBe(false);
    expect(backgroundWindowsRequested(false, { ORD_TEST_BACKGROUND_WINDOWS: '0' })).toBe(false);
    expect(backgroundWindowsRequested(false, { ORD_TEST_BACKGROUND_WINDOWS: '1' })).toBe(true);
  });

  it('is ignored by a packaged build', () => {
    expect(backgroundWindowsRequested(true, { ORD_TEST_BACKGROUND_WINDOWS: '1' })).toBe(false);
  });
});

describe('backgroundWindowOptions', () => {
  it('skips the taskbar and the screens only in the background', () => {
    expect(backgroundWindowOptions(true)).toMatchObject({ skipTaskbar: true });
    expect(backgroundWindowOptions(true).x).toBeLessThan(-10_000);
    expect(backgroundWindowOptions(false)).toEqual({});
  });
});

describe('backgroundSwitches', () => {
  it('names the occlusion feature', () => {
    expect(backgroundSwitches('')[0]).toEqual(['disable-features', 'CalculateNativeWinOcclusion']);
  });

  it('keeps the features already disabled and does not repeat itself', () => {
    expect(backgroundSwitches('A,B')[0]).toEqual([
      'disable-features',
      'A,B,CalculateNativeWinOcclusion',
    ]);
    expect(backgroundSwitches('CalculateNativeWinOcclusion')[0]).toEqual([
      'disable-features',
      'CalculateNativeWinOcclusion',
    ]);
  });
});
